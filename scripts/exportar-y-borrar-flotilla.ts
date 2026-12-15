// Exporta y (solo con --aplicar) borra los datos de la flotilla retirada (plan durango-carroceria, Corte 7, D15).
//
// QUÉ HACE
//   - Exporta a un JSON fuera del repo TODO lo de flotilla: los docs completos (con subcolecciones, si las hubiera) de
//     drivers, rentalPayments, dailyRentalCharges, manualDebts, ownerWithdrawals, vehicleExpenses y
//     fleetMonthlyBalances, y de `vehicles` solo el id y los campos solo-flotilla. El JSON conserva los tipos de
//     Firestore (Timestamp, GeoPoint, referencias, bytes) para poder restaurar. Ese archivo SÍ lleva datos personales
//     (es el respaldo del dueño): vive en ~/ranoro-informes/ (o RANORO_INFORMES_DIR), nunca en el repo, con permisos 0600.
//   - Con --aplicar: exporta en la misma corrida, relee el archivo y comprueba que trae los mismos conteos, y borra los
//     docs de las 7 colecciones en lotes de ≤ 400, cada uno con la precondición de que no cambió desde la exportación
//     (el que cambió no se borra y se reporta). Si hay cargos diarios con fecha de las últimas 48 h aborta antes de
//     borrar: el cron generateDailyRentalCharges sigue vivo (salvo --forzar).
//   - --incluir-campos-vehiculo (apagado por defecto): con --aplicar también quita de `vehicles` los campos
//     solo-flotilla. NUNCA borra docs de `vehicles`, ni toca cashDrawerTransactions (los movimientos de caja no se
//     borran, D25) ni auditLogs (inmutables; solo se AGREGA una entrada por corrida, autor claudio / Cambios de Claudio).
//
// CUÁNDO CORRERLO
//   Solo por orden expresa del dueño, DESPUÉS del ship del Corte 7 y de que el deploy haya borrado el cron
//   generateDailyRentalCharges (si no, el cron vuelve a crear cargos y la app vieja sigue leyendo estas colecciones).
//   Antes: `node scripts/medir-vehiculos.ts` y este script en DRY-RUN.
//
// USO (DRY-RUN por defecto: sin --aplicar no escribe nada en Firestore)
//   node scripts/exportar-y-borrar-flotilla.ts                                → exporta y dice qué borraría
//   node scripts/exportar-y-borrar-flotilla.ts --aplicar [--incluir-campos-vehiculo] [--forzar]
//   node scripts/exportar-y-borrar-flotilla.ts --restaurar <export.json> [--aplicar]
//   Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador.
//
// REVERSA
//   `--restaurar <export.json> --aplicar` recrea los docs exportados que hoy no existen (create: nunca pisa uno que ya
//   exista) y devuelve a cada vehículo que todavía exista los campos de flotilla que hoy no tenga. Si una corrida se
//   cortó a la mitad (o un doc cambió y se borró en la corrida siguiente), la siguiente exporta solo lo que quedó: hay
//   que restaurar los exports de TODAS las corridas, del más reciente al más viejo (ninguno pisa a otro, así que gana
//   la versión del primero que se restaura). Firestore asigna createTime/updateTime nuevos a lo restaurado, y un
//   número entero guardado como double vuelve como entero (mismo valor).
//
// Idempotente: una segunda corrida con --aplicar encuentra 0 docs y no borra nada.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import {
  DocumentReference, FieldPath, FieldValue, GeoPoint, getFirestore, Timestamp,
  type CollectionReference, type DocumentData, type Firestore, type QueryDocumentSnapshot, type WriteBatch,
} from 'firebase-admin/firestore';

const NOMBRE = 'exportar-y-borrar-flotilla';
const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const COLECCIONES = ['drivers', 'rentalPayments', 'dailyRentalCharges', 'manualDebts', 'ownerWithdrawals', 'vehicleExpenses', 'fleetMonthlyBalances'] as const;
const CAMPOS_VEHICULO = ['isFleetVehicle', 'purchasePrice', 'dailyRentalCost', 'gpsCost', 'insuranceCost', 'adminCost', 'assignedDriverId', 'assignedDriverName', 'ownerLicence', 'ownerAddress', 'fineChecks', 'paperwork', 'documents'] as const;
const LOTE = 400;
const PAGINA = 1000;
const PAUSA_MS = 250;
const VENTANA_CRON_MS = 48 * 3600 * 1000;
const TZ = 'America/Mexico_City';
const FORMATO = 'ranoro-flotilla-export/1';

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

const { banderas, valores } = leerArgs(['--aplicar', '--forzar', '--incluir-campos-vehiculo'], ['--restaurar']);
const APLICAR = banderas.has('--aplicar');
const FORZAR = banderas.has('--forzar');
const CON_VEHICULOS = banderas.has('--incluir-campos-vehiculo');
const RESTAURAR = valores.get('--restaurar') ?? null;
if (RESTAURAR && (FORZAR || CON_VEHICULOS)) abortar('--restaurar no se combina con --forzar ni con --incluir-campos-vehiculo');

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

function iniciar(): { db: Firestore; destino: string; proyecto: string } {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(`con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    initializeApp({ projectId });
    return { db: getFirestore(), destino: `emulador ${process.env.FIRESTORE_EMULATOR_HOST} (${projectId})`, proyecto: projectId };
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
  return { db: getFirestore(), destino: `PRODUCCIÓN (${projectId})`, proyecto: projectId };
}

const dirInformes = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
if (dirInformes === RAIZ || dirInformes.startsWith(RAIZ + sep)) abortar(`los respaldos no van dentro del repo (${dirInformes})`);
const sello = new Date().toISOString().replace(/[:.]/g, '-');

function rutaEnInformes(nombre: string): string {
  mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
  return join(dirInformes, `${nombre}-${sello}.json`);
}

function escribirPrivado(ruta: string, datos: unknown) {
  writeFileSync(ruta, JSON.stringify(datos, null, 2), { mode: 0o600 });
  chmodSync(ruta, 0o600);
}

const { db, destino, proyecto } = iniciar();

// ── Tipos de Firestore ⇄ JSON ────────────────────────────────────────────────────────────────────────────────────────
// Un valor que no se sabe codificar aborta la exportación: perderlo en silencio haría el respaldo irrestaurable.
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const TAG = '$fs';

function esVector(v: object): v is { toArray(): number[] } {
  return v.constructor?.name === 'VectorValue' && typeof (v as { toArray?: unknown }).toArray === 'function';
}

function codificar(v: unknown, donde: string): Json {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : { [TAG]: 'Number', value: String(v) };
  if (v instanceof Timestamp) return { [TAG]: 'Timestamp', seconds: v.seconds, nanoseconds: v.nanoseconds };
  if (v instanceof GeoPoint) return { [TAG]: 'GeoPoint', latitude: v.latitude, longitude: v.longitude };
  if (v instanceof DocumentReference) return { [TAG]: 'Ref', path: v.path };
  if (v instanceof Uint8Array) return { [TAG]: 'Bytes', base64: Buffer.from(v).toString('base64') };
  if (Array.isArray(v)) return v.map((x, i) => codificar(x, `${donde}[${i}]`));
  if (typeof v === 'object') {
    if (esVector(v)) return { [TAG]: 'Vector', values: v.toArray() };
    const proto = Object.getPrototypeOf(v);
    if (proto === Object.prototype || proto === null) {
      const out: { [k: string]: Json } = {};
      for (const [k, x] of Object.entries(v)) out[k] = codificar(x, `${donde}.${k}`);
      return TAG in out ? { [TAG]: 'Map', value: out } : out;
    }
  }
  throw new Error(`valor de Firestore que no sé exportar en ${donde} (${typeof v})`);
}

function decodificarMapa(m: { [k: string]: Json }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(m)) out[k] = decodificar(x);
  return out;
}

function decodificar(v: Json): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(decodificar);
  if (!(TAG in v)) return decodificarMapa(v);
  switch (v[TAG]) {
    case 'Number': return Number(v.value);
    case 'Timestamp': return new Timestamp(Number(v.seconds), Number(v.nanoseconds));
    case 'GeoPoint': return new GeoPoint(Number(v.latitude), Number(v.longitude));
    case 'Ref': return db.doc(String(v.path));
    case 'Bytes': return Buffer.from(String(v.base64), 'base64');
    case 'Vector': return FieldValue.vector(v.values as number[]);
    case 'Map': return decodificarMapa(v.value as { [k: string]: Json });
    default: throw new Error(`tipo desconocido en el export: ${String(v[TAG])}`);
  }
}

// ── Lectura ──────────────────────────────────────────────────────────────────────────────────────────────────────────
interface DocExportado { path: string; coleccion: string; createTime: Json; updateTime: Json; data: { [k: string]: Json } }
interface VehiculoExportado { id: string; updateTime: Json; campos: { [k: string]: Json } }
interface Exportacion {
  formato: string;
  script: string;
  destino: string;
  proyecto: string;
  creado: string;
  aviso: string;
  reversa: string;
  conteos: Record<string, number>;
  docs: DocExportado[];
  vehiculos: VehiculoExportado[];
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function enParalelo<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

async function leerTodos(col: CollectionReference, campos?: readonly string[]): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const out: QueryDocumentSnapshot<DocumentData>[] = [];
  let ultimo: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    let q = col.orderBy(FieldPath.documentId()).limit(PAGINA);
    if (campos) q = q.select(...campos);
    if (ultimo) q = q.startAfter(ultimo);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.size < PAGINA) return out;
    ultimo = snap.docs[snap.docs.length - 1];
  }
}

interface Arbol { coleccion: string; servidor: number; docs: QueryDocumentSnapshot<DocumentData>[]; sub: QueryDocumentSnapshot<DocumentData>[]; padresSinDatos: number }

async function leerArbol(coleccion: string): Promise<Arbol> {
  const col = db.collection(coleccion);
  const servidor = (await col.count().get()).data().count;
  const docs = await leerTodos(col);
  const sub: QueryDocumentSnapshot<DocumentData>[] = [];
  // listDocuments incluye los padres sin datos que solo existen porque tienen subcolecciones.
  let padres = await col.listDocuments();
  const existentes = new Set(docs.map((d) => d.ref.path));
  let padresSinDatos = padres.filter((r) => !existentes.has(r.path)).length;
  while (padres.length) {
    const hijos: DocumentReference[] = [];
    await enParalelo(padres, 16, async (ref) => {
      for (const c of await ref.listCollections()) {
        const leidos = await leerTodos(c);
        sub.push(...leidos);
        const refs = await c.listDocuments();
        const conDatos = new Set(leidos.map((d) => d.ref.path));
        padresSinDatos += refs.filter((r) => !conDatos.has(r.path)).length;
        hijos.push(...refs);
      }
    });
    padres = hijos;
  }
  return { coleccion, servidor, docs, sub, padresSinDatos };
}

function aDocExportado(d: QueryDocumentSnapshot<DocumentData>, coleccion: string): DocExportado {
  const donde = `${coleccion}${d.ref.parent.parent ? '/…' : ''}`;
  const data = codificar(d.data(), donde) as { [k: string]: Json };
  return { path: d.ref.path, coleccion, createTime: codificar(d.createTime, donde), updateTime: codificar(d.updateTime, donde), data };
}

const diaMx = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// El cron escribe `date` (Timestamp del inicio del día) y `dateKey` (yyyy-MM-dd); los datos viejos pueden traer `date`
// como texto. Cualquiera de las tres en las últimas 48 h dice que el cron (o alguien) sigue generando cargos.
function cargosRecientes(docs: QueryDocumentSnapshot<DocumentData>[], ahora: number) {
  const limite = ahora - VENTANA_CRON_MS;
  const diaLimite = diaMx(new Date(limite));
  let porFecha = 0, creadosRecientes = 0;
  for (const d of docs) {
    const t = d.data();
    const fecha = t.date instanceof Timestamp ? t.date.toMillis() : typeof t.date === 'string' ? Date.parse(t.date) : NaN;
    const dk = typeof t.dateKey === 'string' ? t.dateKey.slice(0, 10) : '';
    if ((Number.isFinite(fecha) && fecha >= limite) || (dk && dk >= diaLimite)) porFecha++;
    if (d.createTime.toMillis() >= limite) creadosRecientes++;
  }
  return { porFecha, creadosRecientes };
}

async function exportar() {
  const arboles: Arbol[] = [];
  for (const c of COLECCIONES) arboles.push(await leerArbol(c));
  const vehiculosServidor = (await db.collection('vehicles').count().get()).data().count;
  const vehiculosLeidos = await leerTodos(db.collection('vehicles'), CAMPOS_VEHICULO);
  const vehiculos = vehiculosLeidos.filter((d) => Object.keys(d.data()).length > 0);
  const porCampo: Record<string, number> = {};
  for (const v of vehiculos) for (const k of Object.keys(v.data())) porCampo[k] = (porCampo[k] ?? 0) + 1;

  const conteos: Record<string, number> = {};
  const docs: DocExportado[] = [];
  for (const a of arboles) {
    conteos[a.coleccion] = a.docs.length;
    conteos[`${a.coleccion} (subdocs)`] = a.sub.length;
    for (const d of a.docs) docs.push(aDocExportado(d, a.coleccion));
    for (const d of a.sub) docs.push(aDocExportado(d, a.coleccion));
  }
  conteos.vehiculosConCampos = vehiculos.length;
  const exp: Exportacion = {
    formato: FORMATO,
    script: NOMBRE,
    destino,
    proyecto,
    creado: new Date().toISOString(),
    aviso: 'Respaldo con datos personales de la flotilla retirada. No lo subas al repo ni lo compartas.',
    reversa: 'node scripts/exportar-y-borrar-flotilla.ts --restaurar <este archivo> --aplicar',
    conteos,
    docs,
    vehiculos: vehiculos.map((v) => ({ id: v.id, updateTime: codificar(v.updateTime, 'vehicles'), campos: codificar(v.data(), 'vehicles') as { [k: string]: Json } })),
  };
  const ruta = rutaEnInformes('flotilla-export');
  escribirPrivado(ruta, exp);

  // El respaldo se relee desde disco y se decodifica entero: si no se puede restaurar, no se borra nada.
  const releido = JSON.parse(readFileSync(ruta, 'utf8')) as Exportacion;
  const conteoReleido: Record<string, number> = {};
  for (const d of releido.docs) {
    const k = d.path.split('/').length > 2 ? `${d.coleccion} (subdocs)` : d.coleccion;
    conteoReleido[k] = (conteoReleido[k] ?? 0) + 1;
    decodificarMapa(d.data);
  }
  for (const v of releido.vehiculos) decodificarMapa(v.campos);
  conteoReleido.vehiculosConCampos = releido.vehiculos.length;
  const difiere = Object.keys(conteos).filter((k) => (conteoReleido[k] ?? 0) !== conteos[k]);

  console.log('Colecciones de flotilla (count del servidor · exportados · subdocs · padres sin datos):');
  for (const a of arboles) console.log(`  ${a.coleccion}: ${a.servidor} · ${a.docs.length} · ${a.sub.length} · ${a.padresSinDatos}`);
  console.log(`vehicles (count del servidor): ${vehiculosServidor} · leídos: ${vehiculosLeidos.length} · con algún campo de flotilla: ${vehiculos.length}`);
  for (const c of CAMPOS_VEHICULO) console.log(`  ${c}: ${porCampo[c] ?? 0}`);
  console.log(`Exportación: ${ruta} (0600) · releída y decodificada: ${difiere.length ? `CONTEOS DISTINTOS en ${difiere.join(', ')}` : 'mismos conteos'}`);
  const cambiantes = arboles.filter((a) => a.servidor !== a.docs.length).map((a) => a.coleccion);
  return { arboles, vehiculos, ruta, difiere, cambiantes };
}

// ── Borrado ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const codigo = (e: unknown) => (e as { code?: unknown } | null)?.code;
const esPrecondicion = (e: unknown) => codigo(e) === 9 || codigo(e) === 5; // FAILED_PRECONDITION / NOT_FOUND

interface Resultado { hechos: string[]; cambiaron: string[]; yaNoExistian: string[] }

type Op = { ref: DocumentReference; updateTime: Timestamp; campos?: string[] };

function aplicarOp(lote: WriteBatch, op: Op) {
  if (!op.campos) lote.delete(op.ref, { lastUpdateTime: op.updateTime });
  else {
    const borrar: Record<string, unknown> = Object.fromEntries(op.campos.map((c) => [c, FieldValue.delete()]));
    lote.update(op.ref, { ...borrar, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: op.updateTime });
  }
}

async function enLotes(ops: Op[], etiqueta: string, alAvanzar: (r: Resultado) => void): Promise<Resultado> {
  const r: Resultado = { hechos: [], cambiaron: [], yaNoExistian: [] };
  for (let i = 0; i < ops.length; i += LOTE) {
    const lote = ops.slice(i, i + LOTE);
    const batch = db.batch();
    for (const op of lote) aplicarOp(batch, op);
    try {
      await batch.commit();
      r.hechos.push(...lote.map((o) => o.ref.path));
    } catch (e) {
      if (!esPrecondicion(e)) throw e;
      // Un doc del lote cambió: el lote es atómico, así que se repite uno por uno para salvar a los demás.
      for (const op of lote) {
        const uno = db.batch();
        aplicarOp(uno, op);
        try {
          await uno.commit();
          r.hechos.push(op.ref.path);
        } catch (e2) {
          if (!esPrecondicion(e2)) throw e2;
          if ((await op.ref.get()).exists) r.cambiaron.push(op.ref.path);
          else r.yaNoExistian.push(op.ref.path);
        }
      }
    }
    console.log(`  ${etiqueta}: ${Math.min(i + LOTE, ops.length)} de ${ops.length}`);
    alAvanzar(r);
    if (i + LOTE < ops.length) await pausa(PAUSA_MS);
  }
  return r;
}

async function conteosDespues() {
  const c: Record<string, number> = {};
  for (const col of COLECCIONES) c[col] = (await db.collection(col).count().get()).data().count;
  c.vehiculosConCampos = (await leerTodos(db.collection('vehicles'), CAMPOS_VEHICULO)).filter((d) => Object.keys(d.data()).length > 0).length;
  return c;
}

async function exportarYBorrar() {
  const { arboles, vehiculos, ruta, difiere, cambiantes } = await exportar();
  const cargos = arboles.find((a) => a.coleccion === 'dailyRentalCharges')!;
  const { porFecha, creadosRecientes } = cargosRecientes(cargos.docs, Date.now());
  console.log(`dailyRentalCharges con fecha de las últimas 48 h: ${porFecha} · creados en las últimas 48 h: ${creadosRecientes}`);

  const subdocs = arboles.flatMap((a) => a.sub).sort((a, b) => b.ref.path.split('/').length - a.ref.path.split('/').length);
  const raiz = arboles.flatMap((a) => a.docs);
  const opsDocs: Op[] = [...subdocs, ...raiz].map((d) => ({ ref: d.ref, updateTime: d.updateTime }));
  const opsVeh: Op[] = vehiculos.map((v) => ({ ref: v.ref, updateTime: v.updateTime, campos: Object.keys(v.data()) }));
  const bloqueos: string[] = [];
  if (difiere.length) bloqueos.push(`el archivo releído no trae los mismos conteos (${difiere.join(', ')})`);
  if (cambiantes.length) bloqueos.push(`el count del servidor no coincide con lo leído en ${cambiantes.join(', ')}: alguien está escribiendo; repite más tarde`);
  if (porFecha > 0 && !FORZAR) bloqueos.push(`hay ${porFecha} cargos diarios de las últimas 48 h: el cron generateDailyRentalCharges sigue vivo. Bórralo primero en el deploy (o usa --forzar)`);
  console.log(`Con --aplicar se borrarían: ${opsDocs.length} docs (${raiz.length} de las 7 colecciones + ${subdocs.length} subdocs)${CON_VEHICULOS ? ` y se quitarían los campos de flotilla de ${opsVeh.length} vehículos` : ` · campos de flotilla en ${opsVeh.length} vehículos: se conservan (--incluir-campos-vehiculo para quitarlos)`}`);
  for (const b of bloqueos) console.log(`BLOQUEO: ${b}`);

  const rutaInforme = rutaEnInformes(NOMBRE);
  const informe: Record<string, unknown> = { aplicado: false, destino, export: ruta, forzar: FORZAR, conCamposVehiculo: CON_VEHICULOS, bloqueos, cargosRecientes: { porFecha, creadosRecientes } };
  if (!APLICAR) {
    escribirPrivado(rutaInforme, informe);
    console.log(`Informe: ${rutaInforme}`);
    console.log('Nada se escribió en Firestore. Repite con --aplicar (solo por orden del dueño y después del ship).');
    return;
  }
  if (bloqueos.length) abortar(`no borro nada: ${bloqueos.join(' · ')}`);

  informe.aplicado = true;
  const guardarAvance = (clave: string) => (r: Resultado) => { informe[clave] = r; escribirPrivado(rutaInforme, informe); };
  const docsR = await enLotes(opsDocs, 'docs procesados', guardarAvance('docs'));
  const vehR = CON_VEHICULOS ? await enLotes(opsVeh, 'vehículos procesados', guardarAvance('vehiculos')) : null;
  if (docsR.hechos.length || vehR?.hechos.length) {
    const porColeccion = COLECCIONES.map((c) => `${c} ${docsR.hechos.filter((p) => p.split('/')[0] === c).length}`).join(', ');
    await db.collection('auditLogs').add({
      actionType: 'Eliminar',
      description: `Borró los datos de la flotilla retirada tras exportarlos: ${docsR.hechos.length} docs (por colección, con sus subdocs: ${porColeccion})${vehR ? `; quitó los campos de flotilla de ${vehR.hechos.length} vehículos` : ''}. Respaldo JSON fuera del repo (scripts/exportar-y-borrar-flotilla.ts).`,
      entityType: 'Flotilla',
      userId: AUTOR.uid,
      userName: AUTOR.name,
      userEmail: '',
      createdAt: new Date().toISOString(),
    });
  }
  const despues = await conteosDespues();
  informe.despues = despues;
  escribirPrivado(rutaInforme, informe);
  console.log(`Borrados: ${docsR.hechos.length} · cambiaron desde la exportación y no se borraron: ${docsR.cambiaron.length} · ya no existían: ${docsR.yaNoExistian.length}`);
  if (vehR) console.log(`Vehículos limpiados: ${vehR.hechos.length} · cambiaron y no se tocaron: ${vehR.cambiaron.length} · ya no existían: ${vehR.yaNoExistian.length}`);
  console.log('DESPUÉS (count del servidor):', despues);
  console.log(`Informe: ${rutaInforme}`);
  console.log(`Reversa: node scripts/exportar-y-borrar-flotilla.ts --restaurar ${ruta} --aplicar`);
}

// ── Restauración ─────────────────────────────────────────────────────────────────────────────────────────────────────
async function restaurar(rutaExport: string) {
  const exp = JSON.parse(readFileSync(rutaExport, 'utf8')) as Exportacion;
  if (exp.formato !== FORMATO || exp.script !== NOMBRE || !Array.isArray(exp.docs) || !Array.isArray(exp.vehiculos)) abortar('ese archivo no es un export de exportar-y-borrar-flotilla');
  if (exp.destino !== destino) abortar(`el export es de "${exp.destino}" y este destino es "${destino}"`);

  const faltantes: DocExportado[] = [];
  let yaExisten = 0;
  for (let i = 0; i < exp.docs.length; i += 300) {
    const tramo = exp.docs.slice(i, i + 300);
    const snaps = await db.getAll(...tramo.map((d) => db.doc(d.path)), { fieldMask: [] });
    snaps.forEach((s, j) => { if (s.exists) yaExisten++; else faltantes.push(tramo[j]); });
  }
  // Padres antes que hijos: el orden no lo exige Firestore, pero deja el árbol coherente si se corta a la mitad.
  faltantes.sort((a, b) => a.path.split('/').length - b.path.split('/').length);

  const vehOps: { ref: DocumentReference; updateTime: Timestamp; campos: Record<string, unknown> }[] = [];
  let vehNoExisten = 0, vehCompletos = 0;
  for (let i = 0; i < exp.vehiculos.length; i += 300) {
    const tramo = exp.vehiculos.slice(i, i + 300);
    const snaps = await db.getAll(...tramo.map((v) => db.collection('vehicles').doc(v.id)), { fieldMask: [...CAMPOS_VEHICULO] });
    snaps.forEach((s, j) => {
      if (!s.exists) { vehNoExisten++; return; }
      const actual = s.data() ?? {};
      const campos = decodificarMapa(tramo[j].campos);
      // Solo los campos que hoy faltan: un valor que el dueño puso después manda sobre el respaldo.
      const faltan = Object.fromEntries(Object.entries(campos).filter(([k]) => !(k in actual)));
      if (Object.keys(faltan).length === 0) vehCompletos++;
      else vehOps.push({ ref: s.ref, updateTime: s.updateTime!, campos: faltan });
    });
  }

  console.log(`Export: ${exp.docs.length} docs · ${exp.vehiculos.length} vehículos (creado ${exp.creado})`);
  console.log(`Docs a recrear: ${faltantes.length} · ya existen (no se pisan): ${yaExisten}`);
  console.log(`Vehículos a los que se devuelven campos: ${vehOps.length} · ya los tienen: ${vehCompletos} · ya no existen (no se crean): ${vehNoExisten}`);

  const creados: string[] = [];
  const existianAlCrear: string[] = [];
  const vehHechos: string[] = [];
  const vehCambiaron: string[] = [];
  if (APLICAR) {
    for (let i = 0; i < faltantes.length; i += LOTE) {
      const lote = faltantes.slice(i, i + LOTE);
      const batch = db.batch();
      for (const d of lote) batch.create(db.doc(d.path), decodificarMapa(d.data));
      try {
        await batch.commit();
        creados.push(...lote.map((d) => d.path));
      } catch (e) {
        if (codigo(e) !== 6) throw e; // ALREADY_EXISTS: alguien lo creó entre la lectura y la escritura
        for (const d of lote) {
          try {
            await db.doc(d.path).create(decodificarMapa(d.data));
            creados.push(d.path);
          } catch (e2) {
            if (codigo(e2) !== 6) throw e2;
            existianAlCrear.push(d.path);
          }
        }
      }
      console.log(`  docs recreados: ${Math.min(i + LOTE, faltantes.length)} de ${faltantes.length}`);
      if (i + LOTE < faltantes.length) await pausa(PAUSA_MS);
    }
    for (let i = 0; i < vehOps.length; i += LOTE) {
      const lote = vehOps.slice(i, i + LOTE);
      for (const op of lote) {
        try {
          await op.ref.update({ ...op.campos, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: op.updateTime });
          vehHechos.push(op.ref.id);
        } catch (e) {
          if (!esPrecondicion(e)) throw e;
          vehCambiaron.push(op.ref.id);
        }
      }
      if (i + LOTE < vehOps.length) await pausa(PAUSA_MS);
    }
    if (creados.length || vehHechos.length) {
      await db.collection('auditLogs').add({
        actionType: 'Restaurar',
        description: `Restauró datos de la flotilla retirada desde un respaldo: ${creados.length} docs y campos de flotilla de ${vehHechos.length} vehículos (scripts/exportar-y-borrar-flotilla.ts --restaurar).`,
        entityType: 'Flotilla',
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
    }
    console.log(`Recreados: ${creados.length} · ya existían al crear: ${existianAlCrear.length} · vehículos restaurados: ${vehHechos.length} · cambiaron y no se tocaron: ${vehCambiaron.length}`);
    console.log('DESPUÉS (count del servidor):', await conteosDespues());
  }
  const rutaInforme = rutaEnInformes(`${NOMBRE}-restaurar`);
  escribirPrivado(rutaInforme, { aplicado: APLICAR, destino, export: rutaExport, aRecrear: faltantes.length, yaExisten, creados, existianAlCrear, vehiculos: { aRestaurar: vehOps.length, hechos: vehHechos, cambiaron: vehCambiaron, completos: vehCompletos, noExisten: vehNoExisten } });
  console.log(`Informe: ${rutaInforme}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${RESTAURAR ? 'restaurar' : `exportar y borrar${CON_VEHICULOS ? ' (+ campos de vehículo)' : ''}${FORZAR ? ' · --forzar' : ''}`} · ${destino}`);
if (RESTAURAR) await restaurar(RESTAURAR);
else await exportarYBorrar();
