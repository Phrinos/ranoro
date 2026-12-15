// src/lib/workshop/client.ts
// Acceso de cliente a la configuración del taller: workshopConfig/main (pública) y settings/workshopContact (interna).
// Una sola lectura por sesión, compartida por todos los componentes (useWorkshopConfig); guardar la refresca.

import { deleteField, doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebaseClient';
import { logAudit } from '@/lib/services/admin.service';
import {
  CONTACT_FIELDS,
  PROFILE_FIELDS,
  TICKET_FIELDS,
  WORKSHOP_CONFIG_COLLECTION,
  WORKSHOP_CONFIG_DOC_ID,
  WORKSHOP_CONTACT_COLLECTION,
  WORKSHOP_CONTACT_DOC_ID,
  WORKSHOP_DEFAULTS,
  mergeWorkshopConfig,
  mergeWorkshopContact,
  normalizeClosedDates,
  readOptionalText,
  type TicketLayout,
  type WorkshopConfig,
  type WorkshopContact,
  type WorkshopFeatures,
  type WorkshopProfile,
} from './config';

export type WorkshopConfigStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface WorkshopConfigState {
  config: WorkshopConfig;
  status: WorkshopConfigStatus;
}

export interface WorkshopActor {
  id: string;
  name: string;
}

const CACHE_TTL_MS = 5 * 60_000;
const SERVER_STATE: WorkshopConfigState = { config: WORKSHOP_DEFAULTS, status: 'idle' };

let state: WorkshopConfigState = SERVER_STATE;
let loadedAt = 0;
let loadSeq = 0;
let inflight: Promise<WorkshopConfig> | null = null;
const listeners = new Set<() => void>();

function setState(next: WorkshopConfigState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function subscribeWorkshopConfig(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWorkshopConfigState(): WorkshopConfigState {
  return state;
}

export function getServerWorkshopConfigState(): WorkshopConfigState {
  return SERVER_STATE;
}

const configRef = () => doc(db, WORKSHOP_CONFIG_COLLECTION, WORKSHOP_CONFIG_DOC_ID);
const contactRef = () => doc(db, WORKSHOP_CONTACT_COLLECTION, WORKSHOP_CONTACT_DOC_ID);

/**
 * Lee workshopConfig/main del servidor, sin caché, y avisa a los suscriptores. Rechaza si la lectura falla: es la que
 * usa quien va a editar (Opciones), que no debe llenar el formulario con datos viejos ni con los de respaldo.
 * Si hay lecturas encimadas, solo la última actualiza el estado.
 */
export function fetchWorkshopConfig(): Promise<WorkshopConfig> {
  const seq = ++loadSeq;
  if (state.status !== 'ready') setState({ config: state.config, status: 'loading' });
  const request = getDoc(configRef())
    .then((snap) => {
      const config = mergeWorkshopConfig(snap.exists() ? snap.data() : undefined);
      if (seq === loadSeq) {
        loadedAt = Date.now();
        setState({ config, status: 'ready' });
      }
      return config;
    })
    .catch((error: unknown) => {
      console.error('No se pudo leer la configuración del taller:', error instanceof Error ? error.message : String(error));
      if (seq === loadSeq && state.status !== 'ready') setState({ config: state.config, status: 'error' });
      throw error;
    });
  const settled = request.catch(() => state.config);
  inflight = settled;
  void settled.finally(() => {
    if (inflight === settled) inflight = null;
  });
  return request;
}

/**
 * Lectura para mostrar (ticket, hoja, portal): una por sesión, con caché de 5 min. Nunca rechaza: si falla se quedan
 * los valores de BUSINESS con status 'error'.
 */
export function loadWorkshopConfig(options: { force?: boolean } = {}): Promise<WorkshopConfig> {
  const fresh = loadedAt > 0 && Date.now() - loadedAt < CACHE_TTL_MS;
  if (!options.force && fresh) return Promise.resolve(state.config);
  if (!options.force && inflight) return inflight;
  return fetchWorkshopConfig().catch(() => state.config);
}

/** Tras guardar: relee del servidor y, si esa lectura falla, deja en el estado lo que se acaba de escribir. */
async function refreshAfterSave(written: WorkshopConfig): Promise<WorkshopConfig> {
  try {
    return await fetchWorkshopConfig();
  } catch {
    setState({ config: written, status: 'ready' });
    return written;
  }
}

function auditFields(actor: WorkshopActor) {
  return { updatedAt: new Date().toISOString(), updatedByUid: actor.id, updatedByName: actor.name };
}

// workshopConfig/main es de lectura pública: quién guardó queda en auditLogs, no en el documento.
function publicAuditFields() {
  return { updatedAt: new Date().toISOString(), updatedByUid: deleteField(), updatedByName: deleteField() };
}

/** Contacto que todavía viva en el documento público (antes del seed), o null si no hay. */
async function readLegacyContact(): Promise<WorkshopContact | null> {
  const snap = await getDoc(configRef());
  const data = snap.exists() ? snap.data() : undefined;
  if (!data || !CONTACT_FIELDS.some((key) => readOptionalText(data[key]))) return null;
  return mergeWorkshopContact(data);
}

function describeFeature(label: string, before: boolean, after: boolean): string | null {
  if (before === after) return null;
  return `${label}: ${before ? 'encendida' : 'apagada'} → ${after ? 'encendida' : 'apagada'}`;
}

const PROFILE_FIELD_LABELS: Record<(typeof PROFILE_FIELDS)[number], string> = {
  name: 'nombre',
  logoUrl: 'logo',
  phone: 'teléfono',
  whatsapp: 'WhatsApp',
  email: 'correo',
  addressLine1: 'calle',
  addressLine2: 'colonia y C.P.',
  cityState: 'ciudad y estado',
  googleMapsUrl: 'Google Maps',
  facebookUrl: 'Facebook',
  instagramUrl: 'Instagram',
};

/** Guarda el perfil y los flags. También retira de este documento público los datos del contacto interno. */
export async function saveWorkshopProfile(
  profile: WorkshopProfile,
  features: WorkshopFeatures,
  actor: WorkshopActor
): Promise<WorkshopConfig> {
  const previous = state.config;
  // Antes de borrar el contacto del documento público, se muda a settings si allá aún no hay nada (CAT-12).
  const contactSnap = await getDoc(contactRef());
  if (!contactSnap.exists()) {
    const legacy = await readLegacyContact();
    if (legacy) await saveWorkshopContact(legacy, actor);
  }
  const payload: Record<string, unknown> = { features, ...publicAuditFields() };
  for (const key of PROFILE_FIELDS) payload[key] = profile[key];
  for (const key of CONTACT_FIELDS) payload[key] = deleteField();
  await setDoc(configRef(), payload, { merge: true });

  const changedFields = PROFILE_FIELDS.filter((key) => previous[key] !== profile[key]).map((key) => PROFILE_FIELD_LABELS[key]);
  const changes = [
    changedFields.length ? `campos: ${changedFields.join(', ')}` : null,
    describeFeature('Mecánica', previous.features.mecanica, features.mecanica),
    describeFeature('Facturación', previous.features.facturacion, features.facturacion),
  ].filter(Boolean);
  await logAudit(
    'Editar',
    `Se actualizó el perfil del taller${changes.length ? ` (${changes.join('; ')})` : ''}.`,
    { entityType: 'Configuración', entityId: `${WORKSHOP_CONFIG_COLLECTION}/${WORKSHOP_CONFIG_DOC_ID}`, userId: actor.id, userName: actor.name }
  );
  return refreshAfterSave({ ...previous, ...profile, features });
}

export async function saveTicketLayout(layout: TicketLayout, actor: WorkshopActor): Promise<WorkshopConfig> {
  const previous = state.config;
  const payload: Record<string, unknown> = { ...publicAuditFields() };
  for (const key of TICKET_FIELDS) payload[key] = layout[key];
  await setDoc(configRef(), payload, { merge: true });
  await logAudit('Editar', 'Se actualizó el formato del ticket.', {
    entityType: 'Configuración',
    entityId: `${WORKSHOP_CONFIG_COLLECTION}/${WORKSHOP_CONFIG_DOC_ID}`,
    userId: actor.id,
    userName: actor.name,
  });
  return refreshAfterSave({ ...previous, ...layout });
}

/** Días de cierre del taller (D8): los descuenta la fecha compromiso de las órdenes que ingresen al taller después. */
export async function saveWorkshopClosures(dates: readonly string[], actor: WorkshopActor): Promise<WorkshopConfig> {
  const previous = state.config;
  const closedDates = normalizeClosedDates([...dates]);
  await setDoc(configRef(), { closedDates, ...publicAuditFields() }, { merge: true });
  const added = closedDates.filter((d) => !previous.closedDates.includes(d));
  const removed = previous.closedDates.filter((d) => !closedDates.includes(d));
  const changes = [added.length ? `agregó ${added.join(', ')}` : null, removed.length ? `quitó ${removed.join(', ')}` : null].filter(Boolean);
  await logAudit('Editar', `Se actualizaron los días de cierre del taller${changes.length ? ` (${changes.join('; ')})` : ''}.`, {
    entityType: 'Configuración',
    entityId: `${WORKSHOP_CONFIG_COLLECTION}/${WORKSHOP_CONFIG_DOC_ID}`,
    userId: actor.id,
    userName: actor.name,
  });
  return refreshAfterSave({ ...previous, closedDates });
}

/** Contacto interno. Si settings/workshopContact aún no existe, muestra el que quede en el documento público. */
export async function getWorkshopContact(): Promise<WorkshopContact> {
  const snap = await getDoc(contactRef());
  if (snap.exists()) return mergeWorkshopContact(snap.data());
  return (await readLegacyContact()) ?? mergeWorkshopContact(undefined);
}

export async function saveWorkshopContact(contact: WorkshopContact, actor: WorkshopActor): Promise<void> {
  const payload: Record<string, unknown> = { ...auditFields(actor) };
  for (const key of CONTACT_FIELDS) payload[key] = contact[key];
  await setDoc(contactRef(), payload, { merge: true });
  await logAudit('Editar', 'Se actualizó el contacto interno del taller.', {
    entityType: 'Configuración',
    entityId: `${WORKSHOP_CONTACT_COLLECTION}/${WORKSHOP_CONTACT_DOC_ID}`,
    userId: actor.id,
    userName: actor.name,
  });
}
