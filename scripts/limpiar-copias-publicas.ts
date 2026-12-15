// Copias públicas de las órdenes (`publicServices`, plan durango-carroceria). Dos modos que NO se combinan en una corrida
// (cada uno deja su propio respaldo y su propia reversa):
//
// 1. Sin bandera de modo — limpiar (Corte 12: PIVOT-17, SRV-15, SRV-39). El portal /s/[id] ya solo manda al navegador
//    la lista blanca de src/lib/public-service.ts y cada guardado nuevo reescribe la copia con esa lista; pero las copias
//    que no se vuelvan a guardar conservan lo que escribía el código viejo: teléfono del cliente, pagos, `workshopInfo`,
//    la cotización original y, en carrocería, los campos de mecánica. Quita de cada copia los campos que
//    `stalePublicFields` (la misma función de la app) marca como sobrantes. No agrega nada ni toca `serviceRecords`.
//
// 2. --borrar-sin-acceso — borrar (D34, Corte 21). Borra las copias que ya no abren el portal, clasificadas con la misma
//    resolución que el portal (scripts/lib/public-copy-access.ts, espejo de orderOfPublicCopy + isCurrentPublicLink):
//    sin orden, duplicadas (su orden tiene otro enlace vigente), viejas en el id de una orden con otro publicId,
//    huérfanas (su serviceId ya no existe) y, si llegara a haber, enlaces compartidos o inválidos. Las vigentes no se
//    tocan. Conviene correrlo ANTES de limpiar: así la limpieza no reescribe copias que se van a borrar.
//
// Ambos los corre el dueño DESPUÉS del ship: con el código viejo en producción el portal abre cualquier copia (borrarla
// rompería enlaces que hoy funcionan) y vuelve a escribir el teléfono en cada visita.
//   node scripts/limpiar-copias-publicas.ts [--aplicar] [--limit N]                      → limpiar
//   node scripts/limpiar-copias-publicas.ts --borrar-sin-acceso [--aplicar] [--limit N]  → borrar
//   node scripts/limpiar-copias-publicas.ts --revertir <respaldo.json> [--aplicar]       → deshace cualquiera de los dos
//                                                                                          (el respaldo dice cuál)
// DRY-RUN por defecto: solo escribe con --aplicar (--limit: ensayo con las primeras N copias). Con
// FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador.
// Con --aplicar, ANTES de la primera escritura deja un respaldo en ~/ranoro-informes/ (o RANORO_INFORMES_DIR), fuera
// del repo y con permisos 0600: al limpiar, el valor de cada campo quitado; al borrar, la copia completa. Lleva
// teléfonos, pagos y firmas: no se comparte. El DRY-RUN no lo escribe. En consola y en el informe solo salen conteos,
// nombres de campo, estados y meses: el publicId es la llave del enlace del cliente y no se imprime.
// Cada escritura va con la precondición de que la copia no cambió desde que se leyó, en el mismo lote que su entrada de
// auditLogs (entityType 'Servicio', autor claudio / Cambios de Claudio). Idempotente: una segunda corrida no encuentra
// nada que quitar ni que borrar. La reversa de un borrado recrea solo las copias que no existen. `publicServices` no tiene
// triggers en functions/.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import {
  FieldPath,
  FieldValue,
  Timestamp,
  getFirestore,
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import type * as PublicService from '../src/lib/public-service';
import {
  NO_ACCESS_LABELS,
  NO_ACCESS_REASONS,
  buildOrderIndex,
  classifyPublicCopy,
  type NoAccessReason,
  type OrderIndex,
} from './lib/public-copy-access.ts';

// node no resuelve el alias '@/': el módulo compartido se carga por URL (sus imports llevan extensión .ts).
const { stalePublicFields } = (await import(new URL('../src/lib/public-service.ts', import.meta.url).href)) as typeof PublicService;

const NOMBRE = 'limpiar-copias-publicas';
const MODO_BORRAR = 'borrar-sin-acceso';
const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGINA = 500;
const PAUSA_CADA = 50;
const PAUSA_MS = 250;
const ESTADOS = new Set(['Cotizacion', 'Agendado', 'Autorizado', 'En Taller', 'Entregado', 'Cancelado', 'Proveedor Externo']);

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

const { banderas, valores } = leerArgs(['--aplicar', '--borrar-sin-acceso'], ['--revertir', '--limit']);
const APLICAR = banderas.has('--aplicar');
const BORRAR = banderas.has('--borrar-sin-acceso');
const REVERTIR = valores.get('--revertir') ?? null;
const LIMIT_TXT = valores.get('--limit') ?? null;
const LIMIT = LIMIT_TXT === null ? 0 : Number(LIMIT_TXT);
if (LIMIT_TXT !== null && (!Number.isInteger(LIMIT) || LIMIT <= 0)) abortar('--limit debe ser un entero mayor que 0');
if (REVERTIR && LIMIT) abortar('--revertir no se combina con --limit');
if (REVERTIR && BORRAR) abortar('--revertir no se combina con --borrar-sin-acceso: el respaldo dice qué deshace');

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

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const codigo = (e: unknown) => (e as { code?: unknown } | null)?.code;
const esPrecondicion = (e: unknown) => codigo(e) === 9 || codigo(e) === 5; // FAILED_PRECONDITION / NOT_FOUND
const yaExiste = (e: unknown) => codigo(e) === 6; // ALREADY_EXISTS
const primeraLinea = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0].replace(/\(.*\)/, '').trim() : String(e));
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const textoDe = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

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

/** ¿aJson la guarda sin pérdida? Una referencia, un GeoPoint, bytes o un número no finito no volverían igual. */
function respaldable(v: unknown): boolean {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (v instanceof Timestamp) return true;
  if (Array.isArray(v)) return v.every(respaldable);
  if (typeof v !== 'object') return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return (proto === Object.prototype || proto === null) && Object.values(v).every(respaldable);
}

async function leerCopias(): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const col = db.collection('publicServices');
  const out: QueryDocumentSnapshot<DocumentData>[] = [];
  let ultimo: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    let q = col.orderBy(FieldPath.documentId()).limit(PAGINA);
    if (ultimo) q = q.startAfter(ultimo);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.size < PAGINA) return out;
    ultimo = snap.docs[snap.docs.length - 1];
  }
}

interface Ordenes {
  /** Línea de cada orden por id (la decide la orden, no su copia); sin ella, mecánica como en la app (serviceLineOf). */
  linea: Map<string, unknown>;
  /** Orden de cada enlace (`publicId`); null si varias órdenes lo comparten. */
  porPublicId: Map<string, string | null>;
  /** Lo que el portal consulta para decidir si una copia abre (classifyPublicCopy). */
  indice: OrderIndex;
}

async function leerOrdenes(): Promise<Ordenes> {
  const col = db.collection('serviceRecords');
  const linea = new Map<string, unknown>();
  const porPublicId = new Map<string, string | null>();
  const lista: { id: string; publicId: unknown }[] = [];
  let ultimo: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    let q = col.orderBy(FieldPath.documentId()).select('publicId', 'serviceLine').limit(PAGINA);
    if (ultimo) q = q.startAfter(ultimo);
    const snap = await q.get();
    for (const o of snap.docs) {
      linea.set(o.id, o.get('serviceLine'));
      const p = o.get('publicId');
      lista.push({ id: o.id, publicId: p });
      if (typeof p === 'string' && p.trim()) porPublicId.set(p.trim(), porPublicId.has(p.trim()) ? null : o.id);
    }
    if (snap.size < PAGINA) return { linea, porPublicId, indice: buildOrderIndex(lista) };
    ultimo = snap.docs[snap.docs.length - 1];
  }
}

/** La orden de una copia, como la resuelve el portal: su `serviceId`; si no lo trae (copias viejas), la orden cuyo
 * `publicId` es el id de la copia; si no, el propio id. */
const serviceIdDe = (d: QueryDocumentSnapshot<DocumentData>, ordenes: Ordenes): string => {
  const raw = d.get('serviceId');
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return ordenes.porPublicId.get(d.id) ?? d.id;
};

function imprimirConteo(titulo: string, c: Conteo) {
  const filas = Object.entries(c).sort((a, b) => b[1] - a[1]);
  console.log(`  ${titulo}:${filas.length ? '' : ' (ninguno)'}`);
  for (const [k, n] of filas) console.log(`    ${k}: ${n}`);
}

// ── Limpiar: quitar los campos fuera de la lista blanca ───────────────────────

interface Limpieza { publicId: string; serviceId: string; quitados: Record<string, Guardado> }

function clasificar(docs: QueryDocumentSnapshot<DocumentData>[], ordenes: Ordenes) {
  const limpiezas: Limpieza[] = [];
  const porCampo: Conteo = {};
  const porLinea: Conteo = {};
  for (const d of docs) {
    const data = d.data();
    const serviceId = serviceIdDe(d, ordenes);
    const linea = ordenes.linea.has(serviceId) ? ordenes.linea.get(serviceId) : data.serviceLine;
    sumar(porLinea, linea === 'bodywork' ? 'carrocería' : 'mecánica o sin línea');
    const sobrantes = stalePublicFields(data, { serviceLine: linea });
    if (sobrantes.length === 0) continue;
    for (const campo of sobrantes) sumar(porCampo, campo);
    limpiezas.push({ publicId: d.id, serviceId, quitados: Object.fromEntries(sobrantes.map((k) => [k, aJson(data[k])])) });
  }
  return { limpiezas, porCampo, porLinea };
}

async function limpiar() {
  const col = db.collection('publicServices');
  const total = (await col.count().get()).data().count;
  const docs = await leerCopias();
  const porId = new Map(docs.map((d) => [d.id, d]));
  const ordenes = await leerOrdenes();
  const antes = clasificar(docs, ordenes);
  const sinOrden = docs.filter((d) => !ordenes.linea.has(serviceIdDe(d, ordenes))).length;
  console.log(`publicServices (count del servidor): ${total} · leídas: ${docs.length} · sin su orden en serviceRecords (no se tocan aparte): ${sinOrden}`);
  imprimirConteo('copias por línea de la orden', antes.porLinea);
  console.log(`ANTES: copias con campos fuera de la lista blanca: ${antes.limpiezas.length}`);
  imprimirConteo('copias que llevan cada campo a quitar', antes.porCampo);

  const lote = LIMIT ? antes.limpiezas.slice(0, LIMIT) : antes.limpiezas;
  // El respaldo lleva teléfonos y pagos: solo se escribe con --aplicar, y ANTES de la primera escritura.
  const respaldo = { script: NOMBRE, formato: 1, aplicado: false, destino, creado: new Date().toISOString(), limpiezas: lote };
  const rutaRespaldo = APLICAR && lote.length > 0 ? guardar(`${NOMBRE}-respaldo`, respaldo) : null;

  const escritos: string[] = [];
  const cambiaron: string[] = [];
  const fallaron: string[] = [];
  if (rutaRespaldo) {
    for (const [i, x] of lote.entries()) {
      const snap = porId.get(x.publicId)!;
      const campos = Object.keys(x.quitados);
      const batch = db.batch();
      batch.update(snap.ref, Object.fromEntries(campos.map((k) => [k, FieldValue.delete()])), { lastUpdateTime: snap.updateTime });
      batch.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Quitó de la copia pública de la orden los campos fuera de la lista blanca: ${campos.join(', ')} (scripts/limpiar-copias-publicas.ts).`,
        entityType: 'Servicio',
        entityId: x.serviceId,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await batch.commit();
        escritos.push(x.publicId);
      } catch (e) {
        // Precondición: la copia cambió desde la lectura (se guardó la orden o firmó el cliente); la próxima corrida la ve.
        if (esPrecondicion(e)) cambiaron.push(x.publicId);
        else fallaron.push(x.publicId);
        console.warn(`  una copia no se escribió (${primeraLinea(e)})`);
      }
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }
    writeFileSync(rutaRespaldo, JSON.stringify({ ...respaldo, aplicado: true, escritos, cambiaron, fallaron }, null, 2), { mode: 0o600 });
  }

  const docsDespues = await leerCopias();
  const despues = clasificar(docsDespues, ordenes);
  console.log(`DESPUÉS (relectura): copias con campos fuera de la lista blanca: ${despues.limpiezas.length}`);
  imprimirConteo('copias que aún llevan cada campo', despues.porCampo);
  console.log(`Escritas: ${escritos.length} · cambiaron desde la lectura y no se tocaron: ${cambiaron.length} · fallaron por otro error: ${fallaron.length}`);
  if (fallaron.length > 0) process.exitCode = 1;
  const ruta = guardar(NOMBRE, {
    aplicado: APLICAR,
    destino,
    limit: LIMIT || null,
    antes: { total, leidas: docs.length, sinOrden, porLinea: antes.porLinea, conSobrantes: antes.limpiezas.length, porCampo: antes.porCampo },
    despues: { conSobrantes: despues.limpiezas.length, porCampo: despues.porCampo },
    escritos: escritos.length,
    cambiaron: cambiaron.length,
    fallaron: fallaron.length,
    respaldo: rutaRespaldo,
  });
  if (rutaRespaldo) console.log(`Respaldo (lleva teléfonos y pagos; 0600): ${rutaRespaldo}`);
  console.log(`Informe (solo agregados): ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
  else if (escritos.length) console.log(`Reversa: node scripts/limpiar-copias-publicas.ts --revertir ${rutaRespaldo} --aplicar`);
}

// ── Borrar: las copias que ya no abren el portal (D34) ────────────────────────

interface SinAcceso {
  snap: QueryDocumentSnapshot<DocumentData>;
  categoria: NoAccessReason;
  /** La orden a la que llega el portal (existe), o null. */
  serviceId: string | null;
}

/** Sin ids ni datos personales: lo que el dueño necesita para juzgar una categoría antes de borrarla. */
interface Perfil {
  copias: number;
  porEstado: Conteo;
  /** Mes (UTC) de la última escritura de la copia, la más vieja y la más nueva. */
  ultimaEscritura: { desde: string | null; hasta: string | null };
  conFirmaDelCliente: number;
  conCamposFueraDeLista: number;
  /** Con un tipo que el respaldo JSON no guarda sin pérdida: no se borran. */
  sinRespaldoPosible: number;
}

const perfilVacio = (): Perfil => ({
  copias: 0,
  porEstado: {},
  ultimaEscritura: { desde: null, hasta: null },
  conFirmaDelCliente: 0,
  conCamposFueraDeLista: 0,
  sinRespaldoPosible: 0,
});

function clasificarAcceso(docs: QueryDocumentSnapshot<DocumentData>[], ordenes: Ordenes) {
  const sinAcceso: SinAcceso[] = [];
  const perfiles = Object.fromEntries(NO_ACCESS_REASONS.map((r) => [r, perfilVacio()])) as Record<NoAccessReason, Perfil>;
  let vigentes = 0;
  for (const d of docs) {
    const data = d.data();
    const r = classifyPublicCopy(d.id, data, ordenes.indice);
    if (r.access) {
      vigentes++;
      continue;
    }
    sinAcceso.push({ snap: d, categoria: r.reason, serviceId: r.serviceId });
    const p = perfiles[r.reason];
    p.copias++;
    const estado = textoDe(data.status);
    sumar(p.porEstado, ESTADOS.has(estado) ? estado : estado ? 'otro' : 'sin estado');
    const mes = d.updateTime.toDate().toISOString().slice(0, 7);
    if (!p.ultimaEscritura.desde || mes < p.ultimaEscritura.desde) p.ultimaEscritura.desde = mes;
    if (!p.ultimaEscritura.hasta || mes > p.ultimaEscritura.hasta) p.ultimaEscritura.hasta = mes;
    if (textoDe(data.customerSignatureReception) || textoDe(data.customerSignatureDelivery)) p.conFirmaDelCliente++;
    const linea = r.serviceId && ordenes.linea.has(r.serviceId) ? ordenes.linea.get(r.serviceId) : data.serviceLine;
    if (stalePublicFields(data, { serviceLine: linea }).length > 0) p.conCamposFueraDeLista++;
    if (!respaldable(data)) p.sinRespaldoPosible++;
  }
  return { vigentes, sinAcceso, perfiles };
}

function imprimirAcceso(titulo: string, total: number, leidas: number, c: ReturnType<typeof clasificarAcceso>, detalle: boolean) {
  console.log(`${titulo}: publicServices (count del servidor): ${total} · leídas: ${leidas} · vigentes (abren el portal): ${c.vigentes} · sin acceso: ${c.sinAcceso.length}`);
  for (const r of NO_ACCESS_REASONS) {
    const p = c.perfiles[r];
    console.log(`  ${NO_ACCESS_LABELS[r]}: ${p.copias}`);
    if (p.copias === 0 || !detalle) continue;
    const estados = Object.entries(p.porEstado).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
    console.log(`    estado de la copia: ${estados}`);
    console.log(`    última escritura: de ${p.ultimaEscritura.desde} a ${p.ultimaEscritura.hasta} · con firma del cliente: ${p.conFirmaDelCliente} · con campos fuera de la lista blanca: ${p.conCamposFueraDeLista}${p.sinRespaldoPosible ? ` · SIN RESPALDO POSIBLE (no se borran): ${p.sinRespaldoPosible}` : ''}`);
  }
}

/** A quién se le apunta la bitácora: la orden a la que llegaba el portal, o la que la copia dice ser, o la copia. */
function entidadDe(x: SinAcceso): string {
  return x.serviceId ?? (textoDe(x.snap.get('serviceId')) || x.snap.id);
}

interface CopiaRespaldada {
  publicId: string;
  categoria: NoAccessReason;
  serviceId: string | null;
  entidad: string;
  /** updateTime de la copia cuando se leyó (ISO). */
  leidaEn: string;
  datos: Guardado;
}

async function borrarSinAcceso() {
  const col = db.collection('publicServices');
  const total = (await col.count().get()).data().count;
  const docs = await leerCopias();
  const ordenes = await leerOrdenes();
  const antes = clasificarAcceso(docs, ordenes);
  imprimirAcceso('ANTES', total, docs.length, antes, true);

  const lote = LIMIT ? antes.sinAcceso.slice(0, LIMIT) : antes.sinAcceso;
  const aBorrar = lote.filter((x) => respaldable(x.snap.data()));
  const sinRespaldo = lote.length - aBorrar.length;
  console.log(`${APLICAR ? 'A borrar' : 'Se borrarían'}: ${aBorrar.length}${LIMIT ? ` (--limit ${LIMIT})` : ''}${sinRespaldo ? ` · sin respaldo posible, se quedan: ${sinRespaldo}` : ''}`);

  // El respaldo lleva la copia completa (teléfonos, pagos, firmas): solo con --aplicar y ANTES del primer borrado.
  const copias: CopiaRespaldada[] = aBorrar.map((x) => ({
    publicId: x.snap.id,
    categoria: x.categoria,
    serviceId: x.serviceId,
    entidad: entidadDe(x),
    leidaEn: x.snap.updateTime.toDate().toISOString(),
    datos: aJson(x.snap.data()),
  }));
  const respaldo = { script: NOMBRE, formato: 2, modo: MODO_BORRAR, aplicado: false, destino, creado: new Date().toISOString(), copias };
  const rutaRespaldo = APLICAR && aBorrar.length > 0 ? guardar(`${NOMBRE}-borrado-respaldo`, respaldo) : null;

  const borradas: string[] = [];
  const cambiaron: string[] = [];
  const fallaron: string[] = [];
  if (rutaRespaldo) {
    for (const [i, x] of aBorrar.entries()) {
      const batch = db.batch();
      batch.delete(x.snap.ref, { lastUpdateTime: x.snap.updateTime });
      batch.create(db.collection('auditLogs').doc(), {
        actionType: 'Eliminar',
        description: `Borró una copia pública que ya no abre el portal (${NO_ACCESS_LABELS[x.categoria]}; D34, scripts/limpiar-copias-publicas.ts --borrar-sin-acceso). Respaldo fuera del repo.`,
        entityType: 'Servicio',
        entityId: entidadDe(x),
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await batch.commit();
        borradas.push(x.snap.id);
      } catch (e) {
        // Precondición: la copia cambió desde la lectura; la próxima corrida la vuelve a clasificar.
        if (esPrecondicion(e)) cambiaron.push(x.snap.id);
        else fallaron.push(x.snap.id);
        console.warn(`  una copia no se borró (${primeraLinea(e)})`);
      }
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }
    writeFileSync(rutaRespaldo, JSON.stringify({ ...respaldo, aplicado: true, borradas, cambiaron, fallaron }, null, 2), { mode: 0o600 });
  }

  // Después, contra la fuente: count del servidor y nueva clasificación con copias y órdenes releídas.
  const totalDespues = (await col.count().get()).data().count;
  const docsDespues = await leerCopias();
  const despues = clasificarAcceso(docsDespues, await leerOrdenes());
  imprimirAcceso('DESPUÉS (relectura)', totalDespues, docsDespues.length, despues, false);
  console.log(`Borradas: ${borradas.length} · cambiaron desde la lectura y no se tocaron: ${cambiaron.length} · fallaron por otro error: ${fallaron.length}`);
  if (APLICAR) {
    const cuadra = totalDespues === total - borradas.length;
    console.log(`Total: ${total} − ${borradas.length} borradas = ${total - borradas.length}; el servidor cuenta ${totalDespues} (${cuadra ? 'cuadra' : 'no cuadra: el taller creó o borró copias durante la corrida'}).`);
    console.log(`Vigentes antes ${antes.vigentes} · después ${despues.vigentes} (este modo nunca borra una vigente).`);
  }
  if (fallaron.length > 0) process.exitCode = 1;
  const resumen = (c: ReturnType<typeof clasificarAcceso>, t: number, leidas: number) => ({
    total: t,
    leidas,
    vigentes: c.vigentes,
    sinAcceso: c.sinAcceso.length,
    porCategoria: c.perfiles,
  });
  const ruta = guardar(`${NOMBRE}-borrado`, {
    aplicado: APLICAR,
    modo: MODO_BORRAR,
    destino,
    limit: LIMIT || null,
    antes: resumen(antes, total, docs.length),
    despues: resumen(despues, totalDespues, docsDespues.length),
    aBorrar: aBorrar.length,
    sinRespaldoPosible: sinRespaldo,
    borradas: borradas.length,
    cambiaron: cambiaron.length,
    fallaron: fallaron.length,
    respaldo: rutaRespaldo,
  });
  if (rutaRespaldo) console.log(`Respaldo (copias completas: teléfonos, pagos y firmas; 0600): ${rutaRespaldo}`);
  console.log(`Informe (solo agregados): ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
  else if (borradas.length) console.log(`Reversa: node scripts/limpiar-copias-publicas.ts --revertir ${rutaRespaldo} --aplicar`);
}

// ── Revertir ──────────────────────────────────────────────────────────────────

interface RespaldoLeido {
  script?: unknown;
  destino?: unknown;
  modo?: unknown;
  aplicado?: unknown;
  limpiezas?: Limpieza[];
  escritos?: string[];
  copias?: CopiaRespaldada[];
  borradas?: string[];
}

async function revertirLimpieza(r: RespaldoLeido, rutaRespaldo: string) {
  if (!Array.isArray(r.limpiezas)) abortar(`ese archivo no es un respaldo de ${NOMBRE}`);
  const escritos = new Set(r.escritos ?? r.limpiezas.map((x) => x.publicId));
  const revertidos: string[] = [];
  const yaEstaban: string[] = [];
  const noExisten: string[] = [];
  const fallaron: string[] = [];
  for (const [i, x] of r.limpiezas.entries()) {
    if (!escritos.has(x.publicId)) continue;
    const snap = await db.collection('publicServices').doc(x.publicId).get();
    if (!snap.exists) { noExisten.push(x.publicId); continue; }
    // Solo se devuelve el campo que sigue ausente: si la copia ya lo volvió a tener, manda lo que hay.
    const faltan = Object.entries(x.quitados).filter(([k]) => snap.get(k) === undefined);
    if (faltan.length === 0) { yaEstaban.push(x.publicId); continue; }
    if (APLICAR) {
      const batch = db.batch();
      batch.update(snap.ref, Object.fromEntries(faltan.map(([k, v]) => [k, deJson(v)])), { lastUpdateTime: snap.updateTime! });
      batch.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Devolvió a la copia pública de la orden los campos: ${faltan.map(([k]) => k).join(', ')} (scripts/limpiar-copias-publicas.ts --revertir).`,
        entityType: 'Servicio',
        entityId: x.serviceId,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await batch.commit();
      } catch (e) {
        fallaron.push(x.publicId);
        console.warn(`  una copia no se revirtió (${primeraLinea(e)})`);
        continue;
      }
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }
    revertidos.push(x.publicId);
  }
  console.log(`${APLICAR ? 'Revertidas' : 'Se revertirían'}: ${revertidos.length} · ya tenían los campos: ${yaEstaban.length} · la copia ya no existe: ${noExisten.length} · fallaron: ${fallaron.length}`);
  if (fallaron.length > 0) process.exitCode = 1;
  const ruta = guardar(`${NOMBRE}-revertir`, { aplicado: APLICAR, destino, respaldo: rutaRespaldo, revertidos: revertidos.length, yaEstaban: yaEstaban.length, noExisten: noExisten.length, fallaron: fallaron.length });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

async function revertirBorrado(r: RespaldoLeido, rutaRespaldo: string) {
  if (!Array.isArray(r.copias)) abortar(`ese archivo no es un respaldo de borrado de ${NOMBRE}`);
  // Si la corrida murió antes de terminar, el respaldo no dice cuáles alcanzó a borrar: se revisan todas y solo se
  // recrean las que no existen (una que no se borró sigue ahí y se salta).
  const terminada = r.aplicado === true && Array.isArray(r.borradas);
  if (!terminada) console.warn('AVISO: el respaldo no registra qué se borró (la corrida no terminó): se revisan todas sus copias y solo se recrean las que no existen.');
  const objetivo = terminada ? new Set(r.borradas) : null;
  const recreadas: string[] = [];
  const yaExisten: string[] = [];
  const fallaron: string[] = [];
  let revisadas = 0;
  for (const c of r.copias) {
    if (objetivo && !objetivo.has(c.publicId)) continue;
    revisadas++;
    const ref = db.collection('publicServices').doc(c.publicId);
    if ((await ref.get()).exists) { yaExisten.push(c.publicId); continue; }
    const datos = deJson(c.datos);
    if (!esObjeto(datos)) { fallaron.push(c.publicId); console.warn('  una copia del respaldo no es un documento'); continue; }
    if (APLICAR) {
      const batch = db.batch();
      batch.create(ref, datos);
      batch.create(db.collection('auditLogs').doc(), {
        actionType: 'Restaurar',
        description: 'Recreó desde el respaldo una copia pública borrada por --borrar-sin-acceso (scripts/limpiar-copias-publicas.ts --revertir).',
        entityType: 'Servicio',
        entityId: c.entidad,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await batch.commit();
      } catch (e) {
        if (yaExiste(e)) yaExisten.push(c.publicId);
        else fallaron.push(c.publicId);
        console.warn(`  una copia no se recreó (${primeraLinea(e)})`);
        continue;
      }
      if (revisadas % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }
    recreadas.push(c.publicId);
  }
  console.log(`${APLICAR ? 'Recreadas' : 'Se recrearían'}: ${recreadas.length} · ya existen (no se tocan): ${yaExisten.length} · fallaron: ${fallaron.length} · revisadas: ${revisadas} de ${r.copias.length} en el respaldo`);
  if (APLICAR) console.log(`publicServices (count del servidor) después: ${(await db.collection('publicServices').count().get()).data().count}`);
  if (fallaron.length > 0) process.exitCode = 1;
  const ruta = guardar(`${NOMBRE}-revertir-borrado`, { aplicado: APLICAR, destino, respaldo: rutaRespaldo, revisadas, recreadas: recreadas.length, yaExisten: yaExisten.length, fallaron: fallaron.length });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

async function revertir(rutaRespaldo: string) {
  const r = JSON.parse(readFileSync(rutaRespaldo, 'utf8')) as RespaldoLeido;
  if (r.script !== NOMBRE) abortar(`ese archivo no es un respaldo de ${NOMBRE}`);
  if (r.destino !== destino) abortar(`el respaldo es de "${String(r.destino)}" y este destino es "${destino}"`);
  if (r.modo === MODO_BORRAR) await revertirBorrado(r, rutaRespaldo);
  else await revertirLimpieza(r, rutaRespaldo);
}

const QUE = REVERTIR ? 'revertir' : BORRAR ? 'borrar copias públicas sin acceso (D34)' : 'limpiar copias públicas';
console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${QUE} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else if (BORRAR) await borrarSinAcceso();
else await limpiar();
