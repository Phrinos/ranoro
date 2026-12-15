// Escrituras de órdenes que el cliente no puede hacer: el folio consecutivo (system/* no lo escribe nadie más que el
// servidor) y el guardado del Técnico (las reglas no le dejan escribir publicServices). Reciben el Firestore del Admin
// SDK para poder probarse contra el emulador (tests/emulator/service-orders.test.ts); las Server Actions de
// src/app/(app)/servicios/actions.ts autentican y las llaman.
import 'server-only';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { serviceLineOf } from '@/lib/bodywork';
import { bodyworkWriteExtras, isStageId } from '@/lib/bodywork-order';
import { cleanObjectForFirestore } from '@/lib/forms';
import { PERMISSION_GROUPS } from '@/lib/permissions';
import { PUBLIC_MECHANICAL_FIELDS, PUBLIC_ORDER_FIELDS, stalePublicFields, toPublicServiceData } from '@/lib/public-service';
import { formatServiceFolio } from '@/lib/service-folio';
import { TECHNICIAN_FIELDS } from '@/lib/service-permissions';
import {
  ServiceStateError,
  baseAfterWrite,
  isFinalStatus,
  planServiceWrite,
  recordToPayload,
  type PlannedField,
  type SaveMode,
  type ServicePayload,
  type ServiceWritePlan,
} from '@/lib/service-record';

export const SERVICE_FOLIO_COUNTER_PATH = 'system/serviceFolioCounter';

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Asigna el folio RNR consecutivo (D27, SRV-16), en una transacción con el contador. Idempotente: si la orden ya tiene
 * folio lo devuelve, y un folio existente nunca se cambia. Numera las órdenes nuevas (marca `folioPending`, la pone
 * saveService al crear) y las abiertas que nunca tuvieron folio: su ticket tiene que poder buscarse en /facturar. Una
 * orden entregada o cancelada sin folio devuelve null y no se toca.
 */
export async function assignServiceFolio(db: Firestore, serviceId: string): Promise<string | null> {
  const orderRef = db.collection('serviceRecords').doc(serviceId);
  const counterRef = db.doc(SERVICE_FOLIO_COUNTER_PATH);
  return db.runTransaction(async (tx) => {
    const order = await tx.get(orderRef);
    if (!order.exists) throw new Error('La orden no existe.');
    const data = order.data() ?? {};
    if (isNonEmptyString(data.folio)) {
      if (data.folioPending === true) tx.update(orderRef, { folioPending: FieldValue.delete() });
      return data.folio.trim();
    }
    if (data.folioPending !== true && isFinalStatus(data.status)) return null;

    const counter = await tx.get(counterRef);
    const publicRef = db.collection('publicServices').doc(isNonEmptyString(data.publicId) ? data.publicId : serviceId);
    const publicSnap = await tx.get(publicRef);
    const next = (Number(counter.get('last')) || 0) + 1;
    const folio = formatServiceFolio(next);

    tx.set(counterRef, { last: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.update(orderRef, { folio, folioPending: FieldValue.delete(), folioAssignedAt: new Date().toISOString() });
    if (publicSnap.exists) tx.set(publicRef, { folio }, { merge: true });
    return folio;
  });
}

// ── Permisos del rol, leídos en el servidor ──────────────────────────────────

const LABEL_TO_ID = new Map(PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => [p.label, p.id] as const)));
const fold = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** ¿El rol (appRoles, por nombre sin acentos) tiene el permiso? Los permisos guardados como etiqueta también cuentan. */
export async function roleHasPermission(db: Firestore, role: string, permission: string): Promise<boolean> {
  if (role === 'Superadministrador') return true;
  const roles = await db.collection('appRoles').get();
  const match = roles.docs.find((d) => fold(d.get('name')) === fold(role));
  const list: unknown[] = Array.isArray(match?.get('permissions')) ? match!.get('permissions') : [];
  return list.some((p) => p === permission || (typeof p === 'string' && LABEL_TO_ID.get(p) === permission));
}

// ── Guardado del Técnico ─────────────────────────────────────────────────────

export interface TechnicianSaveInput {
  serviceId: string;
  /** `toServicePayload` del formulario, ya en JSON (fechas ISO). */
  local: ServicePayload;
  base: ServicePayload | null;
  mode: SaveMode;
}

/** Igual que SaveServiceResult, pero en JSON plano: sale de una Server Action. */
export interface TechnicianSaveResult {
  record: Record<string, unknown> & { id: string };
  synced: Record<string, unknown>;
  base: ServicePayload;
  plan: ServiceWritePlan;
  created: false;
}

const TECH_SET: ReadonlySet<string> = new Set(TECHNICIAN_FIELDS);
const PUBLISHED_FIELDS: ReadonlySet<string> = new Set([...PUBLIC_ORDER_FIELDS, ...PUBLIC_MECHANICAL_FIELDS]);

/** Timestamps y fechas del Admin SDK → ISO, para que el resultado cruce la frontera de la Server Action. */
export function toPlain(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toPlain);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = toPlain(v);
    return out;
  }
  return value;
}

/**
 * La misma fusión de tres vías que saveService (Corte 3), pero en el servidor y con la lista blanca del Técnico
 * (SRV-V02, SRV-17): de lo que cambió solo escribe TECHNICIAN_FIELDS; lo demás no se guarda, se trae lo del servidor y
 * vuelve en `plan.locked` para avisarle. No toca dinero, estado ni partidas, ni una orden ya entregada o cancelada.
 */
export async function saveServiceAsTechnician(
  db: Firestore,
  actor: { uid: string },
  input: TechnicianSaveInput,
): Promise<TechnicianSaveResult> {
  const orderRef = db.collection('serviceRecords').doc(input.serviceId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) throw new ServiceStateError('La orden ya no existe.');
    const remoteRaw = (snap.data() ?? {}) as Record<string, unknown>;
    if (isFinalStatus(remoteRaw.status)) throw new ServiceStateError('La orden ya está cerrada: ya no se modifica.');

    const remote = recordToPayload(remoteRaw);
    const plan = planServiceWrite({ base: input.base, local: input.local, remote, mode: input.mode });
    const locked: PlannedField[] = [];
    const lock = (f: PlannedField) => {
      if (!locked.includes(f)) locked.push(f);
      if (!plan.pulls.includes(f)) plan.pulls.push(f);
    };
    for (const f of Object.keys(plan.writes) as PlannedField[]) {
      if (TECH_SET.has(f)) continue;
      delete plan.writes[f];
      lock(f);
    }
    plan.conflicts = plan.conflicts.filter((f) => (TECH_SET.has(f) ? true : (lock(f), false)));
    plan.deferred = plan.deferred.filter((f) => (TECH_SET.has(f) ? true : (lock(f), false)));
    if (locked.length) plan.locked = locked;

    const writes: Record<string, unknown> = { ...plan.writes };
    if (writes.bodyworkStage !== undefined && (serviceLineOf(remoteRaw) !== 'bodywork' || !isStageId(writes.bodyworkStage))) {
      throw new ServiceStateError('Etapa no válida para esta orden.');
    }
    const technicianId = writes.technicianId;
    const techSnap = isNonEmptyString(technicianId) ? await tx.get(db.collection('users').doc(technicianId)) : null;
    const publicRef = db.collection('publicServices').doc(isNonEmptyString(remoteRaw.publicId) ? remoteRaw.publicId : input.serviceId);
    const publicSnap = await tx.get(publicRef);
    const actorSnap = writes.bodyworkStage !== undefined ? await tx.get(db.collection('users').doc(actor.uid)) : null;

    const derived: Record<string, unknown> = {};
    if (technicianId !== undefined) {
      derived.technicianName = techSnap?.exists ? String(techSnap.get('name') ?? '') : '';
      derived.technicianSignatureDataUrl = techSnap?.exists ? (techSnap.get('signatureDataUrl') ?? null) : null;
    }
    // El cambio de etapa queda en `stageLog` con su nombre (Corte 9). Solo se le pasa la etapa: el Técnico no cambia el
    // estado, así que nunca fija ni mueve la fecha compromiso.
    if (actorSnap) {
      const name = actorSnap.exists ? String(actorSnap.get('name') ?? '') : '';
      Object.assign(derived, bodyworkWriteExtras({
        remote: remoteRaw,
        writes: { bodyworkStage: writes.bodyworkStage },
        actor: { id: actor.uid, name },
        now: new Date(),
      }));
    }

    if (Object.keys(writes).length > 0) {
      tx.update(orderRef, cleanObjectForFirestore({
        ...writes,
        ...derived,
        updatedAt: FieldValue.serverTimestamp(),
        lastTechnicianUpdateByUid: actor.uid,
      }));
      if (publicSnap.exists) {
        // Etapa, subestado y fotos llegan al portal con la lista blanca (Corte 12); lo que se vació o ya no va, se borra.
        const order = { ...remoteRaw, ...writes, ...derived, id: input.serviceId };
        const publicData: Record<string, unknown> = { ...toPublicServiceData(order), updatedAt: FieldValue.serverTimestamp() };
        for (const [field, value] of Object.entries(writes)) {
          if (field in publicData || !PUBLISHED_FIELDS.has(field)) continue;
          if (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) publicData[field] = FieldValue.delete();
        }
        for (const field of stalePublicFields(publicSnap.data(), order)) publicData[field] = FieldValue.delete();
        tx.set(publicRef, cleanObjectForFirestore(publicData), { merge: true });
      }
    }

    const synced = toPlain({ ...remoteRaw, ...writes, ...derived, id: input.serviceId }) as Record<string, unknown> & { id: string };
    const base = baseAfterWrite({ base: input.base, remote, plan, synced });
    return { record: synced, synced, base, plan, created: false as const };
  });
}
