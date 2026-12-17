// Mide los defectos de integridad de órdenes que arregla el Corte 3 (plan 2026-12-15-durango-carroceria).
// SOLO LECTURA: no escribe nada en Firestore. Salida: solo conteos (nunca ids, publicIds, nombres ni firmas).
// Uso:
//   node scripts/medir-integridad-ordenes.ts            producción (projectId de .firebaserc)
//   node scripts/medir-integridad-ordenes.ts --json     mismo contenido en JSON (la línea de modo va a stderr)
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8201 GCLOUD_PROJECT=demo-ranoro-c2 node scripts/medir-integridad-ordenes.ts
import { readFileSync, existsSync } from 'node:fs';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath, Timestamp } from 'firebase-admin/firestore';
import type { CollectionReference, Query, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { formatInTimeZone } from 'date-fns-tz';
import { guardaDeCarril } from './lib/script-base.ts';

const TZ = 'America/Mexico_City';
const PAGE_SIZE = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONEY_TOLERANCE = 0.01;
const JSON_MODE = process.argv.includes('--json');
const ROOT = new URL('..', import.meta.url);

function abort(message: string): never {
  console.error(`medir-integridad-ordenes: ${message}`);
  process.exit(1);
}

// ── Conexión ──────────────────────────────────────────────────────────────────
type Connection = { projectId: string; mode: 'emulador' | 'producción'; credentials: string };

function readEnvLocal(key: string): string | null {
  const path = new URL('.env.local', ROOT);
  if (!existsSync(path)) return null;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith(`${key}=`)) continue;
    let value = line.slice(key.length + 1).trim();
    const quote = value[0];
    if ((quote === "'" || quote === '"') && value.endsWith(quote) && value.length >= 2) value = value.slice(1, -1);
    return value || null;
  }
  return null;
}

function connect(): Connection {
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  if (emulatorHost) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abort(`con FIRESTORE_EMULATOR_HOST, GCLOUD_PROJECT debe empezar con "demo-" (valor actual: "${projectId}").`);
    initializeApp({ projectId });
    return { projectId, mode: 'emulador', credentials: `emulador ${emulatorHost}` };
  }

  guardaDeCarril('medir-integridad-ordenes');
  let projectId = '';
  try {
    const rc = JSON.parse(readFileSync(new URL('.firebaserc', ROOT), 'utf8')) as { projects?: { default?: unknown } };
    projectId = typeof rc.projects?.default === 'string' ? rc.projects.default : '';
  } catch {
    abort('no pude leer .firebaserc.');
  }
  if (!projectId) abort('.firebaserc no trae projects.default.');

  const rawKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY || readEnvLocal('FIREBASE_SERVICE_ACCOUNT_KEY');
  if (!rawKey) {
    initializeApp({ projectId, credential: applicationDefault() });
    return { projectId, mode: 'producción', credentials: 'ADC (gcloud auth application-default)' };
  }
  let serviceAccount: { project_id?: unknown; client_email?: unknown; private_key?: unknown };
  try {
    serviceAccount = JSON.parse(rawKey) as typeof serviceAccount;
  } catch {
    abort('FIREBASE_SERVICE_ACCOUNT_KEY no es JSON válido (no se imprime su contenido).');
  }
  if (serviceAccount.project_id !== projectId) abort(`la llave de servicio no es del proyecto ${projectId} de .firebaserc; se aborta.`);
  if (typeof serviceAccount.client_email !== 'string' || typeof serviceAccount.private_key !== 'string') {
    abort('FIREBASE_SERVICE_ACCOUNT_KEY no trae client_email/private_key.');
  }
  initializeApp({
    projectId,
    credential: cert({ projectId, clientEmail: serviceAccount.client_email, privateKey: serviceAccount.private_key }),
  });
  return { projectId, mode: 'producción', credentials: 'FIREBASE_SERVICE_ACCOUNT_KEY (.env.local)' };
}

const connection = connect();
const db = getFirestore();
const startedAt = new Date();
const stamp = formatInTimeZone(startedAt, TZ, 'yyyy-MM-dd HH:mm:ss');
const modeLine = `SOLO LECTURA · ${connection.mode} · proyecto ${connection.projectId} · ${stamp} CDMX`;
(JSON_MODE ? console.error : console.log)(modeLine);

// ── Lectura ───────────────────────────────────────────────────────────────────
async function readAll<T>(col: CollectionReference, fields: string[], map: (d: QueryDocumentSnapshot) => T): Promise<T[]> {
  const out: T[] = [];
  let lastId: string | null = null;
  for (;;) {
    let q: Query = col.select(...fields).orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
    if (lastId) q = q.startAfter(lastId);
    const snap = await q.get();
    for (const d of snap.docs) out.push(map(d));
    if (snap.size < PAGE_SIZE) return out;
    lastId = snap.docs[snap.size - 1].id;
  }
}

type ServiceDoc = {
  id: string;
  status: string;
  items: unknown[];
  itemsNotArray: boolean;
  totalCost: unknown;
  altTotal: unknown;
  /** Suma de payments[].amount (null si no hay arreglo de pagos). Solo el importe: ni métodos ni folios. */
  paid: number | null;
  publicId: string;
  vehicleId: string;
  createdAt: unknown;
  updatedAt: unknown;
  serviceDate: unknown;
};
type PublicDoc = { id: string; serviceId: string; status: string };

const toNumber = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') return Number(v.replace(/[^\d.-]/g, '')) || 0;
  return 0;
};

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const statusOf = (v: unknown): string => text(v).slice(0, 40) || '(sin status)';

const servicesCol = db.collection('serviceRecords');
const publicCol = db.collection('publicServices');

const services = await readAll(
  servicesCol,
  ['status', 'serviceItems', 'totalCost', 'totalAmount', 'total', 'payments', 'publicId', 'vehicleId', 'createdAt', 'updatedAt', 'serviceDate'],
  (d): ServiceDoc => {
    const items = d.get('serviceItems') as unknown;
    return {
      id: d.id,
      status: statusOf(d.get('status')),
      items: Array.isArray(items) ? items : [],
      itemsNotArray: items !== undefined && items !== null && !Array.isArray(items),
      totalCost: d.get('totalCost') as unknown,
      altTotal: (d.get('totalAmount') ?? d.get('total')) as unknown,
      paid: Array.isArray(d.get('payments'))
        ? (d.get('payments') as unknown[]).reduce<number>(
            (sum, p) => sum + (typeof p === 'object' && p !== null ? toNumber((p as Record<string, unknown>).amount) : 0),
            0,
          )
        : null,
      publicId: text(d.get('publicId')),
      vehicleId: text(d.get('vehicleId')),
      createdAt: d.get('createdAt') as unknown,
      updatedAt: d.get('updatedAt') as unknown,
      serviceDate: d.get('serviceDate') as unknown,
    };
  },
);
const publics = await readAll(publicCol, ['serviceId', 'status'], (d): PublicDoc => ({
  id: d.id,
  serviceId: text(d.get('serviceId')),
  status: statusOf(d.get('status')),
}));
const vehicleIds = new Set(await readAll(db.collection('vehicles'), [], (d) => d.id));

// Firmas: se miden con consultas que devuelven solo ids (select vacío) para no descargar las imágenes, que son
// datos personales. Si el índice de un campo no responde, se barre la colección leyendo solo ese campo.
type Presence = { withValue: Set<string>; emptyString: Set<string>; nullValue: Set<string>; exists: Set<string>; method: 'índice' | 'barrido' };

async function idsOf(q: Query): Promise<Set<string>> {
  const snap = await q.select().get();
  return new Set(snap.docs.map((d) => d.id));
}

async function presenceByIndex(col: CollectionReference, field: string): Promise<Presence> {
  const [exists, nullValue, withValue, emptyString] = await Promise.all([
    idsOf(col.orderBy(field)),
    idsOf(col.where(field, '==', null)),
    idsOf(col.where(field, '>', '')),
    idsOf(col.where(field, '==', '')),
  ]);
  return { withValue, emptyString, nullValue, exists, method: 'índice' };
}

async function presenceByScan(col: CollectionReference, field: string): Promise<Presence> {
  const p: Presence = { withValue: new Set(), emptyString: new Set(), nullValue: new Set(), exists: new Set(), method: 'barrido' };
  await readAll(col, [field], (d) => {
    const v = d.get(field) as unknown;
    if (v === undefined) return;
    p.exists.add(d.id);
    if (v === null) p.nullValue.add(d.id);
    else if (typeof v === 'string' && v !== '') p.withValue.add(d.id);
    else if (v === '') p.emptyString.add(d.id);
  });
  return p;
}

const warnings: string[] = [];
async function presence(col: CollectionReference, field: string): Promise<Presence> {
  try {
    return await presenceByIndex(col, field);
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    warnings.push(`${col.id}.${field}: la consulta por índice falló (código ${String(code ?? 'desconocido')}); se midió por barrido.`);
    return presenceByScan(col, field);
  }
}

const SIG_RECEPTION = 'customerSignatureReception';
const SIG_DELIVERY = 'customerSignatureDelivery';
const SIG_DELIVERY_LEGACY = 'deliverySignatureDataUrl';
const [svcReception, svcDelivery, svcDeliveryLegacy, pubReception, pubDelivery] = await Promise.all([
  presence(servicesCol, SIG_RECEPTION),
  presence(servicesCol, SIG_DELIVERY),
  presence(servicesCol, SIG_DELIVERY_LEGACY),
  presence(publicCol, SIG_RECEPTION),
  presence(publicCol, SIG_DELIVERY),
]);

// ── Ayudantes de conteo ───────────────────────────────────────────────────────
type Row = { id: string; medida: string; valor: number; unidad: string; ordenes?: number; porEstado?: Record<string, number> };
type Section = { titulo: string; filas: Row[] };

class Tally {
  count = 0;
  readonly byStatus: Record<string, number> = {};
  add(status?: string) {
    this.count++;
    if (status !== undefined) this.byStatus[status] = (this.byStatus[status] ?? 0) + 1;
  }
}

function row(id: string, medida: string, valor: number, unidad: string, extra: Partial<Row> = {}): Row {
  return { id, medida, valor, unidad, ...extra };
}
function rowByStatus(id: string, medida: string, t: Tally, unidad = 'órdenes'): Row {
  return row(id, medida, t.count, unidad, { porEstado: t.byStatus });
}

// Las claves de un mapa son esquema, no datos; aun así solo se muestran si parecen nombres de campo.
function shapeOf(v: object): string {
  if (Array.isArray(v)) return 'arreglo';
  const ctor = (Object.getPrototypeOf(v) as { constructor?: { name?: unknown } } | null)?.constructor?.name;
  if (typeof ctor === 'string' && ctor !== 'Object') return `objeto ${ctor}`;
  const keys = Object.keys(v).sort();
  if (keys.length === 0) return 'mapa vacío';
  if (keys.length > 6 || !keys.every((k) => /^[A-Za-z_]{1,30}$/.test(k))) return 'mapa con otras claves';
  return `mapa {${keys.join(',')}}`;
}
function dateKind(v: unknown): string {
  if (v === undefined) return 'ausente';
  if (v === null) return 'null';
  if (v instanceof Timestamp) return 'Timestamp';
  if (typeof v === 'string') {
    if (Number.isNaN(Date.parse(v))) return 'texto no interpretable';
    return /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? 'texto solo fecha (yyyy-MM-dd)' : 'texto ISO con hora';
  }
  if (typeof v === 'number') return 'número';
  if (typeof v === 'object') return shapeOf(v);
  return typeof v;
}
// Un Timestamp que perdió su clase (serializado a JSON o de otra copia del SDK) conserva seconds o _seconds.
function toMillis(v: unknown): number | null {
  if (v instanceof Timestamp) return v.toMillis();
  if (typeof v === 'string') {
    const ms = Date.parse(v);
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof v === 'number') return Number.isFinite(v) ? (v > 1e11 ? v : v * 1000) : null;
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const sec = o.seconds ?? o._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) return sec * 1000;
  }
  return null;
}

// ── 1. Órdenes ────────────────────────────────────────────────────────────────
const byStatus = new Tally();
for (const s of services) byStatus.add(s.status);

// ── 2. Partidas ───────────────────────────────────────────────────────────────
class ItemTally {
  items = 0;
  docs = 0;
}
const itemTallies = {
  total: new ItemTally(),
  notObject: new ItemTally(),
  formA: new ItemTally(),
  formB: new ItemTally(),
  formBFull: new ItemTally(),
  formBNoItemName: new ItemTally(),
  formBNoName: new ItemTally(),
  formC: new ItemTally(),
  noType: new ItemTally(),
  sameNameNoType: new ItemTally(),
  sameNameWithType: new ItemTally(),
  formBOverwritten: new ItemTally(),
  priceString: new ItemTally(),
  priceEmptyWithPrice: new ItemTally(),
  priceMissing: new ItemTally(),
  priceMissingWithPrice: new ItemTally(),
};
type ItemKey = keyof typeof itemTallies;
let docsWithoutItems = 0;
let docsItemsNotArray = 0;

// ── 3. Totales ────────────────────────────────────────────────────────────────
const totalMismatch = new Tally();
// Lo que cobraría «Entregar y Cobrar» con el total guardado frente a lo que suman las partidas como las muestra el
// editor (sellingPrice o, en partidas viejas, price). Las que no están entregadas ni canceladas son las expuestas.
const chargeDiffers = new Tally();
// Entregadas cuyo cobro no cuadra con las partidas: el editor ya no deja cambiar sus importes (solo lo demás).
let deliveredPaidMismatch = 0;
let deliveredWithoutPayments = 0;
const totalAbsent = new Tally();
let totalAbove = 0;
let totalBelow = 0;
let mismatchTotalAbsent = 0;
let totalAbsentWithAlt = 0;
const totalCostKind: Record<string, number> = {};

// ── 7 y 9. Fechas ─────────────────────────────────────────────────────────────
const createdKind: Record<string, number> = {};
const updatedKind: Record<string, number> = {};
let createdParsable = 0;
const serviceDateKind: Record<string, number> = {};
const createdAfterServiceDate = new Tally();
const createdNearUpdatedOld = new Tally();
const nowMs = startedAt.getTime();

// ── 8. Vehículo ───────────────────────────────────────────────────────────────
const vehicleMissing = new Tally();
const vehicleIdEmpty = new Tally();

// ── 5. publicId ───────────────────────────────────────────────────────────────
const withoutPublicId = new Tally();
const serviceById = new Map<string, ServiceDoc>();
const serviceByPublicId = new Map<string, ServiceDoc>();

const bump = (rec: Record<string, number>, key: string) => {
  rec[key] = (rec[key] ?? 0) + 1;
};

for (const s of services) {
  serviceById.set(s.id, s);
  if (s.publicId) serviceByPublicId.set(s.publicId, s);
  else withoutPublicId.add(s.status);

  if (s.itemsNotArray) docsItemsNotArray++;
  if (s.items.length === 0) docsWithoutItems++;
  const seen = new Set<ItemKey>();
  const mark = (k: ItemKey) => {
    itemTallies[k].items++;
    seen.add(k);
  };
  let sum = 0;
  let sumShown = 0;
  for (const raw of s.items) {
    mark('total');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      mark('notObject');
      continue;
    }
    const item = raw as Record<string, unknown>;
    const name = text(item.name);
    const itemName = text(item.itemName);
    const serviceType = text(item.serviceType);
    if (serviceType) {
      mark('formB');
      if (!name) mark('formBNoName');
      else if (!itemName) mark('formBNoItemName');
      else mark('formBFull');
      if (name === serviceType && itemName === serviceType) mark('formBOverwritten');
    } else if (!name) mark('noType');
    else if (!itemName) mark('formC');
    else mark('formA');
    if (name && itemName === name) mark(serviceType ? 'sameNameWithType' : 'sameNameNoType');
    if (typeof item.sellingPrice === 'string') {
      mark('priceString');
      if (item.sellingPrice.trim() === '' && toNumber(item.price) !== 0) mark('priceEmptyWithPrice');
    } else if (item.sellingPrice === undefined || item.sellingPrice === null) {
      mark('priceMissing');
      if (typeof item.price === 'number' && item.price !== 0) mark('priceMissingWithPrice');
    }
    sum += toNumber(item.sellingPrice);
    const emptyPrice = item.sellingPrice === undefined || item.sellingPrice === null || item.sellingPrice === '';
    sumShown += toNumber(emptyPrice ? item.price : item.sellingPrice);
  }
  for (const k of seen) itemTallies[k].docs++;

  const tc = s.totalCost;
  bump(totalCostKind, tc === undefined ? 'ausente' : tc === null ? 'null' : typeof tc === 'number' ? 'número' : typeof tc === 'string' ? 'texto' : 'otro');
  const diff = toNumber(tc) - sum;
  if (tc === undefined || tc === null) {
    totalAbsent.add(s.status);
    if (toNumber(s.altTotal) !== 0) totalAbsentWithAlt++;
  }
  if (typeof tc !== 'number' || Math.abs(tc - sumShown) > MONEY_TOLERANCE) chargeDiffers.add(s.status);
  if (s.status === 'Entregado') {
    if (s.paid === null) deliveredWithoutPayments++;
    else if (Math.abs(s.paid - sumShown) > MONEY_TOLERANCE) deliveredPaidMismatch++;
  }
  if (Math.abs(diff) > MONEY_TOLERANCE) {
    totalMismatch.add(s.status);
    if (tc === undefined || tc === null) mismatchTotalAbsent++;
    if (diff > 0) totalAbove++;
    else totalBelow++;
  }

  bump(createdKind, dateKind(s.createdAt));
  bump(updatedKind, dateKind(s.updatedAt));
  bump(serviceDateKind, dateKind(s.serviceDate));
  const createdMs = toMillis(s.createdAt);
  const updatedMs = toMillis(s.updatedAt);
  const serviceMs = toMillis(s.serviceDate);
  if (createdMs !== null) createdParsable++;
  if (createdMs !== null && serviceMs !== null && createdMs - serviceMs > 2 * DAY_MS) createdAfterServiceDate.add(s.status);
  if (createdMs !== null && updatedMs !== null && serviceMs !== null && Math.abs(updatedMs - createdMs) < 120_000 && nowMs - serviceMs > 2 * DAY_MS) {
    createdNearUpdatedOld.add(s.status);
  }

  if (!s.vehicleId) vehicleIdEmpty.add(s.status);
  else if (!vehicleIds.has(s.vehicleId)) vehicleMissing.add(s.status);
}

// ── 5 y 6. Copias públicas ────────────────────────────────────────────────────
const publicIds = new Set(publics.map((p) => p.id));
let publicWithoutServiceId = 0;
let publicLinkedById = 0;
let publicDangling = 0;
let orphanQuote = 0;
let orphanOther = 0;
const copiesPerService = new Map<string, number>();
const canonicalPerService = new Map<string, number>();
const sigReceptionLost = new Tally();
const sigDeliveryLost = new Tally();
const statusDiffers = new Tally();
let canonicalCount = 0;

for (const p of publics) {
  let svc: ServiceDoc | undefined;
  if (p.serviceId) {
    svc = serviceById.get(p.serviceId);
    if (!svc) {
      publicDangling++;
      continue;
    }
  } else {
    publicWithoutServiceId++;
    svc = serviceByPublicId.get(p.id) ?? serviceById.get(p.id);
    if (!svc) continue;
    publicLinkedById++;
  }
  copiesPerService.set(svc.id, (copiesPerService.get(svc.id) ?? 0) + 1);
  const canonical = p.id === svc.publicId || p.id === svc.id;
  if (!canonical) {
    if (svc.status === 'Cotizacion') orphanQuote++;
    else orphanOther++;
    continue;
  }
  canonicalCount++;
  canonicalPerService.set(svc.id, (canonicalPerService.get(svc.id) ?? 0) + 1);
  if (svcReception.withValue.has(svc.id) && !pubReception.withValue.has(p.id)) sigReceptionLost.add(svc.status);
  if (svcDelivery.withValue.has(svc.id) && !pubDelivery.withValue.has(p.id)) sigDeliveryLost.add(svc.status);
  if (p.status !== svc.status) statusDiffers.add(svc.status);
}

let servicesWithExtraCopies = 0;
let extraCopies = 0;
for (const n of copiesPerService.values()) {
  if (n > 1) {
    servicesWithExtraCopies++;
    extraCopies += n - 1;
  }
}
const servicesWithTwoCanonical = [...canonicalPerService.values()].filter((n) => n > 1).length;
const canonicalMissing = new Tally();
for (const s of services) if (!publicIds.has(s.publicId || s.id)) canonicalMissing.add(s.status);

// ── 4. Firmas ─────────────────────────────────────────────────────────────────
const legacyDelivery = new Tally();
const migrationCandidates = new Tally();
for (const id of svcDeliveryLegacy.withValue) {
  const s = serviceById.get(id);
  if (!s) continue;
  legacyDelivery.add(s.status);
  if (!svcDelivery.withValue.has(id)) migrationCandidates.add(s.status);
}

// Cada documento leído cae en exactamente una clase; los que aparecieron entre lecturas no cuentan.
function presenceRows(id: string, label: string, p: Presence, all: Set<string>, unit: string): Row[] {
  const counts = { withValue: 0, nullValue: 0, absent: 0, emptyString: 0, other: 0 };
  for (const docId of all) {
    if (!p.exists.has(docId)) counts.absent++;
    else if (p.withValue.has(docId)) counts.withValue++;
    else if (p.nullValue.has(docId)) counts.nullValue++;
    else if (p.emptyString.has(docId)) counts.emptyString++;
    else counts.other++;
  }
  const strays = [...p.exists].filter((docId) => !all.has(docId)).length;
  if (strays > 0) warnings.push(`${label}: ${strays} docs aparecieron entre lecturas (cambios en vivo); no cuentan.`);
  return [
    row(id, `${label}: con valor`, counts.withValue, unit),
    row(id, `${label}: null explícito`, counts.nullValue, unit),
    row(id, `${label}: ausente`, counts.absent, unit),
    row(id, `${label}: texto vacío`, counts.emptyString, unit),
    row(id, `${label}: otro tipo`, counts.other, unit),
  ];
}

const serviceIdSet = new Set(services.map((s) => s.id));
const itemRow = (id: string, medida: string, k: ItemKey) => row(id, medida, itemTallies[k].items, 'partidas', { ordenes: itemTallies[k].docs });
const recordRow = (id: string, medida: string, rec: Record<string, number>, unidad: string) =>
  row(id, medida, Object.values(rec).reduce((a, b) => a + b, 0), unidad, { porEstado: rec });

const sections: Section[] = [
  {
    titulo: '1. Órdenes de servicio (serviceRecords)',
    filas: [rowByStatus('base', 'Total de órdenes', byStatus)],
  },
  {
    titulo: '2. Partidas (serviceItems[]) — formas excluyentes: B primero, luego A / C / sin tipo',
    filas: [
      itemRow('base', 'Partidas totales', 'total'),
      row('base', 'Órdenes sin partidas (vacío o ausente)', docsWithoutItems, 'órdenes'),
      row('base', 'Órdenes con serviceItems que no es arreglo', docsItemsNotArray, 'órdenes'),
      itemRow('base', 'Partidas que no son objeto', 'notObject'),
      itemRow('PIVOT-20', 'Forma A: sin serviceType, con name e itemName', 'formA'),
      itemRow('PIVOT-20', 'Forma B (legacy): con serviceType', 'formB'),
      itemRow('PIVOT-20', '  B con name e itemName', 'formBFull'),
      itemRow('PIVOT-20', '  B con name, itemName vacío', 'formBNoItemName'),
      itemRow('PIVOT-20', '  B sin name', 'formBNoName'),
      itemRow('PIVOT-20', 'Forma C: sin serviceType, name sí, itemName vacío', 'formC'),
      itemRow('SRV-14', 'Sin tipo: sin serviceType y name vacío', 'noType'),
      itemRow('SRV-03', 'itemName === name, sin serviceType (descripción pisada)', 'sameNameNoType'),
      itemRow('SRV-03', 'itemName === name, con serviceType', 'sameNameWithType'),
      itemRow('SRV-03', 'B pisado: name === serviceType === itemName', 'formBOverwritten'),
      itemRow('SRV-14', 'sellingPrice como texto', 'priceString'),
      itemRow('SRV-14', '  de ellas vacío con price distinto de 0', 'priceEmptyWithPrice'),
      itemRow('SRV-14', 'sellingPrice ausente o null', 'priceMissing'),
      itemRow('SRV-14', '  de ellas con price numérico distinto de 0', 'priceMissingWithPrice'),
    ],
  },
  {
    titulo: `3. totalCost frente a Σ sellingPrice (diferencia > ${MONEY_TOLERANCE})`,
    filas: [
      rowByStatus('SRV-14', 'Órdenes con totalCost ≠ Σ sellingPrice', totalMismatch),
      row('SRV-14', '  totalCost mayor que la suma', totalAbove, 'órdenes'),
      row('SRV-14', '  totalCost menor que la suma', totalBelow, 'órdenes'),
      row('SRV-14', '  de ellas con totalCost ausente o null (cuenta como 0)', mismatchTotalAbsent, 'órdenes'),
      recordRow('SRV-14', 'Tipo de totalCost', totalCostKind, 'órdenes'),
      row('SRV-14', 'totalCost ausente o null, con totalAmount o total distinto de 0', totalAbsentWithAlt, 'órdenes'),
      rowByStatus('SRV-14', 'totalCost ausente o null (por estado)', totalAbsent),
      rowByStatus('SRV-14', 'Cobro ≠ Σ partidas como las muestra el editor (sellingPrice o price; total no numérico cuenta)', chargeDiffers),
      row('SRV-33', 'Entregadas con Σ payments ≠ Σ partidas', deliveredPaidMismatch, 'órdenes'),
      row('SRV-33', 'Entregadas sin arreglo payments', deliveredWithoutPayments, 'órdenes'),
    ],
  },
  {
    titulo: '4. Firmas en serviceRecords',
    filas: [
      rowByStatus('SRV-13', 'Con deliverySignatureDataUrl no vacío', legacyDelivery),
      rowByStatus('SRV-13', '  de ellas con customerSignatureDelivery vacío (candidatas a migrar)', migrationCandidates),
      ...presenceRows('SRV-13', 'deliverySignatureDataUrl', svcDeliveryLegacy, serviceIdSet, 'órdenes'),
      ...presenceRows('PIVOT-21', 'customerSignatureReception', svcReception, serviceIdSet, 'órdenes'),
      ...presenceRows('PIVOT-21', 'customerSignatureDelivery', svcDelivery, serviceIdSet, 'órdenes'),
    ],
  },
  {
    titulo: '5. publicId y copias públicas (publicServices)',
    filas: [
      rowByStatus('SRV-V01', 'Órdenes sin publicId', withoutPublicId),
      row('SRV-V01', 'Copias públicas totales', publics.length, 'copias'),
      row('SRV-V01', 'Públicas sin serviceId', publicWithoutServiceId, 'copias'),
      row('SRV-V01', '  de ellas enlazadas por su id (= publicId o id de una orden)', publicLinkedById, 'copias'),
      row('SRV-V01', '  de ellas sin orden enlazable', publicWithoutServiceId - publicLinkedById, 'copias'),
      row('SRV-V01', 'Públicas cuyo serviceId apunta a una orden inexistente', publicDangling, 'copias'),
      row('SRV-V01', 'Huérfanas (orden existe; id ≠ publicId ≠ id) con orden en Cotizacion', orphanQuote, 'copias'),
      row('SRV-V01', 'Huérfanas (orden existe; id ≠ publicId ≠ id) con orden en otro estado', orphanOther, 'copias'),
      row('SRV-V01', 'Órdenes con más de una copia pública', servicesWithExtraCopies, 'órdenes'),
      row('SRV-V01', '  copias que sobran', extraCopies, 'copias'),
      row('SRV-V01', 'Órdenes con dos copias canónicas (una en publicId y otra en su id)', servicesWithTwoCanonical, 'órdenes'),
      rowByStatus('SRV-34', 'Órdenes sin copia canónica (publicServices/{publicId || id} no existe)', canonicalMissing),
    ],
  },
  {
    titulo: '6. Copia pública canónica pisada',
    filas: [
      row('SRV-09', 'Copias canónicas revisadas', canonicalCount, 'copias'),
      rowByStatus('SRV-09', 'Firma de recepción: la orden la tiene y la copia no', sigReceptionLost, 'copias'),
      rowByStatus('SRV-09', 'Firma de entrega: la orden la tiene y la copia no', sigDeliveryLost, 'copias'),
      rowByStatus('SRV-09', 'status de la copia ≠ status de la orden (por estado de la orden)', statusDiffers, 'copias'),
      ...presenceRows('SRV-09', 'Copia: customerSignatureReception', pubReception, publicIds, 'copias'),
      ...presenceRows('SRV-09', 'Copia: customerSignatureDelivery', pubDelivery, publicIds, 'copias'),
    ],
  },
  {
    titulo: '7. createdAt',
    filas: [
      recordRow('SRV-31', 'Tipo de createdAt', createdKind, 'órdenes'),
      row('SRV-31', 'createdAt interpretable como fecha (base de las dos filas siguientes)', createdParsable, 'órdenes'),
      recordRow('SRV-31', 'Tipo de updatedAt', updatedKind, 'órdenes'),
      rowByStatus('SRV-31', 'createdAt más de 2 días después de serviceDate', createdAfterServiceDate),
      rowByStatus('SRV-31', 'createdAt a < 120 s de updatedAt y serviceDate de hace > 2 días', createdNearUpdatedOld),
    ],
  },
  {
    titulo: '8. Vehículo de la orden',
    filas: [
      rowByStatus('CAT-V01', 'vehicleId no vacío y vehicles/{vehicleId} no existe', vehicleMissing),
      rowByStatus('SRV-32', 'Órdenes sin vehicleId', vehicleIdEmpty),
    ],
  },
  {
    titulo: '9. serviceDate',
    filas: [recordRow('hidratación', 'Tipo de serviceDate', serviceDateKind, 'órdenes')],
  },
];

const methods = [svcReception, svcDelivery, svcDeliveryLegacy, pubReception, pubDelivery].map((p) => p.method);
const report = {
  proyecto: connection.projectId,
  modo: connection.mode,
  credenciales: connection.credentials,
  fechaCDMX: stamp,
  soloLectura: true,
  leidos: { serviceRecords: services.length, publicServices: publics.length, vehicles: vehicleIds.size },
  metodoFirmas: methods.every((m) => m === 'índice') ? 'índice (solo ids)' : 'mixto: ver avisos',
  secciones: sections,
  avisos: warnings,
};

if (JSON_MODE) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const fmt = (n: number) => n.toLocaleString('es-MX');
  const LABEL_WIDTH = 86;
  console.log(`Medición de integridad de órdenes — SOLO LECTURA, cero escrituras`);
  console.log(`Proyecto: ${report.proyecto} (${report.modo}) · credenciales: ${report.credenciales}`);
  console.log(`Fecha: ${report.fechaCDMX} (America/Mexico_City)`);
  console.log(
    `Leídos: serviceRecords ${fmt(services.length)} · publicServices ${fmt(publics.length)} · vehicles ${fmt(vehicleIds.size)} · firmas por ${report.metodoFirmas}`,
  );
  for (const s of sections) {
    console.log(`\n${s.titulo}`);
    for (const r of s.filas) {
      const label = `  [${r.id}] ${r.medida} `.padEnd(LABEL_WIDTH, '.');
      const docs = r.ordenes !== undefined ? ` (en ${fmt(r.ordenes)} órdenes)` : '';
      console.log(`${label} ${fmt(r.valor).padStart(7)} ${r.unidad}${docs}`);
      if (r.porEstado && Object.keys(r.porEstado).length > 0) {
        const parts = Object.entries(r.porEstado)
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `${k} ${fmt(v)}`);
        console.log(`${' '.repeat(8)}${parts.join(' · ')}`);
      }
    }
  }
  if (warnings.length > 0) {
    console.log('\nAvisos');
    for (const w of warnings) console.log(`  - ${w}`);
  }
  console.log('\nNada se escribió en Firestore.');
}
