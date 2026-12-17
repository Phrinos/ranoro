// scripts/seed-workshop-config.ts
// Deja workshopConfig/main con los datos de Durango (D2–D6) y los flags del pivote (D13, D16), y saca del documento
// público los datos del contacto interno (CAT-12) hacia settings/workshopContact. Lo corre el dueño.
//
//   node --env-file=.env.local scripts/seed-workshop-config.ts            simulacro (no escribe nada)
//   node --env-file=.env.local scripts/seed-workshop-config.ts --aplicar  escribe
//   node --env-file=.env.local scripts/seed-workshop-config.ts --revertir informes/<respaldo>.json [--aplicar]
//
// Proyecto: el de .firebaserc. Credenciales: FIREBASE_SERVICE_ACCOUNT_KEY o, sin ella, las de
// `gcloud auth application-default login`. Con FIRESTORE_EMULATOR_HOST y GCLOUD_PROJECT=demo-* va al emulador.
//
// Qué cambia: en la PRIMERA corrida, domicilio, teléfono, WhatsApp, correo, redes y enlace de Maps se reescriben con
// BUSINESS (son del domicilio viejo), salvo un teléfono o WhatsApp ya capturado que no sea de lada 449
// (Aguascalientes). Esa corrida deja la marca `durangoSeedAt`; las siguientes solo llenan lo que falte, para no
// pisar lo que el dueño capture después en Opciones › Mi Taller. Nombre y logo solo se llenan si faltan. Los flags y
// la línea de servicio solo se fijan si el documento aún no los tiene (no apaga lo que el dueño ya encendió).
// El formato del ticket no se toca. Idempotente: la segunda corrida no encuentra nada que cambiar.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  CONTACT_FIELDS,
  WORKSHOP_CONFIG_COLLECTION,
  WORKSHOP_CONFIG_DOC_ID,
  WORKSHOP_CONTACT_COLLECTION,
  WORKSHOP_CONTACT_DOC_ID,
  WORKSHOP_DEFAULTS,
  readOptionalText,
} from '../src/lib/workshop/config.ts';
import { normalizePhone } from '../src/lib/constants/business.ts';
import { guardaDeCarril } from './lib/script-base.ts';

const AUTHOR_UID = 'claudio';
const AUTHOR_NAME = 'Cambios de Claudio';

const OVERWRITE_FIELDS = [
  'phone', 'whatsapp', 'email', 'addressLine1', 'addressLine2', 'cityState', 'googleMapsUrl', 'facebookUrl', 'instagramUrl',
] as const;
const FILL_IF_MISSING_FIELDS = ['name', 'logoUrl'] as const;
const PHONE_FIELDS: ReadonlySet<string> = new Set(['phone', 'whatsapp']);
const SEED_MARKER = 'durangoSeedAt';
const SEED_STAMP = new Date().toISOString();
const OLD_AREA_CODE = '52449';

/** Un número que ya no es el de Aguascalientes lo capturó el dueño para Durango: no se pisa. */
function isCapturedPhone(value: unknown): boolean {
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  const normalized = normalizePhone(value);
  return normalized !== null && !normalized.startsWith(OLD_AREA_CODE);
}

type DocData = Record<string, unknown>;
type Change = { field: string; before: unknown; after: unknown };

function abortar(mensaje: string): never {
  console.error(`seed-workshop-config: ${mensaje}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const APLICAR = args.includes('--aplicar');
const revertirIndex = args.indexOf('--revertir');
const REVERTIR = revertirIndex >= 0 ? args[revertirIndex + 1] : null;
if (revertirIndex >= 0 && !REVERTIR) abortar('--revertir necesita la ruta del respaldo (informes/…-respaldo.json).');
const desconocidos = args.filter((arg, i) => !['--aplicar', '--revertir'].includes(arg) && !(revertirIndex >= 0 && i === revertirIndex + 1));
if (desconocidos.length) abortar(`argumentos desconocidos: ${desconocidos.join(' ')}`);

// ── Destino ───────────────────────────────────────────────────────────────────
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
let projectId: string;
if (emulatorHost) {
  projectId = process.env.GCLOUD_PROJECT ?? '';
  if (!projectId.startsWith('demo-')) abortar(`con FIRESTORE_EMULATOR_HOST, GCLOUD_PROJECT debe empezar con "demo-" (es "${projectId}").`);
  initializeApp({ projectId });
} else {
  guardaDeCarril('seed-workshop-config');
  const firebaserc = JSON.parse(readFileSync('.firebaserc', 'utf8')) as { projects?: { default?: string } };
  projectId = firebaserc.projects?.default ?? '';
  if (!projectId) abortar('.firebaserc no tiene projects.default.');
  const keyText = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (keyText) {
    const key = JSON.parse(keyText) as { project_id?: string };
    if (key.project_id !== projectId) abortar(`la llave es del proyecto "${key.project_id}" y .firebaserc dice "${projectId}".`);
    initializeApp({ credential: cert(key as Parameters<typeof cert>[0]), projectId });
  } else {
    initializeApp({ credential: applicationDefault(), projectId });
  }
}

const db = getFirestore();
const mainRef = db.collection(WORKSHOP_CONFIG_COLLECTION).doc(WORKSHOP_CONFIG_DOC_ID);
const contactRef = db.collection(WORKSHOP_CONTACT_COLLECTION).doc(WORKSHOP_CONTACT_DOC_ID);
const destino = emulatorHost ? `emulador ${emulatorHost}` : 'PRODUCCIÓN';
const modo = REVERTIR ? (APLICAR ? 'REVERTIR (APLICAR)' : 'REVERTIR (SIMULACRO)') : APLICAR ? 'APLICAR' : 'SIMULACRO';
console.log(`${modo} · proyecto ${projectId} · ${destino} · ${WORKSHOP_CONFIG_COLLECTION}/${WORKSHOP_CONFIG_DOC_ID}`);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
mkdirSync('informes', { recursive: true });

// Los datos del contacto son personales: en consola y en el informe solo se dice si están.
const isContactField = (field: string) => (CONTACT_FIELDS as readonly string[]).includes(field);
const show = (field: string, value: unknown) =>
  isContactField(field) ? (value === undefined ? '(ausente)' : '(presente)') : value === undefined ? '(ausente)' : JSON.stringify(value);

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function planChanges(before: DocData): { changes: Change[]; contactToMove: Partial<Record<(typeof CONTACT_FIELDS)[number], string>> } {
  const changes: Change[] = [];
  const firstRun = !readOptionalText(before[SEED_MARKER]);
  for (const field of OVERWRITE_FIELDS) {
    const target = WORKSHOP_DEFAULTS[field];
    if (!(field in before)) {
      changes.push({ field, before: undefined, after: target });
      continue;
    }
    if (!firstRun) continue;
    if (PHONE_FIELDS.has(field) && isCapturedPhone(before[field])) continue;
    if (!same(before[field], target)) changes.push({ field, before: before[field], after: target });
  }
  for (const field of FILL_IF_MISSING_FIELDS) {
    if (!readOptionalText(before[field])) changes.push({ field, before: before[field], after: WORKSHOP_DEFAULTS[field] });
  }
  const features = before.features && typeof before.features === 'object' ? (before.features as DocData) : {};
  for (const flag of ['mecanica', 'facturacion'] as const) {
    if (typeof features[flag] !== 'boolean') {
      changes.push({ field: `features.${flag}`, before: features[flag], after: WORKSHOP_DEFAULTS.features[flag] });
    }
  }
  if (before.serviceLine !== 'bodywork' && before.serviceLine !== 'mechanical') {
    changes.push({ field: 'serviceLine', before: before.serviceLine, after: WORKSHOP_DEFAULTS.serviceLine });
  }
  if (firstRun) changes.push({ field: SEED_MARKER, before: before[SEED_MARKER], after: SEED_STAMP });
  const contactToMove: Partial<Record<(typeof CONTACT_FIELDS)[number], string>> = {};
  for (const field of CONTACT_FIELDS) {
    if (!(field in before)) continue;
    changes.push({ field, before: before[field], after: undefined });
    const value = readOptionalText(before[field]);
    if (value) contactToMove[field] = value;
  }
  return { changes, contactToMove };
}

function writePayload(changes: Change[]): DocData {
  const payload: DocData = {};
  const features: DocData = {};
  for (const { field, after } of changes) {
    if (isContactField(field)) payload[field] = FieldValue.delete();
    else if (field.startsWith('features.')) features[field.slice('features.'.length)] = after;
    else payload[field] = after;
  }
  if (Object.keys(features).length) payload.features = features;
  return { ...payload, updatedAt: new Date().toISOString(), updatedByUid: AUTHOR_UID, updatedByName: AUTHOR_NAME };
}

async function audit(description: string) {
  await db.collection('auditLogs').add({
    actionType: 'Editar',
    description,
    entityType: 'Configuración',
    entityId: `${WORKSHOP_CONFIG_COLLECTION}/${WORKSHOP_CONFIG_DOC_ID}`,
    userId: AUTHOR_UID,
    userName: AUTHOR_NAME,
    createdAt: new Date().toISOString(),
  });
}

// ── Reversa ───────────────────────────────────────────────────────────────────
if (REVERTIR) {
  const backup = JSON.parse(readFileSync(REVERTIR, 'utf8')) as {
    proyecto?: string;
    main?: { exists: boolean; data: DocData | null };
    contact?: { exists: boolean; data: DocData | null } | null;
  };
  if (backup.proyecto !== projectId) abortar(`el respaldo es del proyecto "${backup.proyecto}", no de "${projectId}".`);
  if (!backup.main) abortar('el respaldo no trae el documento principal.');
  console.log(`Restaurar ${WORKSHOP_CONFIG_COLLECTION}/${WORKSHOP_CONFIG_DOC_ID}: ${backup.main.exists ? `${Object.keys(backup.main.data ?? {}).length} campos` : 'no existía (se borra)'}`);
  if (backup.contact) {
    console.log(`Restaurar ${WORKSHOP_CONTACT_COLLECTION}/${WORKSHOP_CONTACT_DOC_ID}: ${backup.contact.exists ? 'como estaba' : 'no existía (se borra)'}`);
  } else {
    console.log(`${WORKSHOP_CONTACT_COLLECTION}/${WORKSHOP_CONTACT_DOC_ID}: el respaldo es de un simulacro y no lo leyó; no se toca.`);
  }
  if (!APLICAR) {
    console.log('Nada se escribió. Repite con --aplicar para restaurar.');
    process.exit(0);
  }
  const batch = db.batch();
  if (backup.main.exists && backup.main.data) batch.set(mainRef, backup.main.data);
  else batch.delete(mainRef);
  if (backup.contact) {
    if (backup.contact.exists && backup.contact.data) batch.set(contactRef, backup.contact.data);
    else batch.delete(contactRef);
  }
  await batch.commit();
  await audit(`Se restauró la configuración del taller desde el respaldo ${REVERTIR}.`);
  console.log('Restaurado.');
  process.exit(0);
}

// ── Plan ──────────────────────────────────────────────────────────────────────
const beforeSnap = await mainRef.get();
const before: DocData = beforeSnap.exists ? (beforeSnap.data() ?? {}) : {};
// En simulacro no se lee settings/*: solo hace falta para escribir (y respaldar) el contacto.
const contactBeforeSnap = APLICAR ? await contactRef.get() : null;
const respaldo = `informes/seed-workshop-config-${stamp}-respaldo.json`;
writeFileSync(
  respaldo,
  JSON.stringify(
    {
      proyecto: projectId,
      fecha: new Date().toISOString(),
      main: { exists: beforeSnap.exists, data: beforeSnap.exists ? before : null },
      contact: contactBeforeSnap ? { exists: contactBeforeSnap.exists, data: contactBeforeSnap.exists ? contactBeforeSnap.data() ?? null : null } : null,
    },
    null,
    2
  )
);

const { changes, contactToMove } = planChanges(before);
console.log(`Documento ${beforeSnap.exists ? `con ${Object.keys(before).length} campos` : 'inexistente (se crea)'} · respaldo en ${respaldo}`);
console.log(`Campos a cambiar: ${changes.length}`);
for (const { field, before: old, after } of changes) {
  console.log(`  ${field}: ${show(field, old)} → ${isContactField(field) ? 'se borra de aquí' : show(field, after)}`);
}
const contactCount = Object.keys(contactToMove).length;
if (contactCount) console.log(`Contacto interno: ${contactCount} campo(s) con dato pasan a ${WORKSHOP_CONTACT_COLLECTION}/${WORKSHOP_CONTACT_DOC_ID} (sin pisar lo que ya tenga).`);

const informe = `informes/seed-workshop-config-${stamp}.json`;
const resumen = {
  aplicado: false,
  proyecto: projectId,
  destino,
  antes: { existe: beforeSnap.exists, campos: Object.keys(before).length },
  cambios: changes.map(({ field, before: old, after }) => ({ field, antes: show(field, old), despues: isContactField(field) ? '(se borra)' : show(field, after) })),
  contactoMovido: contactCount,
  despues: null as null | { campos: number; pendientes: number },
  respaldo,
};

if (!changes.length) {
  console.log('Nada que cambiar: el documento ya está al día.');
  writeFileSync(informe, JSON.stringify(resumen, null, 2));
  process.exit(0);
}

if (!APLICAR) {
  writeFileSync(informe, JSON.stringify(resumen, null, 2));
  console.log(`Nada se escribió. Informe en ${informe}. Repite con --aplicar para escribir.`);
  process.exit(0);
}

// ── Escritura ─────────────────────────────────────────────────────────────────
const batch = db.batch();
batch.set(mainRef, writePayload(changes), { merge: true });
if (contactCount) {
  const existing = contactBeforeSnap?.exists ? contactBeforeSnap.data() ?? {} : {};
  const toWrite: DocData = {};
  for (const [field, value] of Object.entries(contactToMove)) {
    if (!readOptionalText(existing[field])) toWrite[field] = value;
  }
  if (Object.keys(toWrite).length) {
    batch.set(contactRef, { ...toWrite, updatedAt: new Date().toISOString(), updatedByUid: AUTHOR_UID, updatedByName: AUTHOR_NAME }, { merge: true });
  }
}
await batch.commit();
await audit(`Configuración del taller llevada a Durango y flags del pivote (${changes.length} campos; seed-workshop-config).`);

const afterSnap = await mainRef.get();
const after = afterSnap.data() ?? {};
const pendientes = planChanges(after).changes.length;
resumen.aplicado = true;
resumen.despues = { campos: Object.keys(after).length, pendientes };
writeFileSync(informe, JSON.stringify(resumen, null, 2));
console.log(`Escrito. Después: ${Object.keys(after).length} campos, ${pendientes} pendientes. Informe en ${informe}.`);
if (pendientes) abortar('quedaron cambios pendientes tras escribir; revisa el informe.');
