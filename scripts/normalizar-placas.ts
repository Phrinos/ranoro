// Normaliza `vehicles.licensePlate` (plan durango-carroceria, Corte 7, CAT-21). La búsqueda de duplicados de la app
// solo encuentra una placa vieja si está guardada en una de 4 formas (src/lib/vehicles/plate-lookup.ts); este script
// deja cada placa en normalizePlate(placa) (src/lib/vehicles/plate.ts, la misma función de la app: mayúsculas, sin
// acentos, solo letras y dígitos). Solo cambia la placa que difiere de su forma normalizada y cuyo resultado no queda
// vacío; las vacías o sin letras ni dígitos se cuentan y no se tocan.
// NO toca las copias de la placa en serviceRecords ni en publicServices (`vehicleIdentifier` y similares): solo cuenta
// cuántas órdenes y servicios públicos de esos vehículos guardan una copia. Tampoco resuelve duplicados: dice cuántos
// grupos de placas repetidas quedarían.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño.
//   node scripts/normalizar-placas.ts                                   → DRY-RUN contra producción (.firebaserc)
//   node scripts/normalizar-placas.ts --aplicar [--limit N]             → escribe (--limit: ensayo con N placas)
//   node scripts/normalizar-placas.ts --revertir <respaldo.json> [--aplicar]
//                                                                       → devuelve cada placa a como estaba
//   Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador.
// Con --aplicar, antes de escribir deja un respaldo (id, placa de antes y de después) en ~/ranoro-informes/ (o
// RANORO_INFORMES_DIR), fuera del repo y con permisos 0600: lleva placas, no se comparte. El DRY-RUN no lo escribe. La reversa solo toca el vehículo cuya placa sigue
// exactamente como la dejó el script. Idempotente: una segunda corrida no encuentra nada que cambiar. Cada escritura
// lleva la precondición de que el vehículo no cambió desde que se leyó y va en el mismo lote que su entrada de
// auditLogs (entityType 'Vehículo', autor claudio / Cambios de Claudio). En consola, las placas solo salen como patrón.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldPath, getFirestore, type CollectionReference, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import type * as Plate from '../src/lib/vehicles/plate';

// node no resuelve el alias '@/' ni imports sin extensión: el módulo compartido se carga por URL (no tiene imports).
const { normalizePlate } = (await import(new URL('../src/lib/vehicles/plate.ts', import.meta.url).href)) as typeof Plate;

const NOMBRE = 'normalizar-placas';
const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGINA = 1000;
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

function guardar(nombre: string, datos: unknown): string {
  mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
  const ruta = join(dirInformes, `${nombre}-${sello}.json`);
  writeFileSync(ruta, JSON.stringify(datos, null, 2), { mode: 0o600 });
  chmodSync(ruta, 0o600);
  return ruta;
}

const { db, destino, proyecto } = iniciar();

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const codigo = (e: unknown) => (e as { code?: unknown } | null)?.code;
const esPrecondicion = (e: unknown) => codigo(e) === 9 || codigo(e) === 5; // FAILED_PRECONDITION / NOT_FOUND
const primeraLinea = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0].replace(/\(.*\)/, '').trim() : String(e));

// Forma de una placa sin la placa: letra mayúscula → A, minúscula → a, dígito → 9; separadores tal cual.
const patron = (p: string) =>
  [...p].map((c) => (/\p{Lu}/u.test(c) ? 'A' : /\p{Ll}/u.test(c) ? 'a' : /\p{Nd}/u.test(c) ? '9' : /\s/u.test(c) && c !== ' ' ? '⎵' : c)).join('');

async function leerTodos(col: CollectionReference, campos: string[]): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const out: QueryDocumentSnapshot<DocumentData>[] = [];
  let ultimo: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    let q = col.orderBy(FieldPath.documentId()).select(...campos).limit(PAGINA);
    if (ultimo) q = q.startAfter(ultimo);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.size < PAGINA) return out;
    ultimo = snap.docs[snap.docs.length - 1];
  }
}

interface Cambio { id: string; antes: string; despues: string }

function clasificar(docs: QueryDocumentSnapshot<DocumentData>[]) {
  const cambios: Cambio[] = [];
  const sinPlaca: Conteo = {};
  let yaNormalizadas = 0;
  const porNormalizada = new Map<string, number>();
  for (const d of docs) {
    const lp = d.get('licensePlate') as unknown;
    const norm = normalizePlate(lp);
    if (!norm) {
      sumar(sinPlaca, lp === undefined || lp === null ? 'ausente o null' : typeof lp !== 'string' ? 'no es texto' : lp.trim() ? 'sin letras ni dígitos' : 'texto vacío');
      continue;
    }
    porNormalizada.set(norm, (porNormalizada.get(norm) ?? 0) + 1);
    if (lp === norm) yaNormalizadas++;
    else cambios.push({ id: d.id, antes: String(lp), despues: norm });
  }
  let grupos = 0, sobrantes = 0;
  for (const n of porNormalizada.values()) if (n > 1) { grupos++; sobrantes += n - 1; }
  const enGrupoDuplicado = cambios.filter((c) => (porNormalizada.get(c.despues) ?? 0) > 1).length;
  return { cambios, sinPlaca, yaNormalizadas, duplicados: { grupos, sobrantes, cambiosQueCaenEnUnGrupo: enGrupoDuplicado } };
}

// Copias de la placa que este script no toca: órdenes y servicios públicos de esos vehículos. La copia pública ya no
// guarda `vehicleId` (Corte 12): se cuenta por su orden (`publicId`, o el id de la orden en las viejas).
async function copias(ids: string[]) {
  let ordenes = 0, publicos = 0;
  for (let i = 0; i < ids.length; i += 30) {
    const tramo = ids.slice(i, i + 30);
    const snap = await db.collection('serviceRecords').where('vehicleId', 'in', tramo).select('publicId').get();
    ordenes += snap.size;
    const refs = snap.docs.map((d) => {
      const publicId = d.get('publicId');
      const id = typeof publicId === 'string' && publicId.trim() && !publicId.includes('/') ? publicId.trim() : d.id;
      return db.collection('publicServices').doc(id);
    });
    for (let j = 0; j < refs.length; j += 100) {
      const lote = refs.slice(j, j + 100);
      publicos += (await db.getAll(...lote, { fieldMask: ['serviceId'] })).filter((s) => s.exists).length;
    }
  }
  return { ordenes, publicos };
}

function imprimirConteo(titulo: string, c: Conteo) {
  const filas = Object.entries(c).sort((a, b) => b[1] - a[1]);
  console.log(`  ${titulo}:${filas.length ? '' : ' (ninguna)'}`);
  for (const [k, n] of filas) console.log(`    ${k}: ${n}`);
}

async function normalizar() {
  const col = db.collection('vehicles');
  const total = (await col.count().get()).data().count;
  const docs = await leerTodos(col, ['licensePlate']);
  const porId = new Map(docs.map((d) => [d.id, d]));
  const antes = clasificar(docs);
  const transformaciones: Conteo = {};
  for (const c of antes.cambios) sumar(transformaciones, `«${patron(c.antes)}» → «${patron(c.despues)}»`);
  const sinPlaca = Object.values(antes.sinPlaca).reduce((a, b) => a + b, 0);
  console.log(`vehicles (count del servidor): ${total} · leídos: ${docs.length}`);
  console.log(`ANTES: placas a normalizar ${antes.cambios.length} · ya normalizadas ${antes.yaNormalizadas} · vacías o sin letras ni dígitos (no se tocan) ${sinPlaca}`);
  if (sinPlaca) imprimirConteo('sin placa utilizable', antes.sinPlaca);
  imprimirConteo('cambio por patrón (A mayúscula, a minúscula, 9 dígito)', transformaciones);
  console.log(`Duplicados por placa normalizada (no se resuelven aquí): ${antes.duplicados.grupos} grupos · ${antes.duplicados.sobrantes} registros sobrantes · ${antes.duplicados.cambiosQueCaenEnUnGrupo} de las placas a normalizar caen en uno de esos grupos`);
  const lote = LIMIT ? antes.cambios.slice(0, LIMIT) : antes.cambios;
  const c = await copias(lote.map((x) => x.id));
  console.log(`Copias de la placa que NO se tocan (de los ${lote.length} vehículos${LIMIT ? `, --limit ${LIMIT}` : ''}): órdenes ${c.ordenes} · servicios públicos ${c.publicos}`);

  // El respaldo lleva placas: solo se escribe con --aplicar, y ANTES de la primera escritura (si el proceso muere a la
  // mitad, la reversa ya tiene con qué). El DRY-RUN no deja placas en disco.
  const respaldo = { script: NOMBRE, formato: 1, aplicado: false, destino, proyecto, creado: new Date().toISOString(), cambios: lote };
  const rutaRespaldo = APLICAR ? guardar(`${NOMBRE}-respaldo`, respaldo) : null;

  const escritos: string[] = [];
  const cambiaron: string[] = [];
  const fallaron: string[] = [];
  if (APLICAR) {
    for (const [i, x] of lote.entries()) {
      const snap = porId.get(x.id)!;
      const batch = db.batch();
      batch.update(snap.ref, { licensePlate: x.despues, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: snap.updateTime });
      batch.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Normalizó la placa del vehículo: «${x.antes}» → «${x.despues}» (scripts/normalizar-placas.ts).`,
        entityType: 'Vehículo',
        entityId: x.id,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await batch.commit();
        escritos.push(x.id);
      } catch (e) {
        // Precondición: el vehículo cambió desde la lectura (alguien lo editó en este momento); no se pisa y la próxima
        // corrida lo ve. Cualquier otro error (red, credencial, cuota) es una falla y se cuenta aparte.
        if (esPrecondicion(e)) cambiaron.push(x.id);
        else fallaron.push(x.id);
        console.warn(`  una placa no se escribió (${primeraLinea(e)})`);
      }
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }
    writeFileSync(rutaRespaldo!, JSON.stringify({ ...respaldo, aplicado: true, escritos, cambiaron, fallaron }, null, 2), { mode: 0o600 });
  }

  const despues = clasificar(await leerTodos(col, ['licensePlate']));
  console.log(`DESPUÉS (relectura): placas a normalizar ${despues.cambios.length} · ya normalizadas ${despues.yaNormalizadas} · grupos duplicados ${despues.duplicados.grupos} (${despues.duplicados.sobrantes} sobrantes)`);
  console.log(`Escritas: ${escritos.length} · cambiaron desde la lectura y no se tocaron: ${cambiaron.length} · fallaron por otro error: ${fallaron.length}`);
  if (fallaron.length > 0) process.exitCode = 1;
  const ruta = guardar(NOMBRE, {
    aplicado: APLICAR,
    destino,
    limit: LIMIT || null,
    antes: { total, leidos: docs.length, aNormalizar: antes.cambios.length, yaNormalizadas: antes.yaNormalizadas, sinPlaca: antes.sinPlaca, duplicados: antes.duplicados },
    despues: { aNormalizar: despues.cambios.length, yaNormalizadas: despues.yaNormalizadas, duplicados: despues.duplicados },
    transformaciones,
    copiasNoTocadas: c,
    escritos: escritos.length,
    cambiaron: cambiaron.length,
    respaldo: rutaRespaldo,
  });
  if (rutaRespaldo) console.log(`Respaldo (lleva placas; 0600): ${rutaRespaldo}`);
  console.log(`Informe (solo agregados): ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
  else if (escritos.length) console.log(`Reversa: node scripts/normalizar-placas.ts --revertir ${rutaRespaldo} --aplicar`);
}

async function revertir(rutaRespaldo: string) {
  const r = JSON.parse(readFileSync(rutaRespaldo, 'utf8')) as { script?: unknown; destino?: unknown; cambios?: Cambio[] };
  if (r.script !== NOMBRE || !Array.isArray(r.cambios)) abortar('ese archivo no es un respaldo de normalizar-placas');
  if (r.destino !== destino) abortar(`el respaldo es de "${String(r.destino)}" y este destino es "${destino}"`);
  const revertidos: string[] = [];
  const yaEstaban: string[] = [];
  const cambiaronDespues: string[] = [];
  const noExisten: string[] = [];
  const fallaron: string[] = [];
  for (const [i, x] of r.cambios.entries()) {
    const [snap] = await db.getAll(db.collection('vehicles').doc(x.id), { fieldMask: ['licensePlate'] });
    if (!snap.exists) { noExisten.push(x.id); continue; }
    const actual = snap.get('licensePlate') as unknown;
    if (actual === x.antes) { yaEstaban.push(x.id); continue; }
    // Solo se revierte la placa que sigue exactamente como la dejó el script: una edición posterior manda.
    if (actual !== x.despues) { cambiaronDespues.push(x.id); continue; }
    if (APLICAR) {
      const batch = db.batch();
      batch.update(snap.ref, { licensePlate: x.antes, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: snap.updateTime! });
      batch.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Revirtió la normalización de la placa del vehículo: «${x.despues}» → «${x.antes}» (scripts/normalizar-placas.ts --revertir).`,
        entityType: 'Vehículo',
        entityId: x.id,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await batch.commit();
      } catch (e) {
        if (esPrecondicion(e)) cambiaronDespues.push(x.id);
        else {
          fallaron.push(x.id);
          console.warn(`  una placa no se revirtió (${primeraLinea(e)})`);
        }
        continue;
      }
      if ((i + 1) % PAUSA_CADA === 0) await pausa(PAUSA_MS);
    }
    revertidos.push(x.id);
  }
  console.log(`${APLICAR ? 'Revertidas' : 'Se revertirían'}: ${revertidos.length} · ya estaban como antes: ${yaEstaban.length} · cambiaron después y no se tocan: ${cambiaronDespues.length} · el vehículo ya no existe: ${noExisten.length} · fallaron por otro error: ${fallaron.length}`);
  if (fallaron.length > 0) process.exitCode = 1;
  const ruta = guardar(`${NOMBRE}-revertir`, { aplicado: APLICAR, destino, respaldo: rutaRespaldo, revertidos: revertidos.length, yaEstaban: yaEstaban.length, cambiaronDespues, noExisten, fallaron });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir' : 'normalizar placas'} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else await normalizar();
