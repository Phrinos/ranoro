
// src/lib/services/service.service.ts
import {
  collection,
  onSnapshot,
  doc,
  getDoc,
  query,
  where,
  getDocs,
  orderBy,
  serverTimestamp,
  writeBatch,
  increment,
  runTransaction,
  deleteField,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { Payment, ServiceRecord, User } from '@/types';
import { cleanObjectForFirestore } from '../forms';
import {
  DERIVED_FIELDS,
  baseAfterWrite,
  clearedFields,
  planServiceWrite,
  protectFinalState,
  recordToPayload,
  sameValue,
  toDateValue,
  toServicePayload,
  totalCostCorrection,
  type SaveMode,
  type ServicePayload,
  type ServiceWritePlan,
} from '../service-record';
import { inventoryService } from './inventory.service';
import { adminService, logAudit } from './admin.service';
import { nanoid } from 'nanoid';
import { generateTicketId } from '../utils';
import { deliveryDatePatch, isMissingDeliveryDate } from '../service-delivery-date';
import { classifyCashTx, commissionRate, isOfferedPaymentMethod, paymentsCommission, type CashOrigin } from '../finance-metrics';
import { buildReversalData, reversalDocId, type CashActor } from '../finance-reversal';
import { formatMXN, round2 } from '../money';
import { displayServiceFolio } from '../service-folio';
import { bodyworkWriteExtras, deliveryStageExtras, type StageActor } from '../bodywork-order';
import { serviceLineOf } from '../bodywork';
import { formatDayKey } from '../date-mx';
import {
  AUTHORIZED_STATUSES,
  PromiseError,
  computeServicePromise,
  hasPromise,
  reschedulePromise,
  type PromiseLogEntry,
} from '../service-promise';
import { loadWorkshopConfig } from '../workshop/client';
import { stalePublicFields, toPublicServiceData } from '../public-service';

const toNumber = (v: any): number =>
  typeof v === 'number'
    ? (Number.isFinite(v) ? v : 0)
    : typeof v === 'string'
      ? (Number(v.replace(/[^\d.-]/g, '')) || 0)
      : 0;

// `totalCost` primero: es el que guarda el editor (Σ partidas) y el que se cobra. El `total` legacy solo si falta (SRV-25).
const pickTotal = (o: any): number => {
  if (!o) return 0;
  const candidates = [o.totalCost, o.total, o.Total, o.serviceTotal];
  for (const c of candidates) {
    const n = toNumber(c);
    if (n > 0) return n;
  }
  return 0;
};

const buildVehicleIdentifier = (v: any | null | undefined) => {
  if (!v) return undefined;
  const parts = [v.make, v.model].filter(Boolean).join(' ');
  const year = v.year ? ` (${v.year})` : '';
  const plate = v.licensePlate ? ` ${v.licensePlate}` : '';
  const out = `${parts}${year}${plate}`.trim();
  return out || undefined;
};

// --- DENORMALIZATION: Central function to enrich service data ---
async function denormalizeService(base: any): Promise<any> {
  const serviceData = { ...base };
  // Caja y reportes cuentan la orden por su fecha de entrega: una «Entregado» sin ella no existe para el dinero.
  Object.assign(serviceData, deliveryDatePatch(serviceData));

  // 1. Vehicle Denormalization
  let vehicle = serviceData.vehicle || null;
  if (!vehicle && serviceData.vehicleId) {
    vehicle = (await inventoryService.getVehicleById(serviceData.vehicleId)) || null;
  }
  if (vehicle) {
    serviceData.vehicleIdentifier = buildVehicleIdentifier(vehicle);
    serviceData.customerName = vehicle.ownerName || serviceData.customerName;
    const vp = (vehicle as any).ownerPhone;
    if (vp !== null && vp !== undefined && String(vp).trim()) {
      serviceData.customerPhone = String(vp);
    }
  }

  // 2. User (Advisor/Technician) Denormalization
  const getUser = async (id?: string, name?: string): Promise<User | null> => {
    if (id) {
      const userDoc = await adminService.getDocById('users', id);
      if (userDoc) return userDoc as User;
    }
    if (name) {
      const users = await adminService.onUsersUpdatePromise();
      const normName = name.toLowerCase().trim();
      return users.find((u) => u.name.toLowerCase().trim() === normName) || null;
    }
    return null;
  };

  // Advisor
  const advisor = await getUser(serviceData.serviceAdvisorId, serviceData.serviceAdvisorName);
  if (advisor) {
    serviceData.serviceAdvisorId = advisor.id;
    serviceData.serviceAdvisorName = advisor.name;
    serviceData.serviceAdvisorSignatureDataUrl = advisor.signatureDataUrl || null;
  }

  // Technician
  const technician = await getUser(serviceData.technicianId, serviceData.technicianName);
  if (technician) {
    serviceData.technicianId = technician.id;
    serviceData.technicianName = technician.name;
  }

  // 3. Financial Denormalization
  serviceData.totalCost = pickTotal(serviceData);

  return serviceData;
}

// --- PUBLIC DATA: la copia que lee el portal /s/[id] sin login ---
// Lista blanca en src/lib/public-service.ts (Corte 12). Sin null ni vacíos (se escribe con merge): un campo ausente en
// la orden no borra lo que la copia pública ya tiene, p. ej. una firma que el cliente dejó desde el portal. `createdAt`
// lo pone quien crea la copia, nunca se reescribe.
function buildPublicData(svc: Record<string, unknown>): Record<string, unknown> {
  return { ...toPublicServiceData(svc), isPublic: true, updatedAt: serverTimestamp() };
}

/** Lo que ya no va en una copia vieja (teléfono, pagos, workshopInfo…) se borra al reescribirla. */
function dropStalePublicFields(publicData: Record<string, unknown>, existing: Record<string, unknown> | undefined, order: Record<string, unknown>): void {
  for (const field of stalePublicFields(existing, order)) publicData[field] = deleteField();
}

function publicRefOf(data: Record<string, unknown>, serviceId: string): DocumentReference {
  if (!db) throw new Error('Database not initialized.');
  return doc(db, 'publicServices', isNonEmptyString(data.publicId) ? data.publicId : serviceId);
}

const onActiveServicesUpdate = (callback: (services: ServiceRecord[]) => void, onError?: (error: unknown) => void): (() => void) => {
  if (!db) return () => {};
  // Recovers only the active states to prevent fetching thousands of historical records.
  // The 'in' operator handles up to 10 equalities.
  const q = query(
    collection(db, 'serviceRecords'),
    where('status', 'in', ['Agendado', 'En Taller', 'Cotizacion']),
    orderBy('serviceDate', 'desc')
  );
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord)));
  }, onError);
};

const onHistoricalServicesUpdate = (
  startDateISO: string, 
  endDateISO: string, 
  callback: (services: ServiceRecord[]) => void,
  /** Which date field to query by. Defaults to 'serviceDate' (reception date). */
  dateField: 'serviceDate' | 'deliveryDateTime' = 'serviceDate',
  /** SRV-29: quien escucha apaga su indicador de carga; los datos previos se quedan (un permission-denied puede ser transitorio). */
  onError?: (error: unknown) => void
): (() => void) => {
  if (!db) return () => {};
  const q = query(
    collection(db, 'serviceRecords'),
    where(dateField, '>=', startDateISO),
    where(dateField, '<=', endDateISO),
    orderBy(dateField, 'desc')
  );
  return onSnapshot(q, (snapshot) => {
    const data = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord));
    callback(data.filter(s => s.status === 'Entregado' || s.status === 'Cancelado'));
  }, (error) => {
    console.error('Error listening to historical services:', error.message);
    onError?.(error);
  });
};

const onServicesForVehicleUpdate = (
  vehicleId: string,
  callback: (services: ServiceRecord[]) => void,
  onError?: (error: unknown) => void
): (() => void) => {
  if (!db || !vehicleId) return () => {};
  const q = query(
    collection(db, 'serviceRecords'),
    where('vehicleId', '==', vehicleId),
    orderBy('serviceDate', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      callback(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord)));
    },
    (error) => {
      // CAT-V03: un permission-denied transitorio no vacía el historial (dejaría «sin servicios» y el kilometraje mal).
      console.error(`Error listening to services for vehicle ${vehicleId}:`, error.message);
      onError?.(error);
    }
  );
};

const getDocById = async (collectionName: 'serviceRecords', id: string): Promise<any> => {
  if (!db) throw new Error('Database not initialized.');
  const ref = doc(db, collectionName, id);
  const snap = await getDoc(ref);
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as any) : null;
};

export interface SaveServiceInput {
  /** Valores del formulario del editor (ya hidratados). */
  values: Record<string, unknown>;
  /** Proyección de lo último que el editor cargó o guardó (`recordToPayload`); null en un borrador nuevo. */
  base: ServicePayload | null;
  mode: SaveMode;
  /** Quien guarda: firma los cambios de etapa de carrocería (`stageLog`). */
  actor?: StageActor | null;
}

export interface SaveServiceResult {
  /** La orden tal como quedó en Firestore después de guardar (para mostrar y para cobrar). */
  record: ServiceRecord;
  /** Lo que había en Firestore dentro de la transacción más lo escrito: de aquí salen los valores que se traen. */
  synced: Record<string, unknown>;
  /** Base de la siguiente fusión (`baseAfterWrite`), calculada dentro de la transacción. */
  base: ServicePayload;
  plan: ServiceWritePlan;
  created: boolean;
}

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Guarda la orden del editor sin perder ni pisar datos (Corte 3): en una transacción lee la orden, escribe solo la
 * lista blanca de campos que el usuario cambió (`planServiceWrite`) y respeta lo que cambiaron el portal, la caja u
 * otro usuario. Lo que ambos cambiaron distinto (`plan.conflicts`) no se escribe; el resto sí, y el editor le pregunta
 * al usuario qué versión queda. Nunca escribe pagos ni folio; estado y cita solo en el guardado explícito; `publicId`
 * y `createdAt` solo al crear. En una orden sin entregar, el total queda igual a la suma de las partidas
 * (`totalCostCorrection`): es el que cobra «Entregar y Cobrar». Estados finales protegidos (`protectFinalState`, Corte
 * 6): nunca lleva una orden a Entregado ni a Cancelado, y en una ya entregada o cancelada no reescribe trabajos, total
 * ni estado.
 */
const saveService = async ({ values, base, mode, actor = null }: SaveServiceInput): Promise<SaveServiceResult> => {
  if (!db) throw new Error('Database not initialized.');

  const serviceId = isNonEmptyString(values.id) ? values.id : generateTicketId();
  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const local = toServicePayload(values);
  // Cierres del taller para la fecha compromiso (D8); solo hacen falta en carrocería. La lectura tiene caché y no falla.
  const closures = serviceLineOf(values) === 'bodywork' ? (await loadWorkshopConfig()).closedDates : [];

  const outcome = await runTransaction(db, async (tx) => {
    const snap = await tx.get(serviceRef);
    const remoteRaw = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const remote = remoteRaw ? recordToPayload(remoteRaw) : null;
    const plan = protectFinalState(planServiceWrite({ base, local, remote, mode }), remoteRaw);
    const correctedTotal = totalCostCorrection(remoteRaw, plan);
    if (correctedTotal !== undefined) plan.writes.totalCost = correctedTotal;

    const created = remoteRaw === null;
    // Una orden vieja sin publicId tiene su copia pública canónica en publicServices/{id}: se adopta, no se duplica.
    const publicId = isNonEmptyString(remoteRaw?.publicId)
      ? remoteRaw.publicId
      : !created
        ? serviceId
        : isNonEmptyString(values.publicId)
          ? values.publicId
          : nanoid(10);
    const publicRef = doc(db, 'publicServices', publicId);
    const publicSnap = await tx.get(publicRef);

    const merged: Record<string, unknown> = { ...(remoteRaw ?? {}), ...plan.writes, id: serviceId, publicId };
    if (created && !isNonEmptyString(merged.status)) merged.status = 'Cotizacion';
    const enriched = await denormalizeService(merged);

    const docWrite: Record<string, unknown> = { ...plan.writes };
    // folioPending: el folio RNR lo asigna el servidor después de crear (assignServiceFolioAction); la marca permite
    // reintentarlo y distingue una orden nueva de una vieja sin folio, que no se toca (D27).
    if (created) Object.assign(docWrite, { id: serviceId, status: merged.status, createdAt: serverTimestamp(), folioPending: true });
    // Carrocería: bitácora de etapas y fecha compromiso al autorizar; nunca salen del formulario (la promesa no cambia
    // al volver a guardar).
    const extras = bodyworkWriteExtras({ remote: remoteRaw, writes: plan.writes, actor, now: new Date(), options: { closures } });
    Object.assign(docWrite, extras);
    if (extras.bodyworkStage !== undefined && plan.writes.bodyworkStage === undefined && !plan.pulls.includes('bodyworkStage')) {
      plan.pulls.push('bodyworkStage');
    }
    if (remoteRaw?.publicId !== publicId) docWrite.publicId = publicId;
    const hasChanges = Object.keys(docWrite).length > 0;
    if (hasChanges) {
      for (const field of DERIVED_FIELDS) {
        if (enriched[field] !== undefined && !sameValue(enriched[field], remoteRaw?.[field])) docWrite[field] = enriched[field];
      }
      // Una «Entregado» sin fecha de entrega no existe para caja ni reportes: se completa al tocarla (acta 004).
      if (enriched.status === 'Entregado' && isMissingDeliveryDate(remoteRaw?.deliveryDateTime) && typeof enriched.deliveryDateTime === 'string') {
        docWrite.deliveryDateTime = enriched.deliveryDateTime;
      }
    }

    const vehicleId = isNonEmptyString(enriched.vehicleId) ? enriched.vehicleId : null;
    const vehicleRef = hasChanges && enriched.status === 'Entregado' && vehicleId ? doc(db, 'vehicles', vehicleId) : null;
    const vehicleSnap = vehicleRef ? await tx.get(vehicleRef) : null;

    if (hasChanges) {
      tx.set(serviceRef, cleanObjectForFirestore({ ...docWrite, updatedAt: serverTimestamp() }), { merge: true });
    }
    if (hasChanges || mode === 'explicit' || !publicSnap.exists()) {
      const publicData: Record<string, unknown> = buildPublicData({ ...enriched, ...docWrite });
      if (!publicSnap.exists()) {
        // En producción el createdAt de las órdenes viejas es el centinela serializado ({_methodName}): no se copia.
        const createdAt = remoteRaw?.createdAt;
        publicData.createdAt = toDateValue(createdAt) ? createdAt : serverTimestamp();
      }
      // Sin null en la copia, pero lo que el usuario vació aquí tampoco se queda con el valor viejo.
      for (const field of clearedFields(plan.writes)) {
        if (publicSnap.get(field) !== undefined) publicData[field] = deleteField();
      }
      dropStalePublicFields(publicData, publicSnap.data(), enriched);
      tx.set(publicRef, cleanObjectForFirestore(publicData), { merge: true });
    }
    // Un vehículo borrado no debe tumbar el guardado de la orden (CAT-V01); y la fecha solo avanza.
    if (vehicleRef && vehicleSnap?.exists()) {
      const delivered = toDateValue(enriched.deliveryDateTime) ?? new Date();
      const current = toDateValue(vehicleSnap.get('lastServiceDate'));
      if (!current || current < delivered) tx.update(vehicleRef, { lastServiceDate: delivered.toISOString() });
    }

    const synced: Record<string, unknown> = { ...merged, ...extras };
    for (const field of [...DERIVED_FIELDS, 'deliveryDateTime', 'folioPending'] as const) {
      if (docWrite[field] !== undefined) synced[field] = docWrite[field];
    }
    return { plan, created, synced, base: baseAfterWrite({ base, remote, plan, synced }) };
  });

  const saved = await getDoc(serviceRef);
  if (!saved.exists()) throw new Error('No se pudo leer la orden después de guardarla.');
  return { record: { ...saved.data(), id: serviceId } as ServiceRecord, ...outcome };
};

const updateService = async (id: string, data: Partial<ServiceRecord>) => {
  if (!db) throw new Error('Database not initialized.');

  const serviceRef = doc(db, 'serviceRecords', id);
  const serviceSnap = await getDoc(serviceRef);
  if (!serviceSnap.exists()) throw new Error('Service to update not found.');

  const merged = { ...(serviceSnap.data() as any), ...data, id };
  const denormalized = await denormalizeService(merged);

  const batch = writeBatch(db);

  batch.set(serviceRef, cleanObjectForFirestore(denormalized), { merge: true });

  const publicId = denormalized.publicId || id;
  const publicRef = doc(db, 'publicServices', publicId);
  const publicData: Record<string, unknown> = buildPublicData(denormalized);
  // En producción el createdAt de las órdenes viejas es el centinela serializado ({_methodName}): no se copia.
  if (toDateValue(denormalized.createdAt)) publicData.createdAt = denormalized.createdAt;
  batch.set(publicRef, cleanObjectForFirestore(publicData), { merge: true });

  await batch.commit();
};

// ── Cobro, cancelación y borrado (Corte 6) ────────────────────────────────────
// Dinero de una orden: todo en una transacción que relee la orden, con ids fijos en caja para que un reintento o un
// doble clic no dupliquen nada (FIN-V01) y con contra-asiento al cancelar (D25: un movimiento nunca se borra).

export type ServiceOrderErrorCode =
  | 'NOT_FOUND'
  | 'NO_ACTOR'
  | 'INVALID'
  | 'ALREADY_DELIVERED'
  | 'ALREADY_CHARGED'
  | 'CANCELLED'
  | 'NOT_DELIVERABLE'
  | 'TOTAL_MISMATCH'
  | 'INVOICED'
  | 'NOT_DELETABLE';

export class ServiceOrderError extends Error {
  constructor(readonly code: ServiceOrderErrorCode, message: string) {
    super(message);
    this.name = 'ServiceOrderError';
  }
}

function requireActor(actor: CashActor | null | undefined): CashActor {
  if (!actor?.id) throw new ServiceOrderError('NO_ACTOR', 'No hay sesión activa.');
  return { id: actor.id, name: actor.name ?? '' };
}

/** Ids fijos de los movimientos de caja de un cobro: el pago `i` y su comisión de terminal. */
export const servicePaymentCashId = (serviceId: string, index: number) => `${serviceId}__pay_${index}`;
export const serviceFeeCashId = (serviceId: string, index: number) => `${serviceId}__fee_${index}`;

/** Insumos de inventario de las partidas, sumados por artículo (los repetidos no se pisan). */
export function aggregateServiceSupplies(serviceItems: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!Array.isArray(serviceItems)) return out;
  for (const item of serviceItems) {
    const supplies = Array.isArray((item as { suppliesUsed?: unknown })?.suppliesUsed) ? (item as { suppliesUsed: unknown[] }).suppliesUsed : [];
    for (const raw of supplies) {
      const s = raw as { isService?: unknown; supplyId?: unknown; quantity?: unknown };
      const qty = Number(s?.quantity);
      if (s?.isService || !isNonEmptyString(s?.supplyId) || !(qty > 0)) continue;
      out[s.supplyId] = (out[s.supplyId] ?? 0) + qty;
    }
  }
  return out;
}

/** CFDI timbrado y no cancelado (BILL-04): la orden no se cancela hasta cancelar el CFDI. */
export const hasActiveInvoice = (record: Record<string, unknown>): boolean =>
  isNonEmptyString(record.invoiceId) && record.invoiceStatus !== 'canceled' && record.invoiceStatus !== 'cancelled';

export interface CompleteServiceInput {
  serviceId: string;
  payments: ReadonlyArray<{ method?: unknown; amount?: unknown; folio?: unknown }>;
  nextServiceInfo?: unknown;
  actor: CashActor | null;
}

export interface CompleteServiceResult {
  /** La orden como quedó (para el ticket y el enlace). */
  record: ServiceRecord;
  deliveryDateTime: string;
}

function normalizePayments(raw: CompleteServiceInput['payments'], date: string): Payment[] {
  const out: Payment[] = [];
  for (const p of raw ?? []) {
    const amount = round2(Number(p?.amount));
    if (!Number.isFinite(amount) || amount < 0) throw new ServiceOrderError('INVALID', 'Un pago tiene un importe inválido.');
    if (amount === 0) continue;
    const method = typeof p?.method === 'string' ? p.method.trim() : '';
    if (!method) throw new ServiceOrderError('INVALID', 'Falta el método de un pago.');
    if (!isOfferedPaymentMethod(method)) throw new ServiceOrderError('INVALID', `«${method}» ya no se ofrece como forma de pago.`);
    const folio = typeof p?.folio === 'string' ? p.folio.trim() : '';
    out.push({ method: method as Payment['method'], amount, date, ...(folio ? { folio } : {}) });
  }
  return out;
}

/**
 * «Entregar y Cobrar» (SRV-04, FIN-V01). En una transacción relee la orden y aborta si ya está entregada, cancelada o
 * es cotización, o si los pagos no suman su total; si no, la entrega, descuenta el stock una sola vez (y guarda cuánto en
 * `stockDiscounted` para devolverlo igual al cancelar) y registra los cobros y comisiones en caja con ids fijos. Dos
 * cobros a la vez: el segundo vuelve a leer la orden ya entregada y falla con ALREADY_DELIVERED. Una orden reabierta
 * que ya se cobró o canceló (marcas en la orden o ids de caja ocupados) falla con ALREADY_CHARGED.
 */
const completeService = async (input: CompleteServiceInput): Promise<CompleteServiceResult> => {
  if (!db) throw new Error('Database not initialized.');
  const actor = requireActor(input.actor);
  const serviceId = input.serviceId;
  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const deliveryDateTime = new Date().toISOString();
  const payments = normalizePayments(input.payments, deliveryDateTime);
  const nextServiceInfo = input.nextServiceInfo === undefined ? undefined : cleanObjectForFirestore(input.nextServiceInfo);

  const written = await runTransaction(db, async (tx) => {
    const snap = await tx.get(serviceRef);
    if (!snap.exists()) throw new ServiceOrderError('NOT_FOUND', 'La orden ya no existe.');
    const data = snap.data() as Record<string, unknown>;
    if (data.status === 'Entregado') throw new ServiceOrderError('ALREADY_DELIVERED', 'La orden ya se entregó y cobró.');
    if (data.status === 'Cancelado') throw new ServiceOrderError('CANCELLED', 'La orden está cancelada.');
    if (data.status === 'Cotizacion' || !isNonEmptyString(data.status)) {
      throw new ServiceOrderError('NOT_DELIVERABLE', 'Una cotización no se entrega: pásala a «En Taller» y guarda.');
    }

    // D25: un movimiento de caja nunca se reescribe. Una orden que ya se cobró o canceló y alguien regresó a un estado
    // abierto (hoy las reglas se lo dejan al Técnico: Corte 15) no se vuelve a cobrar; tx.set sobre `__pay_i` pisaría el
    // cobro original y una segunda cancelación se saltaría su reversa porque `__pay_i__rev` ya existe.
    const alreadyCharged = () =>
      new ServiceOrderError('ALREADY_CHARGED', 'Esta orden ya se cobró o se canceló antes: no se vuelve a cobrar. Revisa sus movimientos en Caja.');
    if (data.deliveredByUid != null || data.stockDiscounted != null || data.cancellationTimestamp != null) throw alreadyCharged();

    const total = round2(Number(data.totalCost) || 0);
    const paid = round2(payments.reduce((sum, p) => sum + p.amount, 0));
    if (Math.abs(total - paid) > 0.01) {
      throw new ServiceOrderError('TOTAL_MISMATCH', `La orden suma ${formatMXN(total)} y los pagos ${formatMXN(paid)}. Vuelve a abrir el cobro.`);
    }

    const cashWrites: Array<{ id: string; type: 'Entrada' | 'Salida'; amount: number; method: string; fee: boolean }> = [];
    payments.forEach((payment, i) => {
      if (payment.method !== 'Crédito') {
        cashWrites.push({ id: servicePaymentCashId(serviceId, i), type: 'Entrada', amount: payment.amount, method: payment.method, fee: false });
      }
      const fee = round2(payment.amount * commissionRate(payment.method));
      if (fee > 0) cashWrites.push({ id: serviceFeeCashId(serviceId, i), type: 'Salida', amount: fee, method: payment.method, fee: true });
    });
    for (const w of cashWrites) {
      if ((await tx.get(doc(db, 'cashDrawerTransactions', w.id))).exists()) throw alreadyCharged();
    }

    const vehicleRef = isNonEmptyString(data.vehicleId) ? doc(db, 'vehicles', data.vehicleId) : null;
    const vehicleSnap = vehicleRef ? await tx.get(vehicleRef) : null;
    const publicRef = doc(db, 'publicServices', isNonEmptyString(data.publicId) ? data.publicId : serviceId);
    const publicSnap = await tx.get(publicRef);
    // Un artículo borrado del inventario no debe tumbar el cobro: solo se descuenta (y se recuerda) lo que existe.
    const stockDiscounted: Record<string, number> = {};
    const stockRefs: Array<[DocumentReference, number]> = [];
    for (const [supplyId, qty] of Object.entries(aggregateServiceSupplies(data.serviceItems))) {
      const ref = doc(db, 'inventoryItems', supplyId);
      if ((await tx.get(ref)).exists()) {
        stockRefs.push([ref, qty]);
        stockDiscounted[supplyId] = qty;
      }
    }

    for (const [ref, qty] of stockRefs) tx.update(ref, { stock: increment(-qty) });

    const update: Record<string, unknown> = {
      status: 'Entregado',
      payments,
      deliveryDateTime,
      cardCommission: paymentsCommission(payments),
      stockDiscounted,
      deliveredByUid: actor.id,
      deliveredByName: actor.name,
      updatedAt: serverTimestamp(),
    };
    if (nextServiceInfo !== undefined) update.nextServiceInfo = nextServiceInfo;
    Object.assign(update, deliveryStageExtras(data, actor, new Date(deliveryDateTime)));
    tx.update(serviceRef, cleanObjectForFirestore(update));
    if (publicSnap.exists()) {
      // La lista blanca (sin pagos: la copia se lee sin login, PIVOT-V20) con la entrega, la etapa final y el próximo
      // servicio; lo que una copia vieja traiga de más se borra.
      const order = { ...data, ...update, id: serviceId };
      const publicData = buildPublicData(order);
      dropStalePublicFields(publicData, publicSnap.data(), order);
      tx.set(publicRef, cleanObjectForFirestore(publicData), { merge: true });
    }
    if (vehicleRef && vehicleSnap?.exists()) {
      const current = toDateValue(vehicleSnap.get('lastServiceDate'));
      if (!current || current < new Date(deliveryDateTime)) tx.update(vehicleRef, { lastServiceDate: deliveryDateTime });
    }

    const folio = displayServiceFolio({ ...data, id: serviceId });
    const cashBase = {
      date: deliveryDateTime,
      userId: actor.id,
      userName: actor.name,
      relatedType: 'Servicio',
      relatedId: serviceId,
      source: 'taller',
      createdAt: serverTimestamp(),
    };
    for (const w of cashWrites) {
      tx.set(doc(db, 'cashDrawerTransactions', w.id), {
        ...cashBase,
        type: w.type,
        amount: w.amount,
        concept: w.fee ? `Comisión Terminal (${w.method}) - Servicio #${folio}` : `Pago de servicio #${folio}`,
        paymentMethod: w.method,
        origin: (w.fee ? 'card_fee' : 'service') satisfies CashOrigin,
      });
    }

    return { ...data, ...update, id: serviceId, updatedAt: deliveryDateTime } as unknown as ServiceRecord;
  });

  const folio = displayServiceFolio(written);
  await logAudit('Pagar', `Entregó y cobró la orden #${folio} por ${formatMXN(written.totalCost)} (${payments.map((p) => p.method).join(', ') || 'sin cobro'}).`, {
    entityType: 'Servicio',
    entityId: serviceId,
    userId: actor.id,
    userName: actor.name,
  });
  return { record: written, deliveryDateTime };
};

export interface CancelServiceInput {
  reason: string;
  actor: CashActor | null;
  /** Quien cancela puede revertir dinero (services:delete + finances:delete_entries). Se revisa contra la orden leída. */
  allowDelivered: boolean;
}

export interface CancelServiceResult {
  alreadyCancelled: boolean;
  wasDelivered: boolean;
  /** Contra-asientos de caja registrados. */
  reversals: number;
}

/**
 * Cancelar una orden (SRV-11, FIN-04): siempre con motivo y autor, en una transacción. Si ya estaba entregada, cada
 * cobro y comisión de caja recibe su contra-asiento (`<id>__rev`, el de Corte 4) con fecha de hoy y el stock que se
 * descontó regresa al inventario; nada se borra. Repetirla no hace nada. Con CFDI vigente no se cancela (BILL-04).
 */
const cancelService = async (serviceId: string, input: CancelServiceInput): Promise<CancelServiceResult> => {
  if (!db) throw new Error('Database not initialized.');
  const actor = requireActor(input.actor);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason) throw new ServiceOrderError('INVALID', 'Escribe el motivo de la cancelación.');
  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const now = new Date().toISOString();

  // Una consulta no puede ir dentro de la transacción: aquí salen los movimientos viejos (ids aleatorios); los de un
  // cobro nuevo se derivan dentro, de los pagos que se leen ahí (ids fijos), así que un cobro que llegue entre esta
  // consulta y la transacción tampoco se escapa.
  const linked = await getDocs(query(collection(db, 'cashDrawerTransactions'), where('relatedId', '==', serviceId)));
  const linkedIds = linked.docs.map((d) => d.id);

  const outcome = await runTransaction(db, async (tx) => {
    const snap = await tx.get(serviceRef);
    if (!snap.exists()) throw new ServiceOrderError('NOT_FOUND', 'La orden ya no existe.');
    const data = snap.data() as Record<string, unknown>;
    if (data.status === 'Cancelado') return { alreadyCancelled: true, wasDelivered: false, reversals: 0, data };
    if (hasActiveInvoice(data)) {
      throw new ServiceOrderError('INVOICED', 'La orden tiene un CFDI vigente: cancélalo primero en Facturación.');
    }
    const wasDelivered = data.status === 'Entregado';
    if (wasDelivered && !input.allowDelivered) {
      throw new ServiceOrderError('NOT_DELIVERABLE', 'La orden ya se entregó y cobró: solo quien puede revertir cobros la cancela.');
    }
    const publicRef = doc(db, 'publicServices', isNonEmptyString(data.publicId) ? data.publicId : serviceId);
    const publicSnap = await tx.get(publicRef);

    const reversals: Array<[DocumentReference, ReturnType<typeof buildReversalData>]> = [];
    const stockRefs: Array<[DocumentReference, number]> = [];
    if (wasDelivered) {
      const ids = new Set(linkedIds);
      const payments = Array.isArray(data.payments) ? data.payments : [];
      payments.forEach((_, i) => {
        ids.add(servicePaymentCashId(serviceId, i));
        ids.add(serviceFeeCashId(serviceId, i));
      });
      for (const id of ids) {
        const original = await tx.get(doc(db, 'cashDrawerTransactions', id));
        if (!original.exists()) continue;
        const tx0: Record<string, unknown> & { id: string } = { ...(original.data() as Record<string, unknown>), id };
        if (tx0.relatedId !== serviceId || isNonEmptyString(tx0.reversalOf)) continue;
        const c = classifyCashTx(tx0);
        if (c.origin === 'legacy_fleet' || !(c.amount > 0)) continue;
        const revRef = doc(db, 'cashDrawerTransactions', reversalDocId(id));
        if ((await tx.get(revRef)).exists()) continue;
        reversals.push([revRef, buildReversalData(tx0, { reason, actor, date: now })]);
      }
      const discounted = data.stockDiscounted && typeof data.stockDiscounted === 'object'
        ? (data.stockDiscounted as Record<string, number>)
        : aggregateServiceSupplies(data.serviceItems);
      for (const [supplyId, qty] of Object.entries(discounted)) {
        if (!(Number(qty) > 0)) continue;
        const ref = doc(db, 'inventoryItems', supplyId);
        if ((await tx.get(ref)).exists()) stockRefs.push([ref, Number(qty)]);
      }
    }

    for (const [ref, data0] of reversals) tx.set(ref, cleanObjectForFirestore({ ...data0, createdAt: serverTimestamp() }));
    for (const [ref, qty] of stockRefs) tx.update(ref, { stock: increment(qty) });
    tx.update(serviceRef, cleanObjectForFirestore({
      status: 'Cancelado',
      cancellationReason: reason,
      cancellationTimestamp: now,
      cancelledByUid: actor.id,
      cancelledByName: actor.name,
      previousStatus: isNonEmptyString(data.status) ? data.status : null,
      updatedAt: serverTimestamp(),
    }));
    if (publicSnap.exists()) tx.set(publicRef, { status: 'Cancelado', updatedAt: serverTimestamp() }, { merge: true });
    return { alreadyCancelled: false, wasDelivered, reversals: reversals.length, data };
  });

  if (!outcome.alreadyCancelled) {
    const folio = displayServiceFolio({ ...outcome.data, id: serviceId });
    const money = outcome.wasDelivered
      ? ` entregada: ${outcome.reversals} contra-asiento${outcome.reversals === 1 ? '' : 's'} de caja y el stock de insumos de regreso`
      : '';
    await logAudit('Cancelar', `Canceló la orden #${folio}${money}. Motivo: ${reason}`, {
      entityType: 'Servicio',
      entityId: serviceId,
      userId: actor.id,
      userName: actor.name,
    });
  }
  return { alreadyCancelled: outcome.alreadyCancelled, wasDelivered: outcome.wasDelivered, reversals: outcome.reversals };
};

/**
 * Borrado físico (D25): solo una cotización (nunca se cobró ni entregó), solo el Superadministrador (lo exigen las
 * reglas) y con bitácora. Una orden se cancela con motivo, no se borra.
 */
const deleteQuote = async (serviceId: string, actorInput: CashActor | null): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');
  const actor = requireActor(actorInput);
  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const data = await runTransaction(db, async (tx) => {
    const snap = await tx.get(serviceRef);
    if (!snap.exists()) throw new ServiceOrderError('NOT_FOUND', 'La cotización ya no existe.');
    const record = snap.data() as Record<string, unknown>;
    const paid = Array.isArray(record.payments) && record.payments.length > 0;
    if (record.status !== 'Cotizacion' || paid || hasActiveInvoice(record)) {
      throw new ServiceOrderError('NOT_DELETABLE', 'Solo se borran cotizaciones sin cobros; una orden se cancela con motivo.');
    }
    const publicIds = new Set([isNonEmptyString(record.publicId) ? record.publicId : serviceId, serviceId]);
    const publicRefs: DocumentReference[] = [];
    for (const id of publicIds) {
      const ref = doc(db, 'publicServices', id);
      const pub = await tx.get(ref);
      if (pub.exists() && (id === record.publicId || pub.get('serviceId') === serviceId)) publicRefs.push(ref);
    }
    for (const ref of publicRefs) tx.delete(ref);
    tx.delete(serviceRef);
    return record;
  });
  await logAudit('Eliminar', `Borró la cotización #${displayServiceFolio({ ...data, id: serviceId })} por ${formatMXN(data.totalCost)}.`, {
    entityType: 'Servicio',
    entityId: serviceId,
    userId: actor.id,
    userName: actor.name,
  });
};

async function promiseClosures(): Promise<string[]> {
  return (await loadWorkshopConfig()).closedDates;
}

function assertPromiseEditable(data: Record<string, unknown>): void {
  if (serviceLineOf(data) !== 'bodywork') {
    throw new ServiceOrderError('INVALID', 'La fecha compromiso solo aplica a órdenes de carrocería.');
  }
  if (data.status === 'Entregado' || data.status === 'Cancelado') {
    throw new ServiceOrderError('INVALID', 'La orden ya está cerrada: su fecha compromiso no cambia.');
  }
}

export interface ServicePromiseResult {
  promisedDeliveryDate: string;
  promiseStartedAt: string;
  promisedBusinessDays: number;
  promiseLog: PromiseLogEntry[];
  /** false si la orden ya tenía promesa y no se escribió nada. */
  changed: boolean;
}

const promiseResultOf = (data: Record<string, unknown>, changed: boolean): ServicePromiseResult => ({
  promisedDeliveryDate: String(data.promisedDeliveryDate ?? ''),
  promiseStartedAt: String(data.promiseStartedAt ?? ''),
  promisedBusinessDays: Number(data.promisedBusinessDays) || 0,
  promiseLog: Array.isArray(data.promiseLog) ? (data.promiseLog as PromiseLogEntry[]) : [],
  changed,
});

/**
 * Registra hoy la autorización de una orden de carrocería que no tiene fecha compromiso (D8): la que se autorizó por
 * fuera del editor o antes de este corte. Si ya tiene promesa no la toca: solo se mueve con motivo.
 */
const fixServicePromise = async (serviceId: string, actorInput: CashActor | null): Promise<ServicePromiseResult> => {
  if (!db) throw new Error('Database not initialized.');
  const actor = requireActor(actorInput);
  const closures = await promiseClosures();
  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const outcome = await runTransaction(db, async (tx) => {
    const snap = await tx.get(serviceRef);
    if (!snap.exists()) throw new ServiceOrderError('NOT_FOUND', 'La orden ya no existe.');
    const data = snap.data() as Record<string, unknown>;
    assertPromiseEditable(data);
    if (hasPromise(data)) return { data, changed: false };
    if (!(AUTHORIZED_STATUSES as readonly unknown[]).includes(data.status)) {
      throw new ServiceOrderError('INVALID', 'La cotización aún no está autorizada: pásala a Agendado o En Taller.');
    }
    const publicRef = publicRefOf(data, serviceId);
    const publicSnap = await tx.get(publicRef);
    const promise = computeServicePromise(new Date(), { closures });
    tx.update(serviceRef, { ...promise, updatedAt: serverTimestamp() });
    // El cliente ve la fecha compromiso en el portal (Corte 12).
    if (publicSnap.exists()) tx.set(publicRef, { ...promise, updatedAt: serverTimestamp() }, { merge: true });
    return { data: { ...data, ...promise }, changed: true };
  });
  if (outcome.changed) {
    await logAudit(
      'Editar',
      `Registró la autorización de la orden #${displayServiceFolio({ ...outcome.data, id: serviceId })}: fecha compromiso ${formatDayKey(String(outcome.data.promisedDeliveryDate), 'dd/MM/yyyy')}.`,
      { entityType: 'Servicio', entityId: serviceId, userId: actor.id, userName: actor.name },
    );
  }
  return promiseResultOf(outcome.data, outcome.changed);
};

/**
 * El taller confirma la cita de una orden Agendada (la que el cliente pidió desde el portal llega «Sin Confirmar»). La
 * copia pública muestra la cita confirmada.
 */
const confirmScheduledAppointment = async (serviceId: string, actorInput: CashActor | null): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');
  const actor = requireActor(actorInput);
  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const outcome = await runTransaction(db, async (tx) => {
    const snap = await tx.get(serviceRef);
    if (!snap.exists()) throw new ServiceOrderError('NOT_FOUND', 'La orden ya no existe.');
    const data = snap.data() as Record<string, unknown>;
    if (data.status !== 'Agendado' || !data.appointmentDateTime) {
      throw new ServiceOrderError('INVALID', 'La orden ya no tiene una cita activa.');
    }
    if (data.appointmentStatus === 'Confirmada') return { data, changed: false };
    const publicRef = publicRefOf(data, serviceId);
    const publicSnap = await tx.get(publicRef);
    tx.update(serviceRef, { appointmentStatus: 'Confirmada', updatedAt: serverTimestamp() });
    if (publicSnap.exists()) tx.set(publicRef, { appointmentStatus: 'Confirmada', updatedAt: serverTimestamp() }, { merge: true });
    return { data, changed: true };
  });
  if (outcome.changed) {
    await logAudit(
      'Editar',
      `Confirmó la cita de la orden #${displayServiceFolio({ ...outcome.data, id: serviceId })}.`,
      { entityType: 'Servicio', entityId: serviceId, userId: actor.id, userName: actor.name },
    );
  }
};

/** Mueve la fecha compromiso con motivo (D8): la fecha vigente más N días hábiles, con su entrada en `promiseLog`. */
const rescheduleServicePromise = async (
  serviceId: string,
  input: { extraBusinessDays: number; reason: string },
  actorInput: CashActor | null,
): Promise<ServicePromiseResult> => {
  if (!db) throw new Error('Database not initialized.');
  const actor = requireActor(actorInput);
  const closures = await promiseClosures();
  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const data = await runTransaction(db, async (tx) => {
    const snap = await tx.get(serviceRef);
    if (!snap.exists()) throw new ServiceOrderError('NOT_FOUND', 'La orden ya no existe.');
    const current = snap.data() as Record<string, unknown>;
    assertPromiseEditable(current);
    let next: ReturnType<typeof reschedulePromise>;
    try {
      next = reschedulePromise({
        current: String(current.promisedDeliveryDate ?? ''),
        extraBusinessDays: input.extraBusinessDays,
        reason: input.reason ?? '',
        actor,
        now: new Date(),
        options: { closures },
      });
    } catch (e) {
      if (e instanceof PromiseError) throw new ServiceOrderError('INVALID', e.message);
      throw e;
    }
    const publicRef = publicRefOf(current, serviceId);
    const publicSnap = await tx.get(publicRef);
    const promiseLog = [...(Array.isArray(current.promiseLog) ? (current.promiseLog as PromiseLogEntry[]) : []), next.entry];
    tx.update(serviceRef, { promisedDeliveryDate: next.promisedDeliveryDate, promiseLog, updatedAt: serverTimestamp() });
    // La copia pública solo lleva la fecha nueva: el motivo y quién la movió (`promiseLog`) son internos.
    if (publicSnap.exists()) tx.set(publicRef, { promisedDeliveryDate: next.promisedDeliveryDate, updatedAt: serverTimestamp() }, { merge: true });
    return { ...current, promisedDeliveryDate: next.promisedDeliveryDate, promiseLog, lastEntry: next.entry };
  });
  const entry = data.lastEntry;
  await logAudit(
    'Editar',
    `Cambió la fecha compromiso de la orden #${displayServiceFolio({ ...data, id: serviceId })} de ${formatDayKey(String(entry.previousDate), 'dd/MM/yyyy')} a ${formatDayKey(entry.newDate, 'dd/MM/yyyy')} (+${entry.extraBusinessDays} días hábiles). Motivo: ${entry.reason}`,
    { entityType: 'Servicio', entityId: serviceId, userId: actor.id, userName: actor.name },
  );
  return promiseResultOf(data, true);
};

export const serviceService = {
  onActiveServicesUpdate,
  onHistoricalServicesUpdate,
  onServicesForVehicleUpdate,
  getDocById,
  saveService,
  updateService,
  completeService,
  cancelService,
  deleteQuote,
  fixServicePromise,
  rescheduleServicePromise,
  confirmScheduledAppointment,
};
