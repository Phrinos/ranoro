// Limpia las copias públicas de las órdenes (`publicServices`, plan durango-carroceria, Corte 12: PIVOT-17, SRV-15,
// SRV-39). El portal /s/[id] ya solo manda al navegador la lista blanca de src/lib/public-service.ts, y cada guardado
// nuevo de una orden reescribe su copia con esa lista; pero las copias que no se vuelvan a guardar conservan lo que
// escribía el código viejo: teléfono del cliente, pagos, `workshopInfo`, la cotización original y, en órdenes de
// carrocería, los campos de mecánica. Este script quita de cada copia los campos que `stalePublicFields` (la misma
// función de la app) marca como sobrantes. No agrega ni reescribe nada de la lista blanca, ni toca `serviceRecords`.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño DESPUÉS del ship del Corte 12 (antes, el código
// viejo en producción volvería a escribir el teléfono en cada visita al portal).
//   node scripts/limpiar-copias-publicas.ts                              → DRY-RUN contra producción (.firebaserc)
//   node scripts/limpiar-copias-publicas.ts --aplicar [--limit N]        → escribe (--limit: ensayo con N copias)
//   node scripts/limpiar-copias-publicas.ts --revertir <respaldo.json> [--aplicar]
//                                                                         → devuelve los campos quitados
//   Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador.
// Con --aplicar, antes de escribir deja un respaldo (publicId, serviceId y el valor de cada campo quitado) en
// ~/ranoro-informes/ (o RANORO_INFORMES_DIR), fuera del repo y con permisos 0600: lleva teléfonos y pagos, no se comparte.
// El DRY-RUN no lo escribe. En consola y en el informe solo salen nombres de campo y conteos: el publicId es la llave
// del enlace del cliente y no se imprime. Idempotente: una segunda corrida no encuentra nada que quitar. Cada copia se
// escribe con la precondición de que no cambió desde que se leyó, en el mismo lote que su entrada de auditLogs
// (entityType 'Servicio', entityId = la orden, autor claudio / Cambios de Claudio).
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

// node no resuelve el alias '@/': el módulo compartido se carga por URL (sus imports llevan extensión .ts).
const { stalePublicFields } = (await import(new URL('../src/lib/public-service.ts', import.meta.url).href)) as typeof PublicService;

const NOMBRE = 'limpiar-copias-publicas';
const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGINA = 500;
const PAUSA_CADA = 50;
const PAUSA_MS = 250;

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
const primeraLinea = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0].replace(/\(.*\)/, '').trim() : String(e));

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
}

async function leerOrdenes(): Promise<Ordenes> {
  const col = db.collection('serviceRecords');
  const linea = new Map<string, unknown>();
  const porPublicId = new Map<string, string | null>();
  let ultimo: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    let q = col.orderBy(FieldPath.documentId()).select('publicId', 'serviceLine').limit(PAGINA);
    if (ultimo) q = q.startAfter(ultimo);
    const snap = await q.get();
    for (const o of snap.docs) {
      linea.set(o.id, o.get('serviceLine'));
      const p = o.get('publicId');
      if (typeof p === 'string' && p.trim()) porPublicId.set(p.trim(), porPublicId.has(p.trim()) ? null : o.id);
    }
    if (snap.size < PAGINA) return { linea, porPublicId };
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

function imprimirConteo(titulo: string, c: Conteo) {
  const filas = Object.entries(c).sort((a, b) => b[1] - a[1]);
  console.log(`  ${titulo}:${filas.length ? '' : ' (ninguno)'}`);
  for (const [k, n] of filas) console.log(`    ${k}: ${n}`);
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

async function revertir(rutaRespaldo: string) {
  const r = JSON.parse(readFileSync(rutaRespaldo, 'utf8')) as { script?: unknown; destino?: unknown; limpiezas?: Limpieza[]; escritos?: string[] };
  if (r.script !== NOMBRE || !Array.isArray(r.limpiezas)) abortar(`ese archivo no es un respaldo de ${NOMBRE}`);
  if (r.destino !== destino) abortar(`el respaldo es de "${String(r.destino)}" y este destino es "${destino}"`);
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

console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir' : 'limpiar copias públicas'} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else await limpiar();
