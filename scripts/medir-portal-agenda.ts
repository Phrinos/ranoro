// Mide (SOLO LECTURA) dos cosas del Corte 12 del plan durango-carroceria:
//   1. Enlaces del portal: cuántas órdenes tienen `publicId` distinto de su propio id y aun así conservan una copia
//      pública vieja en `publicServices/{id de la orden}` (desde el Corte 12 esa copia ya no da acceso: el id de la
//      orden lo devuelve /facturar a quien tenga folio y total), y cuántas órdenes viejas sin `publicId` entran por su id.
//   2. Fechas de cita guardadas como Timestamp: la Agenda consulta `appointments` por rango de texto ISO, así que una cita
//      con `appointmentDateTime` Timestamp no aparecería; las órdenes Agendadas se leen por estado y sí aparecen.
// Imprime solo conteos: nunca ids, nombres, teléfonos ni fechas de un documento. Lee `publicId` (un id aleatorio) y
// `status`; nada más de cada documento.
// Uso:
//   node scripts/medir-portal-agenda.ts   → producción (projectId de .firebaserc, llave de .env.local)
//   con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* → el emulador
// No escribe nada en Firestore: no hay modo --aplicar. Deja un informe JSON (solo agregados) en ~/ranoro-informes/
// (o RANORO_INFORMES_DIR), fuera del repo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldPath, getFirestore, Timestamp, type CollectionReference, type DocumentData, type DocumentReference, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';

const NOMBRE = 'medir-portal-agenda';
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGINA = 1000;
const LOTE_GET = 100;

function abortar(mensaje: string): never {
  console.error(`${NOMBRE}: ${mensaje}`);
  process.exit(1);
}

if (process.argv.length > 2) abortar(`no acepta argumentos (llegó ${process.argv.slice(2).join(' ')}): es solo lectura`);

function proyectoDeFirebaserc(): string {
  const rc = JSON.parse(readFileSync(join(RAIZ, '.firebaserc'), 'utf8')) as { projects?: { default?: string } };
  const id = rc.projects?.default;
  if (!id) abortar('.firebaserc sin projects.default');
  return id;
}

// Un carril (scripts/dev/carril.sh) declara el emulador en estos archivos: sin FIRESTORE_EMULATOR_HOST exportado, el
// script cargaría .env.local e iría a PRODUCCIÓN creyendo hablar con el emulador.
function guardaDeCarril() {
  const declaran = ['.env.development.local', '.env.production.local'].filter((f) => {
    const ruta = join(RAIZ, f);
    return existsSync(ruta) && /^\s*(export\s+)?FIRESTORE_EMULATOR_HOST\s*=\s*\S/m.test(readFileSync(ruta, 'utf8'));
  });
  if (declaran.length === 0) return;
  if (process.env.RANORO_CARRIL_A_PRODUCCION === '1') {
    console.warn(`AVISO: este árbol es un carril (${declaran.join(', ')}), pero RANORO_CARRIL_A_PRODUCCION=1 pide PRODUCCIÓN.`);
    return;
  }
  abortar(`este árbol es un carril configurado para el emulador (${declaran.join(', ')}). Exporta FIRESTORE_EMULATOR_HOST y GCLOUD_PROJECT=demo-*, o corre el script desde el árbol principal. Para ir a producción desde este carril a propósito: RANORO_CARRIL_A_PRODUCCION=1.`);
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
  return { db: getFirestore(), destino: `producción (${projectId}), solo lectura` };
}

const dirInformes = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
if (dirInformes === RAIZ || dirInformes.startsWith(RAIZ + sep)) abortar(`los informes no van dentro del repo (${dirInformes})`);

const { db, destino } = iniciar();
console.log(`${NOMBRE} · ${destino}`);

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string) => { c[k] = (c[k] ?? 0) + 1; };
const informe: Record<string, unknown> = { destino, medido: new Date().toISOString() };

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

/** Ids de `publicServices` que existen entre los pedidos (sin leer sus campos más que `serviceId`). */
async function existentes(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const refs: DocumentReference[] = [...new Set(ids)].map((id) => db.collection('publicServices').doc(id));
  for (let i = 0; i < refs.length; i += LOTE_GET) {
    const snaps = await db.getAll(...refs.slice(i, i + LOTE_GET), { fieldMask: ['serviceId'] });
    for (const s of snaps) if (s.exists) out.add(s.id);
  }
  return out;
}

const idValido = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(v.trim());

async function enlaces() {
  const ordenesCol = db.collection('serviceRecords');
  const totalOrdenes = (await ordenesCol.count().get()).data().count;
  const totalCopias = (await db.collection('publicServices').count().get()).data().count;
  const ordenes = await leerTodos(ordenesCol, ['publicId']);
  const conPublicId: QueryDocumentSnapshot<DocumentData>[] = [];
  const sinPublicId: QueryDocumentSnapshot<DocumentData>[] = [];
  let publicIdRaro = 0;
  for (const o of ordenes) {
    const p = o.get('publicId');
    if (p === undefined || p === null || (typeof p === 'string' && !p.trim())) sinPublicId.push(o);
    else if (!idValido(p)) publicIdRaro++;
    else conPublicId.push(o);
  }
  const igual = conPublicId.filter((o) => String(o.get('publicId')).trim() === o.id);
  const distinto = conPublicId.filter((o) => String(o.get('publicId')).trim() !== o.id);
  const hay = await existentes([
    ...ordenes.map((o) => o.id),
    ...conPublicId.map((o) => String(o.get('publicId')).trim()),
  ]);
  // Cada copia, por la orden que dice ser (`serviceId`, o su propio id en las viejas): desde el Corte 12 solo la vigente
  // de una orden que existe da acceso al portal.
  const publicIdDe = new Map(ordenes.map((o) => [o.id, idValido(o.get('publicId')) ? String(o.get('publicId')).trim() : null]));
  // Las copias viejas no traen `serviceId`: el portal llega a su orden por `publicId` (la consulta que hace la app).
  const ordenesPorPublicId = new Map<string, string[]>();
  for (const [id, p] of publicIdDe) if (p) ordenesPorPublicId.set(p, [...(ordenesPorPublicId.get(p) ?? []), id]);
  const publicIdCompartido = [...ordenesPorPublicId.values()].filter((ids) => ids.length > 1).length;
  const copias = await leerTodos(db.collection('publicServices'), ['serviceId']);
  const porTipo: Conteo = {};
  for (const c of copias) {
    const sid = c.get('serviceId');
    const porEnlace = ordenesPorPublicId.get(c.id) ?? [];
    if (!idValido(sid) && porEnlace.length > 1) {
      sumar(porTipo, 'sin serviceId y su publicId lo comparten varias órdenes (no da acceso)');
      continue;
    }
    if (!idValido(sid) && porEnlace.length === 1) {
      sumar(porTipo, 'vigente sin serviceId (se llega a la orden por publicId)');
      continue;
    }
    const serviceId = idValido(sid) ? String(sid).trim() : c.id;
    if (!publicIdDe.has(serviceId)) sumar(porTipo, idValido(sid) ? 'huérfana (su orden no existe)' : 'sin serviceId y sin orden por publicId ni por id (no da acceso)');
    else if (publicIdDe.get(serviceId) === c.id || (!publicIdDe.get(serviceId) && serviceId === c.id)) sumar(porTipo, 'vigente (da acceso)');
    else if (serviceId === c.id) sumar(porTipo, 'vieja en el id de la orden (ya no da acceso)');
    else sumar(porTipo, 'duplicada de una orden con otro enlace vigente (ya no da acceso)');
  }
  const out = {
    copiasPorTipo: porTipo,
    publicIdCompartidoPorVariasOrdenes: publicIdCompartido,
    ordenes: { total: totalOrdenes, leidas: ordenes.length },
    copiasPublicas: totalCopias,
    publicIdIgualAlIdDeLaOrden: { ordenes: igual.length, conCopia: igual.filter((o) => hay.has(o.id)).length },
    publicIdDistinto: {
      ordenes: distinto.length,
      conCopiaVigente: distinto.filter((o) => hay.has(String(o.get('publicId')).trim())).length,
      conCopiaViejaEnElIdDeLaOrden: distinto.filter((o) => hay.has(o.id)).length,
      conAmbas: distinto.filter((o) => hay.has(o.id) && hay.has(String(o.get('publicId')).trim())).length,
    },
    sinPublicId: { ordenes: sinPublicId.length, conCopiaEnSuId: sinPublicId.filter((o) => hay.has(o.id)).length },
    publicIdNoValido: publicIdRaro,
  };
  informe.enlaces = out;
  console.log('\n1) Enlaces del portal');
  console.log(`  órdenes: ${out.ordenes.total} (leídas ${out.ordenes.leidas}) · copias públicas: ${out.copiasPublicas}`);
  console.log(`  publicId igual al id de la orden: ${out.publicIdIgualAlIdDeLaOrden.ordenes} (con copia: ${out.publicIdIgualAlIdDeLaOrden.conCopia})`);
  console.log(`  publicId distinto: ${out.publicIdDistinto.ordenes} · con copia vigente: ${out.publicIdDistinto.conCopiaVigente}`);
  console.log(`    con copia VIEJA en publicServices/{id de la orden}: ${out.publicIdDistinto.conCopiaViejaEnElIdDeLaOrden} (con ambas: ${out.publicIdDistinto.conAmbas})`);
  console.log(`  sin publicId: ${out.sinPublicId.ordenes} · con copia en su propio id: ${out.sinPublicId.conCopiaEnSuId}`);
  console.log(`  publicId que no es un id válido: ${out.publicIdNoValido}`);
  console.log(`  publicId compartido por varias órdenes: ${publicIdCompartido}`);
  console.log(`  copias públicas por tipo (${copias.length} leídas):`);
  for (const [k, n] of Object.entries(porTipo).sort((a, b) => b[1] - a[1])) console.log(`    ${k}: ${n}`);
}

const TS_MIN = new Timestamp(-62135596800, 0);

async function fechasDeCita(coleccion: 'appointments' | 'serviceRecords') {
  const col = db.collection(coleccion);
  const total = (await col.count().get()).data().count;
  // Un filtro de rango solo devuelve valores del mismo tipo que el límite: así se cuentan por tipo sin leer documentos.
  const comoTexto = (await col.where('appointmentDateTime', '>=', '').count().get()).data().count;
  const tsQuery = col.where('appointmentDateTime', '>=', TS_MIN);
  const comoTimestamp = (await tsQuery.count().get()).data().count;
  const futurasTimestamp = (await col.where('appointmentDateTime', '>=', Timestamp.now()).count().get()).data().count;
  const porEstado: Conteo = {};
  if (comoTimestamp > 0) {
    for (const d of (await tsQuery.select('status').get()).docs) sumar(porEstado, String(d.get('status') ?? 'sin estado'));
  }
  const out = { total, comoTexto, comoTimestamp, futurasTimestamp, timestampPorEstado: porEstado };
  informe[`fechas_${coleccion}`] = out;
  console.log(`\n2) appointmentDateTime en ${coleccion}: total ${total} · texto ${comoTexto} · Timestamp ${comoTimestamp} (futuras ${futurasTimestamp})`);
  const filas = Object.entries(porEstado).sort((a, b) => b[1] - a[1]);
  for (const [k, n] of filas) console.log(`    Timestamp con estado ${k}: ${n}`);
}

await enlaces();
await fechasDeCita('appointments');
await fechasDeCita('serviceRecords');

mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
const ruta = join(dirInformes, `${NOMBRE}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(ruta, JSON.stringify(informe, null, 2), { mode: 0o600 });
console.log(`\nInforme (solo agregados): ${ruta}`);
console.log('Nada se escribió en Firestore (solo lectura).');
