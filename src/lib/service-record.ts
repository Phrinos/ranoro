// Integridad del editor de órdenes: cómo entra un documento de `serviceRecords` al formulario (hidratar) y qué sale del
// formulario hacia Firestore (lista blanca), decidido campo por campo contra lo que hay en el servidor para no pisar lo
// que escribieron el portal, la caja u otro usuario. Funciones puras: las usa `serviceService.saveService` y las prueba
// tests/unit/service-record.test.ts.
import type { User } from '@/types';
import type { ServiceFormValues, ServiceItem } from '@/schemas/service-form';
import { bodyworkTransitionError } from './bodywork-flow';

type AnyRecord = Record<string, unknown>;
type SupplyItem = NonNullable<ServiceItem['suppliesUsed']>[number];

/**
 * Datos que se capturan en el editor: el autoguardado y el guardado explícito los escriben si cambiaron. Las firmas van
 * aquí (no esperan a «Guardar»): una firma capturada no debe perderse al salir de la página; la fusión de tres vías ya
 * impide pisar la que deje el cliente en el portal, y nunca se escriben vacías.
 */
export const EDITOR_FIELDS = [
  'vehicleId',
  'mileage',
  'serviceAdvisorId',
  'technicianId',
  'serviceItems',
  'totalCost',
  'notes',
  'privateNotes',
  'customerComplaints',
  'recommendations',
  'subStatus',
  'photoReports',
  'safetyInspection',
  'fuelLevel',
  'vehicleConditions',
  'customerItems',
  'nextServiceInfo',
  'customerSignatureReception',
  'customerSignatureDelivery',
  // Carrocería (Corte 9). La bitácora de etapas (`stageLog`) y la fecha compromiso no salen del formulario: las
  // escribe el guardado (saveService) al ver el cambio, con quién y cuándo.
  'serviceLine',
  'bodyworkStage',
] as const;

/**
 * Movimientos del flujo de la orden (estado, cita, recepción), que también mueven el portal y la caja: el autoguardado
 * nunca los escribe; el guardado explícito, solo si el usuario los cambió y nadie más los movió desde que abrió la orden.
 */
export const INTENT_FIELDS = ['status', 'appointmentDateTime', 'receptionDateTime'] as const;

/** Solo se escriben al crear la orden: el editor no los cambia y a una orden vieja no se le inventan. */
export const CREATE_ONLY_FIELDS = ['serviceDate'] as const;

export type EditorField = (typeof EDITOR_FIELDS)[number];
export type IntentField = (typeof INTENT_FIELDS)[number];
export type PlannedField = EditorField | IntentField | (typeof CREATE_ONLY_FIELDS)[number];
export type ServicePayload = Partial<Record<PlannedField, unknown>>;
export type SaveMode = 'autosave' | 'explicit';

/** Se recalculan de vehicles/users al guardar; nunca se toman del formulario. */
export const DERIVED_FIELDS = [
  'vehicleIdentifier',
  'customerName',
  'customerPhone',
  'serviceAdvisorName',
  'serviceAdvisorSignatureDataUrl',
  'technicianName',
  'technicianSignatureDataUrl',
] as const;

const NEVER_EMPTY_FIELDS: ReadonlySet<PlannedField> = new Set<PlannedField>([
  'status',
  'customerSignatureReception',
  'customerSignatureDelivery',
]);

export const FIELD_LABELS: Record<PlannedField, string> = {
  vehicleId: 'vehículo',
  serviceDate: 'fecha de la orden',
  mileage: 'kilometraje',
  serviceAdvisorId: 'asesor',
  technicianId: 'técnico',
  serviceItems: 'trabajos',
  totalCost: 'total',
  notes: 'notas',
  privateNotes: 'notas internas',
  customerComplaints: 'falla reportada',
  recommendations: 'recomendaciones',
  subStatus: 'subestado',
  photoReports: 'fotos',
  safetyInspection: 'revisión de seguridad',
  fuelLevel: 'combustible',
  vehicleConditions: 'condiciones del vehículo',
  customerItems: 'pertenencias',
  nextServiceInfo: 'próximo servicio',
  status: 'estado',
  appointmentDateTime: 'cita',
  receptionDateTime: 'fecha de recepción',
  customerSignatureReception: 'firma de recepción',
  customerSignatureDelivery: 'firma de entrega',
  serviceLine: 'línea de servicio',
  bodyworkStage: 'etapa',
};

// ── Valores ────────────────────────────────────────────────────────────────────

function isPlainObject(v: unknown): v is AnyRecord {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);
}

function nonEmptyString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v);
}

const roundMoney = (n: number) => Math.round(n * 100) / 100;

function toMoney(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const n = Number(v.replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/** Date, ISO, milisegundos o Timestamp de Firestore (con toDate o seconds) → Date; lo demás → undefined. */
export function toDateValue(v: unknown): Date | undefined {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v;
  if (typeof v === 'string' || typeof v === 'number') {
    if (v === '') return undefined;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  if (isPlainObject(v)) {
    if (typeof v.toDate === 'function') return toDateValue((v.toDate as () => unknown)());
    if (typeof v.seconds === 'number') {
      const nanos = typeof v.nanoseconds === 'number' ? v.nanoseconds : 0;
      return new Date(v.seconds * 1000 + Math.floor(nanos / 1e6));
    }
  }
  return undefined;
}

function toIso(v: unknown): string | undefined {
  return toDateValue(v)?.toISOString();
}

/**
 * Forma comparable: '' y null valen lo mismo que ausente, arreglos u objetos vacíos también, las fechas y Timestamps
 * van como ISO y las llaves se ordenan. Solo sirve para comparar, nunca para escribir.
 */
function canonical(v: unknown): unknown {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'string') return v === '' ? undefined : v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (v instanceof Date) return toIso(v);
  if (Array.isArray(v)) return v.length ? v.map((x) => canonical(x) ?? null) : undefined;
  if (isPlainObject(v)) {
    if (typeof v.toDate === 'function' || (typeof v.seconds === 'number' && typeof v.nanoseconds === 'number')) {
      return toIso(v);
    }
    const out: AnyRecord = {};
    for (const key of Object.keys(v).sort()) {
      const c = canonical(v[key]);
      if (c !== undefined) out[key] = c;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return v;
}

export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function isEmptyValue(v: unknown): boolean {
  return canonical(v) === undefined;
}

// ── Hidratar (documento → formulario) ─────────────────────────────────────────

/**
 * Forma vigente: `name` = tipo de servicio, `itemName` = descripción. Las partidas legacy traen el tipo en
 * `serviceType` y la descripción en `name`; se convierten aquí una sola vez y `serviceType` se descarta. Si la partida
 * ya tiene `itemName`, la guardó el editor nuevo y su `name` es el tipo vigente: un `serviceType` que quedó colgado de
 * antes no lo pisa.
 */
export function hydrateServiceItems(items: unknown): ServiceItem[] {
  if (!Array.isArray(items)) return [];
  return items.filter(isPlainObject).map((raw): ServiceItem => {
    const { serviceType, ...item } = raw;
    const supplies = Array.isArray(item.suppliesUsed) ? item.suppliesUsed : [];
    const description = nonEmptyString(item.itemName);
    // Partidas legacy guardaban el precio en `price` (154 en producción el 15-dic-2026); un sellingPrice vacío tampoco
    // es un precio: si se tomara como 0, la corrección del total borraría el importe real.
    const price = isEmptyValue(item.sellingPrice) ? item.price : item.sellingPrice;
    // Una pieza de carrocería nunca es legacy: su `name` es el tratamiento y la descripción vacía sigue vacía.
    const bodywork = nonEmptyString(item.treatment) !== undefined || nonEmptyString(item.panel) !== undefined;
    return {
      ...item,
      name: description || bodywork
        ? nonEmptyString(item.name) ?? asString(serviceType)
        : nonEmptyString(serviceType) ?? asString(item.name),
      itemName: description ?? (bodywork ? '' : asString(item.name)),
      sellingPrice: toMoney(price),
      suppliesUsed: supplies.filter(isPlainObject).map(
        (s): SupplyItem => ({
          ...s,
          supplyName: asString(s.supplyName),
          quantity: toMoney(s.quantity),
          unitPrice: toMoney(s.unitPrice),
          unitType: typeof s.unitType === 'string' ? s.unitType : undefined,
        })
      ),
    };
  });
}

function userFallback(id: unknown, users: User[]): User | undefined {
  return typeof id === 'string' && id ? users.find((u) => u.id === id) : undefined;
}

/** Documento de Firestore → valores del formulario. Solo se usa al cargar: el guardado nunca pasa por aquí. */
export function hydrateServiceRecord(source: object, users: User[] = []): ServiceFormValues {
  const record = source as AnyRecord;
  const advisor = userFallback(record.serviceAdvisorId, users);
  const technician = userFallback(record.technicianId, users);
  const mileage = record.mileage === null || record.mileage === undefined || record.mileage === '' ? NaN : Number(record.mileage);

  return {
    ...record,
    customerName: asString(record.customerName),
    serviceAdvisorId: asString(record.serviceAdvisorId),
    serviceAdvisorName: nonEmptyString(record.serviceAdvisorName) ?? advisor?.name ?? '',
    serviceAdvisorSignatureDataUrl: nonEmptyString(record.serviceAdvisorSignatureDataUrl) ?? advisor?.signatureDataUrl ?? null,
    technicianId: asString(record.technicianId),
    technicianName: nonEmptyString(record.technicianName) ?? technician?.name ?? '',
    technicianSignatureDataUrl: nonEmptyString(record.technicianSignatureDataUrl) ?? technician?.signatureDataUrl ?? null,
    // 69 órdenes viejas no tienen serviceDate: se muestra la recepción si existe, pero nunca se guarda (CREATE_ONLY_FIELDS).
    serviceDate: toDateValue(record.serviceDate) ?? toDateValue(record.receptionDateTime) ?? new Date(),
    appointmentDateTime: toDateValue(record.appointmentDateTime),
    receptionDateTime: toDateValue(record.receptionDateTime),
    deliveryDateTime: toDateValue(record.deliveryDateTime),
    customerSignatureReception: nonEmptyString(record.customerSignatureReception),
    customerSignatureDelivery: nonEmptyString(record.customerSignatureDelivery),
    serviceItems: hydrateServiceItems(record.serviceItems),
    status: nonEmptyString(record.status) ?? 'Cotizacion',
    vehicleId: asString(record.vehicleId),
    mileage: Number.isNaN(mileage) ? null : mileage,
  } as ServiceFormValues;
}

// ── Proyectar (formulario → lista blanca) ─────────────────────────────────────

function payloadItems(items: unknown): AnyRecord[] {
  if (!Array.isArray(items)) return [];
  return items.filter(isPlainObject).map((item) => {
    const supplies = Array.isArray(item.suppliesUsed) ? item.suppliesUsed : [];
    return {
      ...item,
      name: asString(item.name),
      itemName: asString(item.itemName),
      sellingPrice: roundMoney(toMoney(item.sellingPrice)),
      ...(item.listPrice !== undefined ? { listPrice: isEmptyValue(item.listPrice) ? null : roundMoney(toMoney(item.listPrice)) } : {}),
      suppliesUsed: supplies.filter(
        (s): s is AnyRecord => isPlainObject(s) && nonEmptyString(s.supplyId) !== undefined && toMoney(s.quantity) > 0
      ),
    };
  });
}

// El esquema del formulario pone `category: 'service'` a los reportes viejos que no la tienen; la base y el servidor se
// proyectan igual para que eso no cuente como un cambio del usuario.
function payloadPhotoReports(reports: unknown): unknown {
  if (!Array.isArray(reports)) return reports;
  return reports.map((r) => (isPlainObject(r) && r.category === undefined ? { ...r, category: 'service' } : r));
}

/**
 * Valores del formulario (o un documento ya hidratado) → los campos que el editor puede escribir, con tipos
 * normalizados (fechas ISO, precios numéricos, total = Σ partidas). No reinterpreta partidas: eso solo lo hace hidratar.
 */
export function toServicePayload(values: object): ServicePayload {
  const source = values as AnyRecord;
  const serviceItems = payloadItems(source.serviceItems);
  const mileage = source.mileage === null || source.mileage === undefined || source.mileage === '' ? null : Number(source.mileage);
  const payload: ServicePayload = {
    vehicleId: source.vehicleId,
    serviceDate: toIso(source.serviceDate),
    mileage: mileage === null || Number.isNaN(mileage) ? null : mileage,
    serviceAdvisorId: source.serviceAdvisorId,
    technicianId: source.technicianId,
    serviceItems,
    totalCost: roundMoney(serviceItems.reduce((sum, item) => sum + toMoney(item.sellingPrice), 0)),
    notes: source.notes,
    privateNotes: source.privateNotes,
    customerComplaints: source.customerComplaints,
    recommendations: source.recommendations,
    subStatus: source.subStatus,
    photoReports: payloadPhotoReports(source.photoReports),
    safetyInspection: source.safetyInspection,
    fuelLevel: source.fuelLevel,
    vehicleConditions: source.vehicleConditions,
    customerItems: source.customerItems,
    nextServiceInfo: source.nextServiceInfo,
    status: source.status,
    appointmentDateTime: toIso(source.appointmentDateTime),
    receptionDateTime: toIso(source.receptionDateTime),
    customerSignatureReception: nonEmptyString(source.customerSignatureReception),
    customerSignatureDelivery: nonEmptyString(source.customerSignatureDelivery),
    serviceLine: nonEmptyString(source.serviceLine),
    bodyworkStage: nonEmptyString(source.bodyworkStage),
  };
  return payload;
}

/**
 * Documento de Firestore → la misma proyección, para comparar contra el formulario. Convierte partidas legacy igual
 * que al hidratar, pero sin inventar valores (una orden sin `serviceDate` queda sin fecha, no con la de hoy).
 */
export function recordToPayload(source: object): ServicePayload {
  const record = source as AnyRecord;
  return toServicePayload({
    ...record,
    serviceItems: hydrateServiceItems(record.serviceItems),
    status: nonEmptyString(record.status) ?? 'Cotizacion',
  });
}

/** ¿Hay algo del editor (sin contar intención ni campos de alta) distinto de lo último que se guardó? */
export function hasEditorChanges(local: ServicePayload, base: ServicePayload): boolean {
  return EDITOR_FIELDS.some((f) => !sameValue(local[f], base[f]));
}

/** Campos de intención que el usuario cambió y que siguen sin guardarse. */
export function pendingIntentFields(local: ServicePayload, base: ServicePayload): IntentField[] {
  return INTENT_FIELDS.filter((f) => !sameValue(local[f], base[f]));
}

// ── Plan de escritura ─────────────────────────────────────────────────────────

export interface ServiceWritePlan {
  /** Campo → valor a escribir (salen del formulario; nunca `undefined`). */
  writes: ServicePayload;
  /** Cambiaron en el servidor y no en el formulario: el editor debe traer el valor del servidor. */
  pulls: PlannedField[];
  /** Cambiaron en el formulario y también, distinto, en el servidor: esos no se escriben (el resto sí) y el usuario elige. */
  conflicts: PlannedField[];
  /** Campos de intención cambiados que el autoguardado no escribe (esperan un guardado explícito). */
  deferred: IntentField[];
  /** La orden ya está entregada o cancelada: estos cambios no se escribieron y el editor trae lo guardado. */
  locked?: PlannedField[];
}

// ── Estados ───────────────────────────────────────────────────────────────────

/**
 * Estados que se eligen en el editor. D27 retiró «Proveedor Externo»; las órdenes que lo tengan lo conservan.
 * «Autorizado» (Corte 21) es solo de carrocería y tiene sus puertas en `bodyworkTransitionError`.
 */
export const EDITABLE_STATUSES = ['Cotizacion', 'Agendado', 'Autorizado', 'En Taller'] as const;

/** Solo se llega con «Entregar y Cobrar» (completeService) o «Cancelar orden» (cancelService), nunca guardando (SRV-05). */
export const isFinalStatus = (status: unknown): boolean => status === 'Entregado' || status === 'Cancelado';

/** En una orden entregada o cancelada su dinero y su stock ya se movieron: estos campos no se reescriben (SRV-V03). */
export const FINAL_LOCKED_FIELDS = ['serviceItems', 'totalCost', 'status', 'bodyworkStage'] as const;

export class ServiceStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServiceStateError';
  }
}

/**
 * Estados finales protegidos (muta `plan`). Si la orden ya está entregada o cancelada en el servidor, los trabajos, el
 * total y el estado que traiga el formulario no se escriben y se traen los guardados, aunque el editor se haya abierto
 * antes del cobro (`locked`). Si no, el guardado no puede llevarla a un estado final ni a uno retirado, ni saltarse el
 * camino de carrocería (anticipo antes de Autorizado y de En Taller; el ingreso solo con «Proponer ingreso»): eso
 * lanza.
 */
export function protectFinalState(plan: ServiceWritePlan, remoteRaw: Record<string, unknown> | null): ServiceWritePlan {
  if (remoteRaw && isFinalStatus(remoteRaw.status)) {
    const locked: PlannedField[] = [];
    for (const f of FINAL_LOCKED_FIELDS) {
      const touched = plan.writes[f] !== undefined || plan.conflicts.includes(f);
      if (!touched) continue;
      delete plan.writes[f];
      plan.conflicts = plan.conflicts.filter((c) => c !== f);
      if (!plan.pulls.includes(f)) plan.pulls.push(f);
      locked.push(f);
    }
    if (locked.length) plan.locked = locked;
    return plan;
  }
  const next = plan.writes.status;
  if (next !== undefined && !(EDITABLE_STATUSES as readonly unknown[]).includes(next)) {
    throw new ServiceStateError(
      next === 'Entregado'
        ? 'Para entregar la orden usa «Entregar y Cobrar».'
        : next === 'Cancelado'
          ? 'Para cancelar la orden usa «Cancelar orden»: pide el motivo.'
          : `El estado «${String(next)}» ya no se usa.`
    );
  }
  if (next !== undefined) {
    // La línea puede cambiar en el mismo guardado (solo en cotización); el dinero y el estado son los del servidor.
    const record = { ...(remoteRaw ?? {}), serviceLine: plan.writes.serviceLine ?? remoteRaw?.serviceLine, status: remoteRaw?.status };
    const blocked = bodyworkTransitionError(record, next);
    if (blocked) throw new ServiceStateError(blocked);
  }
  return plan;
}

/**
 * Fusión de tres vías por campo. `base` = lo que el editor cargó o guardó por última vez; `remote` = lo que hay hoy en
 * Firestore (null si el documento no existe). Solo se escribe lo que el usuario cambió; lo que cambió en el servidor
 * se respeta; si ambos cambiaron el mismo campo a valores distintos, es conflicto.
 */
export function planServiceWrite(args: {
  base: ServicePayload | null;
  local: ServicePayload;
  remote: ServicePayload | null;
  mode: SaveMode;
}): ServiceWritePlan {
  const { local, remote, mode } = args;
  const plan: ServiceWritePlan = { writes: {}, pulls: [], conflicts: [], deferred: [] };

  if (remote === null) {
    for (const f of [...EDITOR_FIELDS, ...INTENT_FIELDS, ...CREATE_ONLY_FIELDS]) {
      if (local[f] !== undefined && !isEmptyValue(local[f])) plan.writes[f] = local[f];
    }
    return plan;
  }

  const base = args.base ?? remote;
  const consider = (f: PlannedField, isIntent: boolean) => {
    const localChanged = !sameValue(local[f], base[f]);
    const remoteChanged = !sameValue(remote[f], base[f]);
    if (!localChanged) {
      if (remoteChanged) plan.pulls.push(f);
      return;
    }
    if (isIntent && mode === 'autosave') {
      plan.deferred.push(f as IntentField);
      return;
    }
    if (sameValue(local[f], remote[f])) return;
    if (remoteChanged) {
      plan.conflicts.push(f);
      return;
    }
    if (local[f] === undefined) return;
    if (NEVER_EMPTY_FIELDS.has(f) && isEmptyValue(local[f])) return;
    plan.writes[f] = local[f];
  };

  for (const f of EDITOR_FIELDS) consider(f, false);
  for (const f of INTENT_FIELDS) consider(f, true);

  // El total sale de los trabajos: si uno está en conflicto, el otro tampoco se escribe ni se trae por separado.
  if (plan.conflicts.some((f) => f === 'serviceItems' || f === 'totalCost')) {
    for (const f of ['serviceItems', 'totalCost'] as const) {
      delete plan.writes[f];
      plan.pulls = plan.pulls.filter((p) => p !== f);
      if (!plan.conflicts.includes(f)) plan.conflicts.push(f);
    }
  }
  return plan;
}

/**
 * El total que se guarda y el que se cobra salen de las partidas. Si el total guardado no coincide con su suma o falta
 * (183 y 272 órdenes en producción, 15-dic-2026), el guardado lo corrige aunque el usuario no haya tocado los trabajos:
 * la base también recalcula la suma, así que la fusión sola nunca lo escribiría y «Entregar y Cobrar» cobraría el total
 * viejo. Devuelve el total a escribir, o undefined si no hace falta. Las órdenes ya entregadas o canceladas no se
 * corrigen (su total es lo que se cobró), ni las que tienen los trabajos en conflicto (el usuario aún no elige).
 */
export function totalCostCorrection(remoteRaw: Record<string, unknown> | null, plan: ServiceWritePlan): number | undefined {
  if (!remoteRaw) return undefined;
  if (remoteRaw.status === 'Entregado' || remoteRaw.status === 'Cancelado') return undefined;
  if (plan.writes.totalCost !== undefined || plan.conflicts.includes('serviceItems')) return undefined;
  const items = plan.writes.serviceItems ?? hydrateServiceItems(remoteRaw.serviceItems);
  const expected = toServicePayload({ serviceItems: items }).totalCost as number;
  const stored = remoteRaw.totalCost;
  return typeof stored === 'number' && roundMoney(stored) === expected ? undefined : expected;
}

/**
 * Lo que el editor no puede hacer con el dinero de una orden, porque los pagos solo se capturan al cobrar: marcarla
 * Entregado (eso lo hace «Entregar y Cobrar», que registra los pagos) ni, en una orden ya entregada, dejar los trabajos
 * sumando algo distinto de lo cobrado. Una entregada que ya estaba descuadrada sí se puede editar mientras no se toquen
 * los importes. Devuelve el aviso para el usuario o null.
 */
export function editorMoneyGuard(args: { local: ServicePayload; base: ServicePayload | null; payments: unknown }): string | null {
  const { local, base } = args;
  const wasDelivered = base?.status === 'Entregado';
  if (local.status === 'Entregado' && !wasDelivered) {
    return 'Para entregar la orden usa «Entregar y Cobrar»: ahí se registran los pagos.';
  }
  if (!wasDelivered || sameValue(local.totalCost, base.totalCost)) return null;
  const payments = Array.isArray(args.payments) ? args.payments : [];
  const paid = roundMoney(payments.reduce((sum: number, p) => sum + (isPlainObject(p) ? toMoney(p.amount) : 0), 0));
  const total = toMoney(local.totalCost);
  if (Math.abs(paid - total) <= 0.01) return null;
  const mxn = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  return `Esta orden ya se cobró por ${mxn(paid)}: los trabajos no pueden sumar ${mxn(total)} desde el editor.`;
}

/** Campos que este guardado vació (p. ej. el kilometraje): la copia pública debe quitarlos, no conservar el viejo. */
export function clearedFields(writes: ServicePayload): PlannedField[] {
  return (Object.keys(writes) as PlannedField[]).filter((f) => isEmptyValue(writes[f]));
}

/**
 * Base de la fusión después de guardar, calculada con lo que había en Firestore DENTRO de la transacción (`synced` =
 * documento + lo escrito), nunca con una lectura posterior: lo que otro escriba después debe verse como cambio remoto.
 * Los campos diferidos o en conflicto conservan la base anterior para que su cambio remoto se siga detectando.
 */
export function baseAfterWrite(args: {
  base: ServicePayload | null;
  remote: ServicePayload | null;
  plan: ServiceWritePlan;
  synced: object;
}): ServicePayload {
  const next = recordToPayload(args.synced);
  const previous = args.base ?? args.remote;
  if (previous) {
    for (const f of [...args.plan.deferred, ...args.plan.conflicts]) next[f] = previous[f];
  }
  return next;
}

export interface Reconciliation {
  /** Valores del servidor que entran al formulario sin marcarlo como sucio. */
  setFields: Partial<Record<PlannedField | 'publicId', unknown>>;
  /** Nuevos defaults del formulario (lo guardado): lo que siga distinto queda pendiente. */
  defaults: Record<string, unknown>;
  /** Base de la siguiente fusión. */
  base: ServicePayload;
}

/**
 * Tras guardar: trae al formulario lo que cambió en el servidor y el usuario no tocó. `snapshot` es lo que se mandó a
 * guardar (copia profunda) y `current` el formulario ahora: si el usuario tocó un campo traído mientras se guardaba, se
 * queda su valor y la base conserva el anterior, así el siguiente guardado lo marca como conflicto y no pisa a ciegas.
 */
export function reconcileAfterSave(args: {
  snapshot: object;
  current: object;
  synced: object;
  plan: ServiceWritePlan;
  base: ServicePayload;
  users?: User[];
}): Reconciliation {
  const synced = args.synced as AnyRecord;
  const persistedForm: AnyRecord = { ...hydrateServiceRecord(synced, args.users ?? []) };
  const snapshotPayload = toServicePayload(args.snapshot);
  const currentPayload = toServicePayload(args.current);
  const base: ServicePayload = { ...args.base };
  const defaults: AnyRecord = { ...(args.snapshot as AnyRecord), id: synced.id, publicId: synced.publicId };
  const setFields: Reconciliation['setFields'] = { publicId: synced.publicId };

  for (const f of args.plan.pulls) {
    defaults[f] = persistedForm[f];
    if (sameValue(currentPayload[f], snapshotPayload[f])) setFields[f] = persistedForm[f];
    else base[f] = snapshotPayload[f];
  }
  for (const f of [...args.plan.deferred, ...args.plan.conflicts]) defaults[f] = persistedForm[f];
  return { setFields, defaults, base };
}

/**
 * ¿El guardado realmente escribió cambios del usuario en Firestore? Si todo fue descartado (p. ej. campos bloqueados del
 * Técnico o una orden ya cerrada sin cambios permitidos), no se registra un «Actualizó el servicio» fantasma (H22).
 */
export function shouldAuditServiceSave(result: { created: boolean; plan: Pick<ServiceWritePlan, 'writes'> }): boolean {
  return result.created || Object.keys(result.plan.writes).length > 0;
}

/** Quita las llaves con null, undefined o '' para que una copia (p. ej. `publicServices`) no borre lo que ya tiene. */
export function omitEmpty<T extends AnyRecord>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(obj) as (keyof T)[]) {
    const v = obj[key];
    if (v === null || v === undefined || v === '') continue;
    out[key] = v;
  }
  return out;
}
