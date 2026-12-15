// scripts/seed-carroceria.ts
// Siembra el catálogo `serviceTypes` con un tipo por cada tratamiento de carrocería de TREATMENTS (src/lib/bodywork.ts;
// plan durango-carroceria, Corte 9, PIVOT-38). En las partidas de carrocería el «tipo de servicio» es la label del
// tratamiento: el tipo debe existir con ese nombre exacto.
//   - Id determinista `carroceria_<treatment.id>`; campos name (la label), description, serviceLine 'bodywork' y
//     treatmentId. Si el tipo ya existe con otro valor en alguno de esos cuatro campos, se actualizan solo esos campos
//     (más updatedAt/updatedByUid/updatedByName); el resto del documento no se toca.
//   - Si OTRO tipo (id distinto) ya se llama igual sin importar mayúsculas ni acentos, el de carrocería no se crea ni se
//     cambia: se reporta y el dueño decide.
//   - Los demás tipos (los de mecánica se conservan, D13) no se tocan: solo se cuentan y se listan sus nombres. Tampoco
//     un `carroceria_*` que ya no corresponde a ningún tratamiento.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño, desde el árbol principal (no desde un carril).
//   node scripts/seed-carroceria.ts                                      → DRY-RUN contra producción (.firebaserc)
//   node scripts/seed-carroceria.ts --aplicar                            → escribe
//   node scripts/seed-carroceria.ts --revertir <respaldo.json> [--aplicar]
//                                                                        → borra lo creado y restaura lo actualizado
//   Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador.
// Credenciales: FIREBASE_SERVICE_ACCOUNT_KEY del entorno o de .env.local, del mismo proyecto que .firebaserc.
// Cada corrida deja en ~/ranoro-informes/ (o RANORO_INFORMES_DIR), fuera del repo, un respaldo (la colección completa
// como estaba, más lo que se crea o se cambia) y un informe con los conteos. Todo va en un solo lote con precondiciones:
// o queda completo o no queda nada. Cada tipo escrito lleva su entrada de auditLogs (entityType 'Tipo de servicio',
// autor claudio / Cambios de Claudio). La reversa solo toca el tipo que sigue exactamente como lo dejó el script.
// Idempotente: la segunda corrida no encuentra nada que cambiar. `serviceTypes` no tiene triggers en functions/.
//
// La planeación es pura y exportada (planServiceTypeSeed, buildSeedWrites) para probarla sin Firestore; importar este
// archivo no inicializa nada: main() solo corre cuando el archivo se ejecuta directo.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldPath, FieldValue, getFirestore, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { TREATMENTS } from '../src/lib/bodywork.ts';

// ── Planeación (pura) ─────────────────────────────────────────────────────────

export const SERVICE_TYPES_COLLECTION = 'serviceTypes';
export const BODYWORK_TYPE_PREFIX = 'carroceria_';
export const SEED_AUTHOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
export const SEED_FIELDS = ['name', 'description', 'serviceLine', 'treatmentId'] as const;
export type SeedField = (typeof SEED_FIELDS)[number];
export type SeedFields = Record<SeedField, string>;

export interface SeedTreatment {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

export interface ExistingServiceType {
  id: string;
  data: Record<string, unknown>;
}

export interface FieldChange {
  field: SeedField;
  before: unknown;
  after: string;
}

export interface NamedType {
  id: string;
  name: string;
}

export interface ServiceTypeSeedPlan {
  creates: { id: string; treatmentId: string; fields: SeedFields }[];
  updates: { id: string; treatmentId: string; changes: FieldChange[] }[];
  unchanged: string[];
  /** Otro tipo ya se llama como el tratamiento: no se crea ni se cambia el de carrocería. */
  conflicts: { treatmentId: string; id: string; label: string; exists: boolean; clashes: NamedType[] }[];
  /** Tipos que no son `carroceria_*` (mecánica y otros): se conservan. */
  others: NamedType[];
  /** `carroceria_*` sin tratamiento en TREATMENTS: no se tocan. */
  orphans: NamedType[];
}

export const bodyworkServiceTypeId = (treatmentId: string) => `${BODYWORK_TYPE_PREFIX}${treatmentId}`;

/** Nombre comparable: sin acentos, sin mayúsculas y con los espacios colapsados. */
export function foldServiceTypeName(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

const nameOf = (data: Record<string, unknown>) => (typeof data.name === 'string' ? data.name : '(sin nombre)');

export function seedFieldsFor(treatment: SeedTreatment): SeedFields {
  return { name: treatment.label, description: treatment.description, serviceLine: 'bodywork', treatmentId: treatment.id };
}

export function planServiceTypeSeed(existing: readonly ExistingServiceType[], treatments: readonly SeedTreatment[]): ServiceTypeSeedPlan {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  for (const t of treatments) {
    const folded = foldServiceTypeName(t.label);
    if (!t.id || !folded) throw new Error(`tratamiento sin id o sin label: ${JSON.stringify(t)}`);
    if (seenIds.has(t.id) || seenNames.has(folded)) throw new Error(`tratamiento repetido: ${t.id} «${t.label}»`);
    seenIds.add(t.id);
    seenNames.add(folded);
  }

  const byId = new Map(existing.map((d) => [d.id, d]));
  const targetIds = new Set(treatments.map((t) => bodyworkServiceTypeId(t.id)));
  // Tipos cuyo nombre no va a cambiar: todos los ajenos y, de los de carrocería, los que quedan en conflicto. Un
  // tratamiento choca si se llamaría igual que uno de ellos; se repite hasta que ningún conflicto nuevo aparece.
  const frozen = existing.filter((d) => !targetIds.has(d.id));
  const clashesByTreatment = new Map<string, ExistingServiceType[]>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const t of treatments) {
      if (clashesByTreatment.has(t.id)) continue;
      const id = bodyworkServiceTypeId(t.id);
      const label = foldServiceTypeName(t.label);
      const clashes = frozen.filter((d) => d.id !== id && foldServiceTypeName(d.data.name) === label);
      if (clashes.length === 0) continue;
      clashesByTreatment.set(t.id, clashes);
      const own = byId.get(id);
      if (own) frozen.push(own);
      changed = true;
    }
  }

  const plan: ServiceTypeSeedPlan = { creates: [], updates: [], unchanged: [], conflicts: [], others: [], orphans: [] };
  for (const t of treatments) {
    const id = bodyworkServiceTypeId(t.id);
    const current = byId.get(id);
    const clashes = clashesByTreatment.get(t.id);
    if (clashes) {
      plan.conflicts.push({ treatmentId: t.id, id, label: t.label, exists: current !== undefined, clashes: clashes.map((d) => ({ id: d.id, name: nameOf(d.data) })) });
      continue;
    }
    const fields = seedFieldsFor(t);
    if (!current) {
      plan.creates.push({ id, treatmentId: t.id, fields });
      continue;
    }
    const changes = SEED_FIELDS.filter((f) => current.data[f] !== fields[f]).map((f) => ({ field: f, before: current.data[f], after: fields[f] }));
    if (changes.length) plan.updates.push({ id, treatmentId: t.id, changes });
    else plan.unchanged.push(id);
  }
  for (const d of existing) {
    if (targetIds.has(d.id)) continue;
    (d.id.startsWith(BODYWORK_TYPE_PREFIX) ? plan.orphans : plan.others).push({ id: d.id, name: nameOf(d.data) });
  }
  return plan;
}

export interface SeedWrites {
  creates: { id: string; data: SeedFields & { createdAt: string; createdByUid: string; createdByName: string } }[];
  updates: { id: string; patch: Record<string, string> }[];
}

/** Lo que se escribe: el alta completa con autoría de creación, o solo los campos que cambian con autoría de edición. */
export function buildSeedWrites(plan: ServiceTypeSeedPlan, nowIso: string): SeedWrites {
  return {
    creates: plan.creates.map(({ id, fields }) => ({
      id,
      data: { ...fields, createdAt: nowIso, createdByUid: SEED_AUTHOR.uid, createdByName: SEED_AUTHOR.name },
    })),
    updates: plan.updates.map(({ id, changes }) => ({
      id,
      patch: {
        ...Object.fromEntries(changes.map((c) => [c.field, c.after])),
        updatedAt: nowIso,
        updatedByUid: SEED_AUTHOR.uid,
        updatedByName: SEED_AUTHOR.name,
      },
    })),
  };
}

// ── Ejecución (solo cuando el archivo se corre directo) ───────────────────────

const NOMBRE = 'seed-carroceria';
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGINA = 1000;
const ENTIDAD = 'Tipo de servicio';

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

interface Contexto {
  db: Firestore;
  destino: string;
  proyecto: string;
  aplicar: boolean;
  guardar: (nombre: string, datos: unknown) => string;
}

interface Respaldo {
  script: string;
  formato: 1;
  estado: 'simulacro' | 'sin-cambios' | 'por-escribir' | 'escrito' | 'fallido';
  destino: string;
  proyecto: string;
  creado: string;
  coleccion: ExistingServiceType[];
  creados: { id: string; escrito: Record<string, unknown> }[];
  actualizados: { id: string; campos: string[]; antes: Record<string, unknown>; despues: Record<string, unknown> }[];
}

const codigo = (e: unknown) => (e as { code?: unknown } | null)?.code;
// NOT_FOUND / ALREADY_EXISTS / FAILED_PRECONDITION: alguien tocó el tipo entre la lectura y la escritura.
const esPrecondicion = (e: unknown) => [5, 6, 9].includes(codigo(e) as number);
const primeraLinea = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0].replace(/\(.*\)/, '').trim() : String(e));

const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])]))
      : v;
const igual = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const valoresDe = (data: Record<string, unknown>, campos: string[]) =>
  Object.fromEntries(campos.filter((c) => Object.hasOwn(data, c)).map((c) => [c, data[c]]));
const mostrar = (v: unknown) => (v === undefined ? '(ausente)' : JSON.stringify(v));

async function leerTodos(db: Firestore): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const out: QueryDocumentSnapshot<DocumentData>[] = [];
  let ultimo: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    let q = db.collection(SERVICE_TYPES_COLLECTION).orderBy(FieldPath.documentId()).limit(PAGINA);
    if (ultimo) q = q.startAfter(ultimo);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.size < PAGINA) return out;
    ultimo = snap.docs[snap.docs.length - 1];
  }
}

// Conteos del servidor, independientes de la lectura del script.
async function contar(db: Firestore) {
  const col = db.collection(SERVICE_TYPES_COLLECTION);
  const finPrefijo = `${BODYWORK_TYPE_PREFIX.slice(0, -1)}${String.fromCharCode(BODYWORK_TYPE_PREFIX.charCodeAt(BODYWORK_TYPE_PREFIX.length - 1) + 1)}`;
  const [total, lineaCarroceria, idsCarroceria] = await Promise.all([
    col.count().get(),
    col.where('serviceLine', '==', 'bodywork').count().get(),
    col.where(FieldPath.documentId(), '>=', BODYWORK_TYPE_PREFIX).where(FieldPath.documentId(), '<', finPrefijo).count().get(),
  ]);
  return { total: total.data().count, serviceLineBodywork: lineaCarroceria.data().count, idsCarroceria: idsCarroceria.data().count };
}

const aExistentes = (docs: QueryDocumentSnapshot<DocumentData>[]): ExistingServiceType[] => docs.map((d) => ({ id: d.id, data: d.data() }));

function imprimirPlan(plan: ServiceTypeSeedPlan) {
  console.log(`Tratamientos en TREATMENTS: ${TREATMENTS.length}`);
  console.log(`  Crear: ${plan.creates.length}`);
  for (const c of plan.creates) console.log(`    ${c.id}: name «${c.fields.name}» · description «${c.fields.description}» · serviceLine bodywork · treatmentId ${c.treatmentId}`);
  console.log(`  Actualizar: ${plan.updates.length}`);
  for (const u of plan.updates) {
    console.log(`    ${u.id}:`);
    for (const ch of u.changes) console.log(`      ${ch.field}: ${mostrar(ch.before)} → ${mostrar(ch.after)}`);
  }
  console.log(`  Ya al día (no se escriben): ${plan.unchanged.length}${plan.unchanged.length ? ` (${plan.unchanged.join(', ')})` : ''}`);
  console.log(`  En conflicto, otro tipo ya se llama igual (no se crean ni se cambian; decide el dueño): ${plan.conflicts.length}`);
  for (const c of plan.conflicts) {
    console.log(`    ${c.id} «${c.label}» (${c.exists ? 'existe' : 'no existe'}) choca con: ${c.clashes.map((x) => `${x.id} «${x.name}»`).join(', ')}`);
  }
  console.log(`  carroceria_* sin tratamiento en TREATMENTS (no se tocan): ${plan.orphans.length}`);
  for (const o of plan.orphans) console.log(`    ${o.id} «${o.name}»`);
  const otros = [...plan.others].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  console.log(`Tipos que no son de carrocería (se conservan; no se tocan): ${otros.length}`);
  for (const o of otros) console.log(`    «${o.name}» (${o.id})`);
}

function auditoria(db: Firestore, actionType: 'Crear' | 'Editar' | 'Eliminar' | 'Restaurar', id: string, description: string) {
  return {
    ref: db.collection('auditLogs').doc(),
    data: {
      actionType,
      description,
      entityType: ENTIDAD,
      entityId: id,
      userId: SEED_AUTHOR.uid,
      userName: SEED_AUTHOR.name,
      userEmail: '',
      createdAt: new Date().toISOString(),
    },
  };
}

async function sembrar(ctx: Contexto) {
  const { db, destino, proyecto, aplicar, guardar } = ctx;
  const antesConteo = await contar(db);
  const docs = await leerTodos(db);
  const porId = new Map(docs.map((d) => [d.id, d]));
  const existentes = aExistentes(docs);
  console.log(`ANTES · serviceTypes (count del servidor): ${antesConteo.total} · con serviceLine 'bodywork': ${antesConteo.serviceLineBodywork} · con id carroceria_*: ${antesConteo.idsCarroceria} · leídos: ${docs.length}`);
  if (docs.length !== antesConteo.total) console.warn(`AVISO: se leyeron ${docs.length} y el servidor cuenta ${antesConteo.total} (alguien escribe en este momento).`);

  const plan = planServiceTypeSeed(existentes, TREATMENTS);
  imprimirPlan(plan);
  const ahora = new Date().toISOString();
  const escrituras = buildSeedWrites(plan, ahora);
  const porEscribir = escrituras.creates.length + escrituras.updates.length;

  const respaldo: Respaldo = {
    script: NOMBRE,
    formato: 1,
    estado: !aplicar ? 'simulacro' : porEscribir ? 'por-escribir' : 'sin-cambios',
    destino,
    proyecto,
    creado: ahora,
    coleccion: existentes,
    creados: escrituras.creates.map((c) => ({ id: c.id, escrito: c.data })),
    actualizados: escrituras.updates.map((u) => {
      const campos = Object.keys(u.patch);
      return { id: u.id, campos, antes: valoresDe(porId.get(u.id)!.data(), campos), despues: u.patch };
    }),
  };
  // Antes de la primera escritura: si el proceso muere a la mitad, la reversa ya tiene con qué.
  const rutaRespaldo = guardar(`${NOMBRE}-respaldo`, respaldo);

  let escritos = 0;
  if (aplicar && porEscribir) {
    const batch = db.batch();
    for (const c of escrituras.creates) {
      batch.create(db.collection(SERVICE_TYPES_COLLECTION).doc(c.id), c.data);
      const a = auditoria(db, 'Crear', c.id, `Creó el tipo de servicio de carrocería «${c.data.name}» (scripts/seed-carroceria.ts).`);
      batch.create(a.ref, a.data);
    }
    for (const u of escrituras.updates) {
      const snap = porId.get(u.id)!;
      batch.update(snap.ref, u.patch, { lastUpdateTime: snap.updateTime });
      const campos = Object.keys(u.patch).filter((k) => (SEED_FIELDS as readonly string[]).includes(k));
      const a = auditoria(db, 'Editar', u.id, `Actualizó el tipo de servicio de carrocería «${u.patch.name ?? snap.get('name')}»: ${campos.join(', ')} (scripts/seed-carroceria.ts).`);
      batch.create(a.ref, a.data);
    }
    try {
      await batch.commit();
      escritos = porEscribir;
      respaldo.estado = 'escrito';
    } catch (e) {
      respaldo.estado = 'fallido';
      process.exitCode = 1;
      console.error(esPrecondicion(e)
        ? `No se escribió nada: un tipo cambió entre la lectura y la escritura (${primeraLinea(e)}). Vuelve a correr el script.`
        : `No se escribió nada: ${primeraLinea(e)}`);
    }
    writeFileSync(rutaRespaldo, JSON.stringify(respaldo, null, 2), { mode: 0o600 });
  }

  const despuesConteo = await contar(db);
  const despuesPlan = planServiceTypeSeed(aExistentes(await leerTodos(db)), TREATMENTS);
  const pendientes = despuesPlan.creates.length + despuesPlan.updates.length;
  console.log(`DESPUÉS (relectura) · serviceTypes: ${despuesConteo.total} · con serviceLine 'bodywork': ${despuesConteo.serviceLineBodywork} · con id carroceria_*: ${despuesConteo.idsCarroceria} · por crear o actualizar: ${pendientes} · en conflicto: ${despuesPlan.conflicts.length}`);
  console.log(`Escritos: ${escritos} tipos (${aplicar ? 'en un solo lote, cada uno con su entrada de auditLogs' : 'simulacro'})`);
  if (aplicar && respaldo.estado === 'escrito' && pendientes > 0) {
    process.exitCode = 1;
    console.error('Quedaron cambios pendientes tras escribir; revisa el informe.');
  }

  const ruta = guardar(NOMBRE, {
    aplicado: aplicar,
    estado: respaldo.estado,
    destino,
    antes: { ...antesConteo, leidos: docs.length },
    plan: {
      crear: plan.creates.map((c) => c.id),
      actualizar: plan.updates.map((u) => ({ id: u.id, cambios: u.changes })),
      alDia: plan.unchanged,
      conflictos: plan.conflicts,
      sinTratamiento: plan.orphans,
      otros: plan.others.length,
    },
    despues: { ...despuesConteo, pendientes, conflictos: despuesPlan.conflicts.length },
    escritos,
    respaldo: rutaRespaldo,
  });
  console.log(`Respaldo (colección previa y lo que ${aplicar ? 'se escribió' : 'se escribiría'}): ${rutaRespaldo}`);
  console.log(`Informe: ${ruta}`);
  if (!aplicar) console.log(porEscribir ? 'Nada se escribió. Repite con --aplicar.' : 'Nada que cambiar.');
  else if (escritos) console.log(`Reversa: node scripts/seed-carroceria.ts --revertir ${rutaRespaldo} --aplicar`);
}

async function revertir(ctx: Contexto, rutaRespaldo: string) {
  const { db, destino, aplicar, guardar } = ctx;
  const r = JSON.parse(readFileSync(rutaRespaldo, 'utf8')) as Partial<Respaldo>;
  if (r.script !== NOMBRE || !Array.isArray(r.creados) || !Array.isArray(r.actualizados)) abortar('ese archivo no es un respaldo de seed-carroceria');
  if (r.destino !== destino) abortar(`el respaldo es de "${String(r.destino)}" y este destino es "${destino}"`);
  if (r.estado === 'simulacro') abortar('ese respaldo es de un simulacro: no se escribió nada, no hay qué revertir');

  const antesConteo = await contar(db);
  console.log(`ANTES · serviceTypes: ${antesConteo.total} · con serviceLine 'bodywork': ${antesConteo.serviceLineBodywork} · con id carroceria_*: ${antesConteo.idsCarroceria}`);
  const col = db.collection(SERVICE_TYPES_COLLECTION);
  const batch = db.batch();
  const borrar: string[] = [];
  const restaurar: string[] = [];
  const yaEstaban: string[] = [];
  const cambiaronDespues: string[] = [];
  const noExisten: string[] = [];

  for (const c of r.creados) {
    const snap = await col.doc(c.id).get();
    if (!snap.exists) { noExisten.push(c.id); continue; }
    // Solo se borra el tipo que sigue exactamente como lo creó el script: una edición posterior manda.
    if (!igual(snap.data(), c.escrito)) { cambiaronDespues.push(c.id); continue; }
    borrar.push(c.id);
    batch.delete(snap.ref, { lastUpdateTime: snap.updateTime! });
    const a = auditoria(db, 'Eliminar', c.id, `Revirtió el alta del tipo de servicio de carrocería «${String(c.escrito.name)}» (scripts/seed-carroceria.ts --revertir).`);
    batch.create(a.ref, a.data);
  }
  for (const u of r.actualizados) {
    const snap = await col.doc(u.id).get();
    if (!snap.exists) { noExisten.push(u.id); continue; }
    const actual = valoresDe(snap.data()!, u.campos);
    if (igual(actual, u.antes)) { yaEstaban.push(u.id); continue; }
    if (!igual(actual, u.despues)) { cambiaronDespues.push(u.id); continue; }
    restaurar.push(u.id);
    const patch = Object.fromEntries(u.campos.map((c) => [c, Object.hasOwn(u.antes, c) ? u.antes[c] : FieldValue.delete()]));
    batch.update(snap.ref, patch, { lastUpdateTime: snap.updateTime! });
    const a = auditoria(db, 'Restaurar', u.id, `Revirtió la actualización del tipo de servicio de carrocería (${u.campos.join(', ')}) (scripts/seed-carroceria.ts --revertir).`);
    batch.create(a.ref, a.data);
  }

  let aplicado = false;
  if (aplicar && borrar.length + restaurar.length > 0) {
    try {
      await batch.commit();
      aplicado = true;
    } catch (e) {
      process.exitCode = 1;
      console.error(esPrecondicion(e)
        ? `No se revirtió nada: un tipo cambió entre la lectura y la escritura (${primeraLinea(e)}). Vuelve a correr la reversa.`
        : `No se revirtió nada: ${primeraLinea(e)}`);
    }
  }
  const lista = (ids: string[]) => `${ids.length}${ids.length ? ` (${ids.join(', ')})` : ''}`;
  console.log(`${aplicado ? 'Borrados' : 'Se borrarían'} (creados por el script, sin cambios desde entonces): ${lista(borrar)}`);
  console.log(`${aplicado ? 'Restaurados' : 'Se restaurarían'} (actualizados por el script, sin cambios desde entonces): ${lista(restaurar)}`);
  console.log(`Ya estaban como antes: ${lista(yaEstaban)} · cambiaron después y no se tocan: ${lista(cambiaronDespues)} · ya no existen: ${lista(noExisten)}`);
  const despuesConteo = await contar(db);
  console.log(`DESPUÉS · serviceTypes: ${despuesConteo.total} · con serviceLine 'bodywork': ${despuesConteo.serviceLineBodywork} · con id carroceria_*: ${despuesConteo.idsCarroceria}`);
  const ruta = guardar(`${NOMBRE}-revertir`, {
    aplicado,
    destino,
    respaldo: rutaRespaldo,
    antes: antesConteo,
    despues: despuesConteo,
    borrados: aplicado ? borrar : [],
    restaurados: aplicado ? restaurar : [],
    yaEstaban,
    cambiaronDespues,
    noExisten,
  });
  console.log(`Informe: ${ruta}`);
  if (!aplicar) console.log('Nada se escribió. Repite con --aplicar.');
}

async function main() {
  const { banderas, valores } = leerArgs(['--aplicar'], ['--revertir']);
  const aplicar = banderas.has('--aplicar');
  const rutaRevertir = valores.get('--revertir') ?? null;

  const dirInformes = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
  if (dirInformes === RAIZ || dirInformes.startsWith(RAIZ + sep)) abortar(`los respaldos no van dentro del repo (${dirInformes})`);
  const sello = new Date().toISOString().replace(/[:.]/g, '-');
  const guardar = (nombre: string, datos: unknown): string => {
    mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
    const ruta = join(dirInformes, `${nombre}-${sello}.json`);
    writeFileSync(ruta, JSON.stringify(datos, null, 2), { mode: 0o600 });
    chmodSync(ruta, 0o600);
    return ruta;
  };

  const { db, destino, proyecto } = iniciar();
  console.log(`${aplicar ? 'APLICAR' : 'DRY-RUN'} · ${rutaRevertir ? 'revertir' : 'sembrar tipos de servicio de carrocería'} · ${destino}`);
  const ctx: Contexto = { db, destino, proyecto, aplicar, guardar };
  if (rutaRevertir) await revertir(ctx, rutaRevertir);
  else await sembrar(ctx);
}

function esEntrada(): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esEntrada()) await main();
