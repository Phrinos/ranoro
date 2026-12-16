// Sanea lo que dejó la facturación vieja (CFDI 4.0 vía Facturapi; plan durango-carroceria, carril C). Tres partes:
//   1. Facturas simuladas. Sin llave en settings/billing, el código viejo «timbraba» con un id `mock_inv_<ms>` y un PDF
//      de ejemplo y lo guardaba en el ticket (y en su copia pública) como si fuera un CFDI: el ticket quedaba facturado
//      sin existir ante el SAT y el portal ya no dejaba facturarlo. En serviceRecords, sales y publicServices, a todo doc
//      cuyo invoiceId empieza con mock_inv_ le quita invoiceId, invoiceStatus, invoiceUrl, invoicedAt, billingData,
//      invoiceCancellationStatus e invoicingLockAt: el ticket vuelve a poder facturarse.
//   2. CFDI reales del código viejo (invoiceId de texto que no es mock_inv_) en serviceRecords y sales. El panel
//      /facturacion ya solo lista el índice de servidor cfdiInvoices/{invoiceId} (lo escribe persistInvoice en
//      src/lib/server/invoicing.ts) y los CFDI viejos no lo tienen. Si falta, lo crea con lo que trae el ticket
//      (source 'legado'; livemode null: el código viejo no lo guardaba y pudo timbrar con la llave de pruebas; uuid,
//      paymentForm e idempotencyKey null; autor claudio) y quita del ticket billingData e invoiceUrl: los datos fiscales
//      quedan solo en el índice. Si el índice ya existe y es de ese ticket, solo quita esos dos campos. Un invoiceId
//      repetido entre tickets, un índice de otro ticket, un índice sin datos fiscales cuando el ticket sí los trae o un
//      id que el panel no abre: solo se reporta («conflicto»), no se toca.
//   3. settings/billing: reporta SOLO si hay cada campo (nunca valores) y borra testSecretKey, facturapiUser y
//      facturapiPass, que el código nuevo ya no lee (OBSOLETE_BILLING_FIELDS). liveSecretKey se queda: es la llave en uso.
//
// Lo corre el DUEÑO, en producción y DESPUÉS del ship del corte de facturación: con el código viejo arriba, un ticket
// saneado en (1) podría volver a «timbrarse» simulado y el panel viejo dejaría de ver los datos fiscales de (2).
//   node scripts/sanear-facturacion.ts                         → DRY-RUN contra producción (.firebaserc): no escribe nada
//   node scripts/sanear-facturacion.ts --aplicar               → escribe
//   node scripts/sanear-facturacion.ts --aplicar --limit N     → ensayo: los primeros N de la parte 1 y de la parte 2;
//                                                                settings/billing no se toca
//   node scripts/sanear-facturacion.ts --revertir <respaldo.json> [--aplicar]
//                                                              → deshace las partes 1 y 2 de esa corrida
// Emulador: FIRESTORE_EMULATOR_HOST=127.0.0.1:<puerto> GCLOUD_PROJECT=demo-… (puertos del carril en
// .env.development.local). Desde un carril sin esas variables el script aborta en vez de ir a producción.
//
// Respaldo y reversa. Con --aplicar, ANTES de la primera escritura deja un respaldo en ~/ranoro-informes/ (o
// RANORO_INFORMES_DIR), fuera del repo y con permisos 0600, y lo reescribe tras cada escritura confirmada: ids y valor
// previo de cada campo que se quita (lleva RFC, nombre y correo fiscales: no se comparte) y, por índice creado, su hora
// de escritura. La reversa devuelve los campos que sigan ausentes (una simulada solo si el ticket no se facturó después)
// y borra el índice creado solo si nadie lo ha modificado desde entonces (una cancelación desde el panel lo conserva).
// La parte 3 NO tiene reversa por diseño: los valores son secretos y no se respaldan; el código nuevo no los lee. Si
// facturapiPass estaba guardada, el dueño rota la contraseña de la cuenta de Facturapi.
//
// Consola e informe (ambos modos): conteos del servidor antes y después, nombres de campo, booleanos y hasta 5 ids de
// documento por categoría; nunca RFC, nombres, correos ni llaves. De una copia pública se muestra el id de su orden,
// nunca el de la copia (es la llave del enlace del cliente). Cada escritura va en su propio lote con la precondición de
// que el doc no cambió desde que se leyó y con su entrada de auditLogs (autor claudio / Cambios de Claudio); a los
// tickets se les pone updatedByUid/updatedByName (no updatedAt, como los otros scripts), a las copias públicas nada
// (lista blanca del portal). Lecturas paginadas de 300. Idempotente: la segunda corrida no encuentra nada que hacer.
// Sin triggers: functions/ solo exporta crons y una callable.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import {
  FieldValue,
  Timestamp,
  getFirestore,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
  type WriteBatch,
} from 'firebase-admin/firestore';
import type * as Money from '../src/lib/money';

// node no resuelve el alias '@/': el módulo compartido se carga por URL (no importa nada).
const { round2, toNumber } = (await import(new URL('../src/lib/money.ts', import.meta.url).href)) as typeof Money;

const NOMBRE = 'sanear-facturacion';
const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGINA = 300;
const LOTE_LECTURA = 100;
const PAUSA_CADA = 50;
const PAUSA_MS = 250;
const MUESTRA = 5;

// Espejo de módulos `server-only` (fuera de Next el paquete server-only truena y usan el alias '@/'): verificarEspejo()
// aborta si la app ya no declara lo mismo.
const BILLING_SETTINGS_DOC = 'settings/billing'; // src/lib/server/facturapi.ts
const BILLING_KEY_FIELD = 'liveSecretKey'; // src/lib/server/facturapi.ts
const OBSOLETE_BILLING_FIELDS = ['testSecretKey', 'facturapiUser', 'facturapiPass'] as const; // src/lib/server/facturapi.ts
const CFDI_INVOICES_COLLECTION = 'cfdiInvoices'; // src/lib/server/invoicing.ts
const SAFE_INVOICE_ID = /^[a-zA-Z0-9_-]{3,80}$/; // src/lib/server/invoice-admin.ts: el panel no abre otro id
// createSatInvoice del código viejo simulaba con `mock_inv_${Date.now()}`. Rango de prefijo: '`' (0x60) sigue a '_'.
const MOCK_PREFIX = 'mock_inv_';
const MOCK_PREFIX_END = 'mock_inv`';
const MOCK_FIELDS = ['invoiceId', 'invoiceStatus', 'invoiceUrl', 'invoicedAt', 'billingData', 'invoiceCancellationStatus', 'invoicingLockAt'] as const;
const LEGACY_TICKET_FIELDS = ['billingData', 'invoiceUrl'] as const;
const TICKETS = ['serviceRecords', 'sales'] as const;
const CON_FACTURA = ['serviceRecords', 'sales', 'publicServices'] as const;
type Ticket = (typeof TICKETS)[number];
type ColeccionFactura = (typeof CON_FACTURA)[number];
const esTicket = (c: ColeccionFactura): c is Ticket => c !== 'publicServices';

function abortar(mensaje: string): never {
  console.error(`${NOMBRE}: ${mensaje}`);
  process.exit(1);
}

function leerArgs(sinValor: string[], conValor: string[]) {
  const banderas = new Set<string>();
  const valores = new Map<string, string>();
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) abortar(`argumento suelto: ${a}`);
    if (banderas.has(a) || valores.has(a)) abortar(`bandera repetida: ${a}`);
    if (sinValor.includes(a)) banderas.add(a);
    else if (conValor.includes(a)) {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) abortar(`${a} necesita un valor`);
      valores.set(a, v);
      i++;
    } else abortar(`bandera desconocida: ${a}`);
  }
  return { banderas, valores };
}

const { banderas, valores } = leerArgs(['--aplicar'], ['--revertir', '--limit']);
const APLICAR = banderas.has('--aplicar');
const REVERTIR = valores.get('--revertir') ?? null;
const LIMIT_TXT = valores.get('--limit') ?? null;
const LIMIT = LIMIT_TXT === null ? 0 : Number(LIMIT_TXT);
if (LIMIT_TXT !== null && (!Number.isInteger(LIMIT) || LIMIT <= 0)) abortar('--limit debe ser un entero mayor que 0');
if (REVERTIR && LIMIT) abortar('--revertir no se combina con --limit');

function verificarEspejo() {
  const espejo: Array<[string, string]> = [
    ['src/lib/server/facturapi.ts', `export const BILLING_SETTINGS_DOC = '${BILLING_SETTINGS_DOC}';`],
    ['src/lib/server/facturapi.ts', `export const BILLING_KEY_FIELD = '${BILLING_KEY_FIELD}';`],
    ['src/lib/server/facturapi.ts', `export const OBSOLETE_BILLING_FIELDS = [${OBSOLETE_BILLING_FIELDS.map((f) => `'${f}'`).join(', ')}] as const;`],
    ['src/lib/server/invoicing.ts', `export const CFDI_INVOICES_COLLECTION = '${CFDI_INVOICES_COLLECTION}';`],
    ['src/lib/server/invoice-admin.ts', `export const SAFE_INVOICE_ID = ${SAFE_INVOICE_ID.toString()};`],
  ];
  for (const [archivo, linea] of espejo) {
    const ruta = join(RAIZ, archivo);
    if (!existsSync(ruta) || !readFileSync(ruta, 'utf8').includes(linea)) {
      abortar(`${archivo} ya no declara «${linea}»: actualiza el espejo de este script antes de correrlo`);
    }
  }
}

function proyectoDeFirebaserc(): string {
  const rc = JSON.parse(readFileSync(join(RAIZ, '.firebaserc'), 'utf8')) as { projects?: { default?: string } };
  const id = rc.projects?.default;
  if (!id) abortar('.firebaserc sin projects.default');
  return id;
}

// Un carril (scripts/dev/carril.sh) declara el emulador en estos archivos. Sin FIRESTORE_EMULATOR_HOST exportado, el
// script cargaría .env.local e iría a PRODUCCIÓN creyendo hablar con el emulador: se aborta antes de leer la llave.
function guardaDeCarril() {
  const declaran = ['.env.development.local', '.env.production.local'].filter((f) => {
    const ruta = join(RAIZ, f);
    return existsSync(ruta) && /^\s*(export\s+)?FIRESTORE_EMULATOR_HOST\s*=\s*\S/m.test(readFileSync(ruta, 'utf8'));
  });
  if (declaran.length === 0) return;
  if (process.env.RANORO_CARRIL_A_PRODUCCION === '1') {
    console.warn(`AVISO: este árbol es un carril (${declaran.join(', ')} ${declaran.length > 1 ? 'declaran' : 'declara'} el emulador), pero RANORO_CARRIL_A_PRODUCCION=1 pide PRODUCCIÓN.`);
    return;
  }
  abortar(`este árbol es un carril configurado para el emulador (${declaran.join(', ')} ${declaran.length > 1 ? 'declaran' : 'declara'} FIRESTORE_EMULATOR_HOST). Exporta FIRESTORE_EMULATOR_HOST y GCLOUD_PROJECT=demo-*, o corre el script desde el árbol principal. Para ir a producción desde este carril a propósito: RANORO_CARRIL_A_PRODUCCION=1.`);
}

function iniciar(): { db: Firestore; destino: string } {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(`con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    initializeApp({ projectId });
    return { db: getFirestore(), destino: `emulador ${process.env.FIRESTORE_EMULATOR_HOST} (${projectId})` };
  }
  guardaDeCarril();
  const projectId = proyectoDeFirebaserc();
  const envLocal = join(RAIZ, '.env.local');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync(envLocal)) process.loadEnvFile(envLocal);
  if (process.env.FIRESTORE_EMULATOR_HOST) abortar('.env.local define FIRESTORE_EMULATOR_HOST: destino ambiguo, no sigo');
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) abortar('falta FIREBASE_SERVICE_ACCOUNT_KEY (en el entorno o en .env.local)');
  const sa = JSON.parse(raw) as { project_id?: string };
  if (sa.project_id !== projectId) abortar(`la llave es de "${sa.project_id}" y .firebaserc dice "${projectId}"`);
  initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]), projectId });
  return { db: getFirestore(), destino: `PRODUCCIÓN (${projectId})` };
}

verificarEspejo();
const dirInformes = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
if (dirInformes === RAIZ || dirInformes.startsWith(RAIZ + sep)) abortar(`los respaldos no van dentro del repo (${dirInformes})`);
const sello = new Date().toISOString().replace(/[:.]/g, '-');

function guardar(nombre: string, datos: unknown): string {
  mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
  const ruta = join(dirInformes, `${nombre}-${sello}.json`);
  writeFileSync(ruta, JSON.stringify(datos, null, 2), { mode: 0o600 });
  chmodSync(ruta, 0o600);
  return ruta;
}

const { db, destino } = iniciar();

type Doc = QueryDocumentSnapshot<DocumentData>;
type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const codigo = (e: unknown) => (e as { code?: unknown } | null)?.code;
const esPrecondicion = (e: unknown) => codigo(e) === 9 || codigo(e) === 5; // FAILED_PRECONDITION / NOT_FOUND
const yaExiste = (e: unknown) => codigo(e) === 6; // ALREADY_EXISTS
const primeraLinea = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0].replace(/\(.*\)/, '').trim() : String(e));
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const textoDe = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const lista = (ids: string[]) => (ids.length ? ids.join(', ') : '(ninguno)');

// El respaldo es JSON: las fechas de Firestore se guardan marcadas para devolverlas como Timestamp en la reversa.
type Guardado = null | boolean | number | string | Guardado[] | { [k: string]: Guardado };
function aJson(v: unknown): Guardado {
  if (v instanceof Timestamp) return { __timestamp: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map(aJson);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, aJson(x)]));
  if (v === undefined) return null;
  return v as Guardado;
}
function deJson(v: Guardado): unknown {
  if (Array.isArray(v)) return v.map(deJson);
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === '__timestamp' && typeof v.__timestamp === 'string') return Timestamp.fromDate(new Date(v.__timestamp));
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deJson(x)]));
  }
  return v;
}
/** ¿aJson lo guarda sin pérdida? Una referencia, un GeoPoint, bytes o un número no finito no volverían igual. */
function respaldable(v: unknown): boolean {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (v instanceof Timestamp) return true;
  if (Array.isArray(v)) return v.every(respaldable);
  if (typeof v !== 'object') return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return (proto === Object.prototype || proto === null) && Object.values(v).every(respaldable);
}

/** Hora exacta de una escritura (con nanosegundos): la reversa la compara con el updateTime del índice. */
interface Hora { segundos: number; nanos: number }
const aHora = (t: Timestamp): Hora => ({ segundos: t.seconds, nanos: t.nanoseconds });
const mismaHora = (t: Timestamp | undefined, h: Hora | null) => !!t && !!h && t.seconds === h.segundos && t.nanoseconds === h.nanos;

async function leerTodo(q: Query<DocumentData>): Promise<Doc[]> {
  const out: Doc[] = [];
  let ultimo: Doc | undefined;
  for (;;) {
    let p = q.limit(PAGINA);
    if (ultimo) p = p.startAfter(ultimo);
    const snap = await p.get();
    out.push(...snap.docs);
    if (snap.size < PAGINA) return out;
    ultimo = snap.docs[snap.docs.length - 1];
  }
}

async function leerVarios(refs: DocumentReference<DocumentData>[]): Promise<DocumentSnapshot<DocumentData>[]> {
  const out: DocumentSnapshot<DocumentData>[] = [];
  for (let i = 0; i < refs.length; i += LOTE_LECTURA) out.push(...(await db.getAll(...refs.slice(i, i + LOTE_LECTURA))));
  return out;
}

const contar = async (q: Query<DocumentData>) => (await q.count().get()).data().count;
const rangoMock = (c: ColeccionFactura) => db.collection(c).where('invoiceId', '>=', MOCK_PREFIX).where('invoiceId', '<', MOCK_PREFIX_END).orderBy('invoiceId');
const conInvoiceIdTexto = (c: ColeccionFactura) => db.collection(c).where('invoiceId', '>', '').orderBy('invoiceId');
const esMock = (v: unknown) => typeof v === 'string' && v.startsWith(MOCK_PREFIX);
const indiceRef = (invoiceId: string) => db.collection(CFDI_INVOICES_COLLECTION).doc(invoiceId);
const entidadAudit = (c: ColeccionFactura) => (c === 'sales' ? 'Venta' : 'Servicio');

// ── Espejos de la app (no exportados o server-only) ─────────────────────────────────────────────────────────────────

/** ticketTotalOf (src/lib/server/facturapi.ts): total con IVA que pagó el cliente. */
const totalDelTicket = (d: DocumentData, c: Ticket) => round2(toNumber(c === 'sales' ? d.totalAmount ?? d.total : d.totalCost ?? d.total));

/** folioOf (src/lib/server/invoicing.ts): el folio impreso o, sin él, los últimos 6 del id. */
const folioDelTicket = (d: DocumentData, id: string) => textoDe(d.folio) || id.slice(-6).toUpperCase();

/** keyModeOf (src/lib/server/facturapi.ts), solo para decir de qué tipo es la llave guardada. */
function modoDeLlave(v: unknown): 'live' | 'test' | 'formato no reconocido' | null {
  const k = textoDe(v);
  if (!k) return null;
  if (/^sk_live_\S{8,}$/.test(k)) return 'live';
  if (/^sk_test_\S{8,}$/.test(k)) return 'test';
  return 'formato no reconocido';
}

function fechaIso(v: unknown): string | null {
  const d = v instanceof Timestamp ? v.toDate() : typeof v === 'string' && v.trim() ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

/** El panel ordena el historial por invoicedAt (texto ISO): sin ella el CFDI no aparecería. */
function fechaDeFactura(d: DocumentData, c: Ticket, snap: Doc): { iso: string; inferida: boolean } {
  const propia = fechaIso(d.invoicedAt);
  if (propia) return { iso: propia, inferida: false };
  // Como invoicingDateOf (src/lib/billing/policy.ts): la entrega de la orden o la fecha de la venta.
  const delTicket = c === 'serviceRecords' ? fechaIso(d.deliveryDateTime) : fechaIso(d.saleDate ?? d.createdAt);
  return { iso: delTicket ?? snap.updateTime.toDate().toISOString(), inferida: true };
}

/** billingData del formulario viejo ({ rfc, name, email, address: { zip }, taxSystem, cfdiUse }) a la forma del índice. */
function datosFiscales(v: unknown) {
  if (!esObjeto(v)) return null;
  const direccion = esObjeto(v.address) ? v.address : {};
  return {
    rfc: textoDe(v.rfc).toUpperCase(),
    name: textoDe(v.name),
    email: textoDe(v.email),
    zip: textoDe(v.zip) || textoDe(direccion.zip),
    taxSystem: textoDe(v.taxSystem),
    cfdiUse: textoDe(v.cfdiUse) || null,
  };
}

// ── Medición contra el servidor ─────────────────────────────────────────────────────────────────────────────────────

interface Medida {
  simuladas: Conteo;
  invoiceIdTexto: Conteo;
  invoiceIdNoTextoOVacio: Conteo;
  conBillingData: Conteo;
  conInvoiceUrl: Conteo;
  indice: number;
  indiceLegado: number;
}

async function medir(): Promise<Medida> {
  const m: Medida = { simuladas: {}, invoiceIdTexto: {}, invoiceIdNoTextoOVacio: {}, conBillingData: {}, conInvoiceUrl: {}, indice: 0, indiceLegado: 0 };
  for (const c of CON_FACTURA) {
    const col = db.collection(c);
    const [simuladas, texto, noNulo, billing, url] = await Promise.all([
      contar(rangoMock(c)),
      contar(col.where('invoiceId', '>', '')),
      contar(col.where('invoiceId', '!=', null)),
      contar(col.where('billingData', '!=', null)),
      contar(col.where('invoiceUrl', '!=', null)),
    ]);
    m.simuladas[c] = simuladas;
    m.invoiceIdTexto[c] = texto;
    m.invoiceIdNoTextoOVacio[c] = noNulo - texto;
    m.conBillingData[c] = billing;
    m.conInvoiceUrl[c] = url;
  }
  const idx = db.collection(CFDI_INVOICES_COLLECTION);
  [m.indice, m.indiceLegado] = await Promise.all([contar(idx), contar(idx.where('source', '==', 'legado'))]);
  return m;
}

const porColeccion = (c: Conteo, cols: readonly string[] = CON_FACTURA) => cols.map((k) => `${k} ${c[k] ?? 0}`).join(' · ');

function imprimirMedida(titulo: string, m: Medida) {
  console.log(`${titulo} (count del servidor):`);
  console.log(`  1. simuladas (invoiceId mock_inv_…): ${porColeccion(m.simuladas)}`);
  const reales = Object.fromEntries(TICKETS.map((c) => [c, (m.invoiceIdTexto[c] ?? 0) - (m.simuladas[c] ?? 0)]));
  console.log(`  2. tickets con CFDI real (invoiceId de texto, no mock_inv_): ${porColeccion(reales, TICKETS)} · índice ${CFDI_INVOICES_COLLECTION}: ${m.indice} (legado ${m.indiceLegado})`);
  console.log(`     con billingData: ${porColeccion(m.conBillingData)} · con invoiceUrl: ${porColeccion(m.conInvoiceUrl)}`);
  console.log(`     invoiceId que no es texto o está vacío (no se tocan): ${porColeccion(m.invoiceIdNoTextoOVacio)}`);
  console.log(`     copias públicas con CFDI real (aquí no se tocan; las limpia limpiar-copias-publicas.ts): ${(m.invoiceIdTexto.publicServices ?? 0) - (m.simuladas.publicServices ?? 0)}`);
}

// ── Lectura y clasificación ─────────────────────────────────────────────────────────────────────────────────────────

interface Simulada {
  coleccion: ColeccionFactura;
  id: string;
  /** Orden de la copia pública (la consola nunca imprime el id de la copia). En tickets, null. */
  serviceId: string | null;
  invoiceId: string;
  campos: Record<string, Guardado>;
}

type Conflicto = 'idRepetido' | 'idInvalido' | 'indiceDeOtroTicket' | 'indiceSinDatosFiscales' | 'sinRespaldoPosible';
const CONFLICTOS: Record<Conflicto, string> = {
  idRepetido: 'el mismo invoiceId está en más de un ticket',
  idInvalido: 'invoiceId que el panel no abre',
  indiceDeOtroTicket: 'el índice existe y es de otro ticket',
  indiceSinDatosFiscales: 'el índice existe sin billingData y el ticket sí lo trae',
  sinRespaldoPosible: 'billingData o invoiceUrl con un tipo que el respaldo no guarda',
};

interface Legado {
  coleccion: Ticket;
  id: string;
  invoiceId: string;
  folio: string;
  /** crear: índice nuevo (y limpiar el ticket si trae campos viejos); limpiar: solo el ticket. */
  accion: 'crear' | 'limpiar' | null;
  conflicto: Conflicto | null;
  quitados: Record<string, Guardado>;
  invoicedAtInferida: boolean;
}

interface Lectura {
  simuladas: Simulada[];
  /** Con un campo que el respaldo no guarda sin pérdida: no se tocan (muestra: colección/id u orden). */
  simuladasSinRespaldo: string[];
  legados: Legado[];
  /** Snapshots de lo leído, por `coleccion/id`: la precondición de cada escritura. */
  snaps: Map<string, Doc>;
  registros: Map<string, DocumentData>;
  simuladasLocales: Conteo;
}

const clave = (c: string, id: string) => `${c}/${id}`;

function camposPresentes(data: DocumentData, campos: readonly string[]): Record<string, Guardado> {
  return Object.fromEntries(campos.filter((k) => Object.hasOwn(data, k)).map((k) => [k, aJson(data[k])]));
}

/** Los campos que se quitarían caben en el respaldo sin pérdida (los ausentes no cuentan). */
const todoRespaldable = (data: DocumentData, campos: readonly string[]) => campos.every((k) => !Object.hasOwn(data, k) || respaldable(data[k]));

async function leer(): Promise<Lectura> {
  const snaps = new Map<string, Doc>();
  const simuladas: Simulada[] = [];
  const simuladasSinRespaldo: string[] = [];
  const simuladasLocales: Conteo = {};
  const reales: Array<{ coleccion: Ticket; snap: Doc }> = [];

  for (const c of CON_FACTURA) {
    // En los tickets, una sola lectura de todo invoiceId de texto separa simuladas y reales; en las copias, solo el rango.
    const docs = await leerTodo(esTicket(c) ? conInvoiceIdTexto(c) : rangoMock(c));
    for (const d of docs) {
      const data = d.data();
      if (esMock(data.invoiceId)) {
        sumar(simuladasLocales, c);
        const s: Simulada = {
          coleccion: c,
          id: d.id,
          serviceId: esTicket(c) ? null : textoDe(data.serviceId) || null,
          invoiceId: data.invoiceId as string,
          campos: camposPresentes(data, MOCK_FIELDS),
        };
        if (!todoRespaldable(data, MOCK_FIELDS)) {
          simuladasSinRespaldo.push(clave(c, muestraSimulada(s)));
          continue;
        }
        snaps.set(clave(c, d.id), d);
        simuladas.push(s);
      } else if (esTicket(c)) {
        reales.push({ coleccion: c, snap: d });
      }
    }
  }

  const veces = new Map<string, number>();
  for (const r of reales) {
    const id = r.snap.get('invoiceId') as string;
    veces.set(id, (veces.get(id) ?? 0) + 1);
  }
  const ids = [...veces.keys()].filter((id) => SAFE_INVOICE_ID.test(id));
  const indices = new Map((await leerVarios(ids.map(indiceRef))).map((s) => [s.id, s]));

  const registros = new Map<string, DocumentData>();
  const legados: Legado[] = [];
  const ahora = new Date().toISOString();
  for (const { coleccion, snap } of reales) {
    const data = snap.data();
    const invoiceId = data.invoiceId as string;
    const quitados = camposPresentes(data, LEGACY_TICKET_FIELDS);
    const fecha = fechaDeFactura(data, coleccion, snap);
    const base: Legado = { coleccion, id: snap.id, invoiceId, folio: folioDelTicket(data, snap.id), accion: null, conflicto: null, quitados, invoicedAtInferida: false };
    const indice = indices.get(invoiceId);
    const conCamposViejos = Object.keys(quitados).length > 0;
    let legado: Legado;
    if (!SAFE_INVOICE_ID.test(invoiceId)) legado = { ...base, conflicto: 'idInvalido' };
    else if ((veces.get(invoiceId) ?? 0) > 1) legado = { ...base, conflicto: 'idRepetido' };
    else if (!todoRespaldable(data, LEGACY_TICKET_FIELDS)) legado = { ...base, conflicto: 'sinRespaldoPosible' };
    else if (!indice?.exists) legado = { ...base, accion: 'crear', invoicedAtInferida: fecha.inferida };
    else if (indice.get('ticketCollection') !== coleccion || indice.get('ticketId') !== snap.id) legado = { ...base, conflicto: 'indiceDeOtroTicket' };
    else if (!conCamposViejos) legado = base;
    else if (esObjeto(data.billingData) && !esObjeto(indice.get('billingData'))) legado = { ...base, conflicto: 'indiceSinDatosFiscales' };
    else legado = { ...base, accion: 'limpiar' };
    legados.push(legado);
    snaps.set(clave(coleccion, snap.id), snap);
    if (legado.accion === 'crear') {
      const total = totalDelTicket(data, coleccion);
      // La forma de persistInvoice (src/lib/server/invoicing.ts) con lo que el código viejo no guardaba en null.
      registros.set(clave(coleccion, snap.id), {
        invoiceId,
        uuid: null,
        status: textoDe(data.invoiceStatus) || 'valid',
        cancellationStatus: 'none',
        livemode: null,
        total,
        ticketCollection: coleccion,
        ticketId: snap.id,
        folio: legado.folio,
        ticketTotal: total,
        customerName: typeof data.customerName === 'string' ? data.customerName : null,
        billingData: datosFiscales(data.billingData),
        paymentForm: null,
        paymentMethod: 'PUE',
        idempotencyKey: null,
        invoicedAt: fecha.iso,
        ...(fecha.inferida ? { invoicedAtInferred: true } : {}),
        source: 'legado',
        createdAt: ahora,
        createdByUid: AUTOR.uid,
        createdByName: AUTOR.name,
      });
    }
  }
  return { simuladas, simuladasSinRespaldo, legados, snaps, registros, simuladasLocales };
}

// ── settings/billing ────────────────────────────────────────────────────────────────────────────────────────────────

interface EstadoSettings {
  existe: boolean;
  tieneLlaveLive: boolean;
  modoDeLaLlave: ReturnType<typeof modoDeLlave>;
  tieneLlaveTest: boolean;
  tieneUsuario: boolean;
  tienePassword: boolean;
  /** Campos obsoletos presentes (aunque estén vacíos): los que se borran. */
  obsoletos: string[];
  /** Nombres de los demás campos, para que nada se quede sin ver. */
  otrosCampos: string[];
}

async function leerSettings(): Promise<{ snap: DocumentSnapshot<DocumentData>; estado: EstadoSettings }> {
  const snap = await db.doc(BILLING_SETTINGS_DOC).get();
  const data = snap.data() ?? {};
  const conocidos = new Set<string>([BILLING_KEY_FIELD, ...OBSOLETE_BILLING_FIELDS, 'updatedAt', 'updatedByUid', 'updatedByName']);
  return {
    snap,
    estado: {
      existe: snap.exists,
      tieneLlaveLive: textoDe(data[BILLING_KEY_FIELD]) !== '',
      modoDeLaLlave: modoDeLlave(data[BILLING_KEY_FIELD]),
      tieneLlaveTest: textoDe(data.testSecretKey) !== '',
      tieneUsuario: textoDe(data.facturapiUser) !== '',
      tienePassword: textoDe(data.facturapiPass) !== '',
      obsoletos: OBSOLETE_BILLING_FIELDS.filter((f) => Object.hasOwn(data, f)),
      otrosCampos: Object.keys(data).filter((k) => !conocidos.has(k)).sort(),
    },
  };
}

const si = (b: boolean) => (b ? 'sí' : 'no');
function imprimirSettings(titulo: string, e: EstadoSettings) {
  if (!e.existe) {
    console.log(`  3. ${BILLING_SETTINGS_DOC} ${titulo}: no existe`);
    return;
  }
  console.log(`  3. ${BILLING_SETTINGS_DOC} ${titulo}: tieneLlaveLive ${si(e.tieneLlaveLive)}${e.modoDeLaLlave ? ` (${e.modoDeLaLlave})` : ''} · tieneLlaveTest ${si(e.tieneLlaveTest)} · tieneUsuario ${si(e.tieneUsuario)} · tienePassword ${si(e.tienePassword)} · campos obsoletos presentes: ${lista(e.obsoletos)} · otros campos: ${lista(e.otrosCampos)}`);
}

// ── Plan ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const muestraSimulada = (s: Simulada) => (esTicket(s.coleccion) ? s.id : `orden ${s.serviceId ?? '(copia sin serviceId)'}`);

function resumenLectura(l: Lectura) {
  const simuladasPor: Conteo = {};
  const camposSimuladas: Conteo = {};
  const muestrasSimuladas: Record<string, string[]> = {};
  for (const s of l.simuladas) {
    sumar(simuladasPor, s.coleccion);
    for (const k of Object.keys(s.campos)) sumar(camposSimuladas, k);
    const m = (muestrasSimuladas[s.coleccion] ??= []);
    if (m.length < MUESTRA) m.push(muestraSimulada(s));
  }
  const crear = l.legados.filter((x) => x.accion === 'crear');
  const limpiar = l.legados.filter((x) => x.accion === 'limpiar');
  const listos = l.legados.filter((x) => !x.accion && !x.conflicto);
  const conflictos: Conteo = {};
  const muestrasConflicto: Record<string, string[]> = {};
  for (const x of l.legados) {
    if (!x.conflicto) continue;
    sumar(conflictos, x.conflicto);
    const m = (muestrasConflicto[x.conflicto] ??= []);
    if (m.length < MUESTRA) m.push(clave(x.coleccion, x.id));
  }
  const ids = (xs: Legado[]) => xs.slice(0, MUESTRA).map((x) => clave(x.coleccion, x.id));
  return {
    simuladas: l.simuladas.length,
    simuladasSinRespaldo: l.simuladasSinRespaldo.length,
    muestraSimuladasSinRespaldo: l.simuladasSinRespaldo.slice(0, MUESTRA),
    simuladasPor,
    camposSimuladas,
    muestrasSimuladas,
    legadosLeidos: l.legados.length,
    crear: crear.length,
    crearConCamposEnTicket: crear.filter((x) => Object.keys(x.quitados).length > 0).length,
    crearConFechaInferida: crear.filter((x) => x.invoicedAtInferida).length,
    crearSinDatosFiscales: crear.filter((x) => !esObjeto(l.registros.get(clave(x.coleccion, x.id))?.billingData)).length,
    limpiar: limpiar.length,
    listos: listos.length,
    conflictos,
    muestras: { crear: ids(crear), limpiar: ids(limpiar), listos: ids(listos), conflictos: muestrasConflicto },
  };
}

function imprimirPlan(r: ReturnType<typeof resumenLectura>) {
  const verbo = APLICAR ? 'se quitan' : 'se quitarían';
  console.log(`1. Simuladas leídas: ${r.simuladas} (${porColeccion(r.simuladasPor)}) · ${verbo} sus campos de factura`);
  console.log(`   campos presentes: ${Object.entries(r.camposSimuladas).map(([k, n]) => `${k} ${n}`).join(', ') || '(ninguno)'}`);
  for (const c of CON_FACTURA) console.log(`   muestra ${c}${c === 'publicServices' ? ' (id de la orden)' : ''}: ${lista(r.muestrasSimuladas[c] ?? [])}`);
  if (r.simuladasSinRespaldo) console.log(`   simuladas con un campo que el respaldo no guarda (no se tocan): ${r.simuladasSinRespaldo} · muestra: ${lista(r.muestraSimuladasSinRespaldo)}`);
  console.log(`2. CFDI reales leídos: ${r.legadosLeidos}`);
  console.log(`   sin índice, ${APLICAR ? 'se crea' : 'se crearía'}: ${r.crear} (quitando del ticket billingData/invoiceUrl: ${r.crearConCamposEnTicket} · sin datos fiscales en el ticket: ${r.crearSinDatosFiscales} · sin invoicedAt, con la fecha del ticket: ${r.crearConFechaInferida})`);
  console.log(`   con su índice, solo ${APLICAR ? 'se limpia' : 'se limpiaría'} el ticket: ${r.limpiar} · ya saneados: ${r.listos}`);
  const conflictos = Object.entries(r.conflictos);
  console.log(`   conflictos (no se tocan): ${conflictos.length ? conflictos.map(([k, n]) => `${CONFLICTOS[k as Conflicto]} ${n}`).join(' · ') : 'ninguno'}`);
  console.log(`   muestra crear: ${lista(r.muestras.crear)}`);
  console.log(`   muestra limpiar: ${lista(r.muestras.limpiar)}`);
  for (const [k, ids] of Object.entries(r.muestras.conflictos)) console.log(`   muestra conflicto «${CONFLICTOS[k as Conflicto]}»: ${lista(ids)}`);
}

// ── Respaldo ────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Seguimiento {
  intentado: boolean;
  escrito: boolean;
  hora: Hora | null;
}

interface Respaldo {
  script: string;
  formato: number;
  destino: string;
  creado: string;
  aplicado: boolean;
  terminado: boolean;
  limit: number | null;
  simuladas: Array<Simulada & Seguimiento>;
  legados: Array<Legado & Seguimiento & { indiceCreado: boolean }>;
  settings: { antes: EstadoSettings; borrados: string[]; escrito: boolean } | null;
}

// ── Escritura ───────────────────────────────────────────────────────────────────────────────────────────────────────

const firma = { updatedByUid: AUTOR.uid, updatedByName: AUTOR.name };

function auditar(lote: WriteBatch, entityType: string, entityId: string, description: string, actionType = 'Editar') {
  lote.create(db.collection('auditLogs').doc(), {
    actionType,
    description,
    entityType,
    entityId,
    userId: AUTOR.uid,
    userName: AUTOR.name,
    userEmail: '',
    createdAt: new Date().toISOString(),
  });
}

interface Resultado { escritos: number; cambiaron: number; fallaron: number }
const resultadoVacio = (): Resultado => ({ escritos: 0, cambiaron: 0, fallaron: 0 });

async function confirmar(lote: WriteBatch, seg: Seguimiento, res: Resultado, reescribir: () => void, quien: string): Promise<void> {
  seg.intentado = true;
  reescribir();
  try {
    const resultados = await lote.commit();
    seg.escrito = true;
    seg.hora = resultados[0] ? aHora(resultados[0].writeTime) : null;
    res.escritos++;
  } catch (e) {
    // Precondición: el doc cambió desde la lectura (o el índice ya existe); la próxima corrida lo vuelve a clasificar.
    if (esPrecondicion(e) || yaExiste(e)) res.cambiaron++;
    else res.fallaron++;
    console.warn(`  ${quien}: no se escribió (${primeraLinea(e)})`);
  }
  reescribir();
}

async function sanear() {
  const antes = await medir();
  imprimirMedida('ANTES', antes);
  const lectura = await leer();
  const settings = await leerSettings();
  imprimirSettings('ANTES', settings.estado);
  for (const c of CON_FACTURA) {
    if ((lectura.simuladasLocales[c] ?? 0) !== (antes.simuladas[c] ?? 0)) {
      console.warn(`  AVISO: ${c}: el servidor cuenta ${antes.simuladas[c] ?? 0} simuladas y se leyeron ${lectura.simuladasLocales[c] ?? 0} (alguien escribe en este momento); repite la corrida.`);
    }
  }
  const plan = resumenLectura(lectura);
  imprimirPlan(plan);

  const simuladas = LIMIT ? lectura.simuladas.slice(0, LIMIT) : lectura.simuladas;
  const accionables = lectura.legados.filter((x) => x.accion);
  const legados = LIMIT ? accionables.slice(0, LIMIT) : accionables;
  const tocaSettings = !LIMIT && settings.estado.obsoletos.length > 0;
  console.log(`3. ${BILLING_SETTINGS_DOC}: ${tocaSettings ? `${APLICAR ? 'se borran' : 'se borrarían'} ${settings.estado.obsoletos.join(', ')}` : LIMIT && settings.estado.obsoletos.length ? 'con --limit no se toca' : 'nada que borrar'}`);
  if (settings.estado.tienePassword) console.log('   AVISO: facturapiPass está guardada en Firestore: rota la contraseña de la cuenta de Facturapi aunque se borre aquí.');
  if (settings.estado.tieneLlaveTest) console.log('   Nota: testSecretKey está guardada; si la llave de pruebas sigue viva en Facturapi, conviene regenerarla.');
  if (settings.estado.modoDeLaLlave && settings.estado.modoDeLaLlave !== 'live') console.log(`   AVISO: ${BILLING_KEY_FIELD} no es una llave live (${settings.estado.modoDeLaLlave}): en producción el portal no timbrará hasta guardar la sk_live_ en /facturacion.`);
  if (LIMIT) console.log(`--limit ${LIMIT}: simuladas ${simuladas.length} de ${lectura.simuladas.length} · CFDI reales ${legados.length} de ${accionables.length}`);

  const hayQueEscribir = simuladas.length + legados.length > 0 || tocaSettings;
  const respaldo: Respaldo = {
    script: NOMBRE,
    formato: 1,
    destino,
    creado: new Date().toISOString(),
    aplicado: APLICAR,
    terminado: false,
    limit: LIMIT || null,
    simuladas: simuladas.map((s) => ({ ...s, intentado: false, escrito: false, hora: null })),
    legados: legados.map((x) => ({ ...x, indiceCreado: false, intentado: false, escrito: false, hora: null })),
    // Sin valores: solo qué había y qué se borra.
    settings: tocaSettings ? { antes: settings.estado, borrados: settings.estado.obsoletos, escrito: false } : null,
  };
  // Lleva RFC, nombres y correos fiscales: solo con --aplicar y ANTES de la primera escritura; se reescribe tras cada
  // escritura para que una corrida que muera a la mitad deje dónde retomar y con qué revertir.
  const rutaRespaldo = APLICAR && hayQueEscribir ? guardar(`${NOMBRE}-respaldo`, respaldo) : null;
  const reescribir = () => {
    if (rutaRespaldo) writeFileSync(rutaRespaldo, JSON.stringify(respaldo, null, 2), { mode: 0o600 });
  };

  const resSimuladas = resultadoVacio();
  const resLegados = resultadoVacio();
  const resSettings = resultadoVacio();
  let indicesCreados = 0;
  let ticketsLimpiados = 0;
  if (rutaRespaldo) {
    for (const [i, s] of respaldo.simuladas.entries()) {
      const snap = lectura.snaps.get(clave(s.coleccion, s.id))!;
      const borrar: Record<string, unknown> = Object.fromEntries(Object.keys(s.campos).map((k) => [k, FieldValue.delete()]));
      const lote = db.batch();
      lote.update(snap.ref, esTicket(s.coleccion) ? { ...borrar, ...firma } : borrar, { lastUpdateTime: snap.updateTime });
      auditar(
        lote,
        entidadAudit(s.coleccion),
        esTicket(s.coleccion) ? s.id : s.serviceId ?? 'sin-orden',
        esTicket(s.coleccion)
          ? `Quitó del ticket la factura simulada ${s.invoiceId} (nunca se timbró ante el SAT) para que pueda facturarse: ${Object.keys(s.campos).join(', ')} (scripts/sanear-facturacion.ts).`
          : `Quitó de la copia pública de la orden la factura simulada ${s.invoiceId}: ${Object.keys(s.campos).join(', ')} (scripts/sanear-facturacion.ts).`,
      );
      await confirmar(lote, s, resSimuladas, reescribir, `simulada ${muestraSimulada(s)}`);
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }

    for (const [i, x] of respaldo.legados.entries()) {
      const snap = lectura.snaps.get(clave(x.coleccion, x.id))!;
      const campos = Object.keys(x.quitados);
      const lote = db.batch();
      if (x.accion === 'crear') lote.create(indiceRef(x.invoiceId), lectura.registros.get(clave(x.coleccion, x.id))!);
      if (campos.length) {
        lote.update(snap.ref, { ...Object.fromEntries(campos.map((k) => [k, FieldValue.delete()])), ...firma }, { lastUpdateTime: snap.updateTime });
      }
      const partes = [
        x.accion === 'crear' ? `registró en el historial de facturas (${CFDI_INVOICES_COLLECTION}) el CFDI ${x.invoiceId}, timbrado con el sistema anterior` : null,
        campos.length ? `quitó del ticket ${campos.join(' e ')} (los datos fiscales quedan solo en el historial)` : null,
      ].filter(Boolean);
      auditar(lote, entidadAudit(x.coleccion), x.id, `Ticket ${x.folio}: ${partes.join('; ')} (scripts/sanear-facturacion.ts).`);
      x.indiceCreado = x.accion === 'crear';
      await confirmar(lote, x, resLegados, reescribir, clave(x.coleccion, x.id));
      if (!x.escrito) x.indiceCreado = false;
      else {
        if (x.accion === 'crear') indicesCreados++;
        if (campos.length) ticketsLimpiados++;
      }
      reescribir();
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }

    if (respaldo.settings && settings.snap.exists) {
      const borrados = respaldo.settings.borrados;
      const lote = db.batch();
      lote.update(
        settings.snap.ref,
        { ...Object.fromEntries(borrados.map((k) => [k, FieldValue.delete()])), updatedAt: new Date().toISOString(), ...firma },
        { lastUpdateTime: settings.snap.updateTime! },
      );
      auditar(lote, 'Configuración', BILLING_SETTINGS_DOC, `Borró de la configuración de facturación los campos que ya no se usan: ${borrados.join(', ')} (scripts/sanear-facturacion.ts). Sin respaldo de sus valores.`);
      const seg: Seguimiento = { intentado: false, escrito: false, hora: null };
      await confirmar(lote, seg, resSettings, reescribir, BILLING_SETTINGS_DOC);
      respaldo.settings.escrito = seg.escrito;
    }
    respaldo.terminado = true;
    reescribir();
  }

  // Después, contra la fuente: counts del servidor y nueva clasificación con todo releído.
  const despues = await medir();
  imprimirMedida('DESPUÉS', despues);
  const releida = resumenLectura(await leer());
  const settingsDespues = (await leerSettings()).estado;
  imprimirSettings('DESPUÉS', settingsDespues);
  const conflictosDespues = Object.values(releida.conflictos).reduce((a, b) => a + b, 0);
  console.log(`  relectura: simuladas ${releida.simuladas + releida.simuladasSinRespaldo} · CFDI sin índice ${releida.crear} · tickets por limpiar ${releida.limpiar} · ya saneados ${releida.listos} · conflictos ${conflictosDespues}`);
  const fallaron = resSimuladas.fallaron + resLegados.fallaron + resSettings.fallaron;
  const cambiaron = resSimuladas.cambiaron + resLegados.cambiaron + resSettings.cambiaron;
  console.log(`Escritos: simuladas ${resSimuladas.escritos} · índices creados ${indicesCreados} · tickets limpiados ${ticketsLimpiados} · ${BILLING_SETTINGS_DOC} ${resSettings.escritos} · cambiaron desde la lectura y no se tocaron ${cambiaron} · fallaron por otro error ${fallaron}`);
  if (APLICAR) {
    const esperado = antes.indice + indicesCreados;
    console.log(`Índice: ${antes.indice} + ${indicesCreados} creados = ${esperado}; el servidor cuenta ${despues.indice} (${esperado === despues.indice ? 'cuadra' : 'no cuadra: se timbró o se borró algo durante la corrida'}).`);
  }
  if (fallaron > 0) process.exitCode = 1;

  const ruta = guardar(NOMBRE, {
    aplicado: APLICAR,
    destino,
    limit: LIMIT || null,
    antes: { servidor: antes, plan, settings: settings.estado },
    despues: { servidor: despues, relectura: releida, settings: settingsDespues },
    escritos: { simuladas: resSimuladas, legados: resLegados, settings: resSettings, indicesCreados, ticketsLimpiados },
    respaldo: rutaRespaldo,
  });
  if (rutaRespaldo) console.log(`Respaldo (RFC, nombres y correos fiscales; 0600; sin valores de settings/billing): ${rutaRespaldo}`);
  console.log(`Informe (conteos, ids y nombres de campo): ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
  else if (resSimuladas.escritos + resLegados.escritos > 0) console.log(`Reversa de las partes 1 y 2: node scripts/sanear-facturacion.ts --revertir ${rutaRespaldo} --aplicar`);
  else if (!hayQueEscribir) console.log('Nada que escribir.');
}

// ── Revertir ────────────────────────────────────────────────────────────────────────────────────────────────────────

async function revertir(rutaRespaldo: string) {
  const r = JSON.parse(readFileSync(rutaRespaldo, 'utf8')) as Partial<Respaldo>;
  if (r.script !== NOMBRE || !Array.isArray(r.simuladas) || !Array.isArray(r.legados)) abortar(`ese archivo no es un respaldo de ${NOMBRE}`);
  if (r.destino !== destino) abortar(`el respaldo es de "${String(r.destino)}" y este destino es "${destino}"`);
  if (!r.aplicado) abortar('ese respaldo es de una corrida sin --aplicar: no hay nada que revertir');
  if (!r.terminado) console.warn('AVISO: la corrida no terminó: se revisa todo lo que intentó y solo se devuelve lo que sigue como lo dejó.');

  const c = { devueltas: 0, refacturadas: 0, yaEstaban: 0, noExisten: 0, indicesBorrados: 0, indicesConservados: 0, fallaron: 0 };

  for (const [i, s] of r.simuladas.entries()) {
    if (!s.intentado) continue;
    const snap = await db.collection(s.coleccion).doc(s.id).get();
    if (!snap.exists) { c.noExisten++; continue; }
    // Se facturó después (CFDI real): la simulada no vuelve.
    if (snap.get('invoiceId') !== undefined) { c.refacturadas++; continue; }
    const faltan = Object.entries(s.campos).filter(([k]) => snap.get(k) === undefined);
    if (faltan.length === 0) { c.yaEstaban++; continue; }
    if (APLICAR) {
      const devolver = Object.fromEntries(faltan.map(([k, v]) => [k, deJson(v)]));
      const lote = db.batch();
      lote.update(snap.ref, esTicket(s.coleccion) ? { ...devolver, ...firma } : devolver, { lastUpdateTime: snap.updateTime! });
      auditar(lote, entidadAudit(s.coleccion), esTicket(s.coleccion) ? s.id : s.serviceId ?? 'sin-orden', `Devolvió la factura simulada ${s.invoiceId}: ${faltan.map(([k]) => k).join(', ')} (scripts/sanear-facturacion.ts --revertir).`);
      try {
        await lote.commit();
      } catch (e) {
        c.fallaron++;
        console.warn(`  simulada ${muestraSimulada(s)}: no se revirtió (${primeraLinea(e)})`);
        continue;
      }
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }
    c.devueltas++;
  }

  for (const [i, x] of r.legados.entries()) {
    if (!x.intentado) continue;
    const [ticket, indice] = await db.getAll(db.collection(x.coleccion).doc(x.id), indiceRef(x.invoiceId));
    const lote = db.batch();
    const hechos: string[] = [];
    if (!ticket.exists) c.noExisten++;
    else if (ticket.get('invoiceId') !== x.invoiceId) c.refacturadas++;
    else {
      const faltan = Object.entries(x.quitados).filter(([k]) => ticket.get(k) === undefined);
      if (faltan.length) {
        lote.update(ticket.ref, { ...Object.fromEntries(faltan.map(([k, v]) => [k, deJson(v)])), ...firma }, { lastUpdateTime: ticket.updateTime! });
        hechos.push(`devolvió al ticket ${faltan.map(([k]) => k).join(' e ')}`);
      }
    }
    if (x.accion === 'crear' && indice.exists) {
      // Solo el índice que sigue exactamente como lo creó esta corrida (sin cancelaciones ni consultas posteriores).
      if (x.indiceCreado && mismaHora(indice.updateTime, x.hora) && indice.get('source') === 'legado' && indice.get('createdByUid') === AUTOR.uid) {
        lote.delete(indice.ref, { lastUpdateTime: indice.updateTime! });
        hechos.push(`borró el índice ${x.invoiceId} que había creado`);
        c.indicesBorrados++;
      } else {
        c.indicesConservados++;
        console.warn(`  ${clave(x.coleccion, x.id)}: el índice ${x.invoiceId} cambió después de crearse (o no consta su hora): se conserva.`);
      }
    }
    if (hechos.length === 0) {
      if (ticket.exists && ticket.get('invoiceId') === x.invoiceId) c.yaEstaban++;
      continue;
    }
    if (APLICAR) {
      auditar(lote, entidadAudit(x.coleccion), x.id, `Ticket ${x.folio}: ${hechos.join('; ')} (scripts/sanear-facturacion.ts --revertir).`);
      try {
        await lote.commit();
      } catch (e) {
        c.fallaron++;
        console.warn(`  ${clave(x.coleccion, x.id)}: no se revirtió (${primeraLinea(e)})`);
        continue;
      }
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }
    c.devueltas++;
  }

  if (r.settings) console.log(`${BILLING_SETTINGS_DOC}: sin reversa (los valores secretos no se respaldaron; el código nuevo no los lee). Campos que se borraron: ${lista(r.settings.borrados)}.`);
  console.log(`${APLICAR ? 'Revertidos' : 'Se revertirían'}: ${c.devueltas} (índices borrados ${c.indicesBorrados}) · facturados después, no se tocan: ${c.refacturadas} · ya estaban: ${c.yaEstaban} · ya no existen: ${c.noExisten} · índices modificados que se conservan: ${c.indicesConservados} · fallaron: ${c.fallaron}`);
  if (c.fallaron > 0) process.exitCode = 1;
  const ruta = guardar(`${NOMBRE}-revertir`, { aplicado: APLICAR, destino, respaldo: rutaRespaldo, ...c });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir sanear-facturacion' : 'sanear facturación'} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else await sanear();
