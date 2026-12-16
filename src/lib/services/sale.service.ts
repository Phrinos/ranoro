// src/lib/services/sale.service.ts
// Ventas de mostrador. Registrar, cancelar y abonar a un crédito van en transacción: el stock se valida y se descuenta
// una sola vez, el costo queda congelado en la venta y la caja usa ids fijos (`<venta>__pay_i`, `__fee_i`,
// `__abono_n`) para que un reintento no duplique y una cancelación encuentre todo lo que revertir (D25: nunca se borra
// un movimiento, se revierte con contra-asiento).
import {
  collection,
  doc,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { SaleReceipt } from '@/types';
import { cleanObjectForFirestore } from '../forms';
import { logAudit } from './admin.service';
import { hasActiveInvoice } from './service.service';
import { classifyCashTx, commissionRate, paymentsCommission, type CashOrigin } from '../finance-metrics';
import { buildReversalData, reversalDocId, type CashActor } from '../finance-reversal';
import { formatMXN, round2, toNumber } from '../money';
import { mxDayKey, parseAnyDate } from '../date-mx';
import { normalizePhone } from '../constants/business';
import { PosError } from '../pos/errors';
import { isOwnRetry } from '../pos/retry';
import { aggregateQuantities, isArchivedItem, itemStock, roundQty } from '../pos/inventory-math';
import {
  CREDIT_PAYMENT_METHODS,
  OPEN_CREDIT_STATUSES,
  WALK_IN_CUSTOMER,
  isWalkInCustomer,
  needsPaymentFolio,
  saleCreditState,
  saleLineTotal,
  saleTotals,
  settleSalePayments,
  type CreditPaymentMethod,
  type CreditPaymentRecord,
  type CreditStatus,
} from '../pos/sale-math';

type Loose = Record<string, unknown>;

export const salePaymentCashId = (saleId: string, index: number) => `${saleId}__pay_${index}`;
export const saleFeeCashId = (saleId: string, index: number) => `${saleId}__fee_${index}`;
export const creditPaymentCashId = (saleId: string, index: number) => `${saleId}__abono_${index}`;
export const creditFeeCashId = (saleId: string, index: number) => `${saleId}__abono_${index}_fee`;

/** Llave de un intento de abono: el diálogo la genera una vez y la reusa en cada reintento (no hay lectura). */
const newPaymentRequestId = (): string => doc(collection(db, 'cashDrawerTransactions')).id;

// El portal pone `invoicingLockAt` (hora del servidor) mientras Facturapi timbra; con margen sobre su TTL de 90 s por si
// el reloj de la caja va adelantado.
const INVOICING_LOCK_MS = 5 * 60_000;
const isBeingInvoiced = (data: Loose, now: Date): boolean => {
  const lock = data.invoicingLockAt as { toMillis?: () => number } | null | undefined;
  const ms = typeof lock?.toMillis === 'function' ? lock.toMillis() : 0;
  return ms > 0 && now.getTime() - ms < INVOICING_LOCK_MS;
};

function requireActor(actor: CashActor | null | undefined): CashActor {
  if (!actor?.id) throw new PosError('NO_ACTOR', 'No hay sesión activa.');
  return { id: actor.id, name: actor.name ?? '' };
}

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

// ── Lecturas ─────────────────────────────────────────────────────────────────
/** Ventas con crédito abierto (D19). Las ventas a crédito anteriores al Corte 10 aparecen tras `scripts/marcar-credito-pos.ts`. */
const onOpenCreditSales = (
  callback: (sales: SaleReceipt[]) => void,
  onError?: (error: Error) => void,
): (() => void) =>
  onSnapshot(
    query(collection(db, 'sales'), where('creditStatus', 'in', [...OPEN_CREDIT_STATUSES]), limit(500)),
    (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as Loose), id: d.id }) as SaleReceipt)),
    (err) => {
      console.warn('[sales] crédito abierto:', err.message);
      onError?.(err);
    },
  );

// ── Registrar ────────────────────────────────────────────────────────────────
export interface SaleLineInput {
  inventoryItemId?: string | null;
  itemName?: string;
  quantity: number;
  /** Precio unitario al cliente, con IVA. */
  unitPrice: number;
}

export interface RegisterSaleInput {
  /** Id del ticket generado al abrir el formulario: un reintento con el mismo id no registra otra venta. */
  saleId: string;
  items: ReadonlyArray<SaleLineInput>;
  payments: ReadonlyArray<{ method?: unknown; amount?: unknown; folio?: unknown }>;
  customerName?: string | null;
  customerPhone?: string | null;
  actor: CashActor | null;
}

export interface RegisterSaleResult {
  sale: SaleReceipt;
  /** La venta ya existía (reintento): no se volvió a cobrar ni a descontar stock. */
  alreadyRegistered: boolean;
}

/**
 * Registra una venta (POS-V04, POS-11, POS-20, POS-29). En una transacción lee cada artículo: si no existe, está
 * archivado o no alcanza el stock, aborta; si no, congela el costo de cada renglón (`unitCost`, `totalCost`,
 * `costBasis: 'frozen'`), descuenta el stock con `increment` y guarda cuánto en `stockDiscounted`, asienta los pagos
 * (cambio solo del efectivo) y escribe la caja con ids fijos. Lo cobrado a «Crédito» queda como saldo del cliente.
 */
const registerSale = async (input: RegisterSaleInput): Promise<RegisterSaleResult> => {
  const actor = requireActor(input.actor);
  const saleId = input.saleId?.trim();
  if (!saleId) throw new PosError('INVALID', 'Falta el folio de la venta.');
  const lines = (input.items ?? []).map((l) => ({
    inventoryItemId: isNonEmptyString(l.inventoryItemId) ? l.inventoryItemId : '',
    itemName: isNonEmptyString(l.itemName) ? l.itemName.trim() : '',
    quantity: roundQty(toNumber(l.quantity)),
    unitPrice: round2(toNumber(l.unitPrice, NaN)),
  }));
  if (lines.length === 0) throw new PosError('INVALID', 'Agrega al menos un artículo a la venta.');
  for (const l of lines) {
    if (!l.inventoryItemId) throw new PosError('INVALID', 'Cada renglón debe ser un artículo del inventario.');
    if (!(l.quantity > 0)) throw new PosError('INVALID', `La cantidad de «${l.itemName || 'un artículo'}» debe ser mayor a 0.`);
    if (!Number.isFinite(l.unitPrice) || l.unitPrice < 0) throw new PosError('INVALID', `El precio de «${l.itemName || 'un artículo'}» no es válido.`);
  }
  const totals = saleTotals(lines);
  const settled = settleSalePayments(input.payments, totals.total);
  const customerName = isNonEmptyString(input.customerName) ? input.customerName.trim() : WALK_IN_CUSTOMER;
  if (settled.creditAmount > 0 && isWalkInCustomer(customerName)) {
    throw new PosError('INVALID', 'Para vender a crédito escribe el nombre del cliente: así se le da seguimiento a su saldo.');
  }
  const rawPhone = isNonEmptyString(input.customerPhone) ? input.customerPhone.trim() : '';
  const customerPhone = rawPhone ? normalizePhone(rawPhone) : null;
  if (rawPhone && !customerPhone) throw new PosError('INVALID', 'El teléfono del cliente debe tener 10 dígitos.');

  const saleRef = doc(db, 'sales', saleId);
  const now = new Date().toISOString();
  const wanted = aggregateQuantities(lines.map((l) => ({ id: l.inventoryItemId, quantity: l.quantity })));

  const outcome = await runTransaction(db, async (tx) => {
    const existing = await tx.get(saleRef);
    if (existing.exists()) return { sale: { ...(existing.data() as Loose), id: saleId } as SaleReceipt, alreadyRegistered: true };

    const itemData = new Map<string, Loose>();
    for (const id of Object.keys(wanted)) {
      const snap = await tx.get(doc(db, 'inventoryItems', id));
      const name = lines.find((l) => l.inventoryItemId === id)?.itemName || 'un artículo';
      if (!snap.exists() || isArchivedItem(snap.data() as Loose)) {
        throw new PosError('ITEM_NOT_FOUND', `«${name}» ya no está en el inventario. Quítalo de la venta.`);
      }
      const data = snap.data() as Loose;
      if (!data.isService && itemStock(data) < wanted[id]) {
        throw new PosError('INSUFFICIENT_STOCK', `Solo hay ${itemStock(data)} de «${name}» y la venta pide ${wanted[id]}. Ajusta el stock en Inventario si es un error.`);
      }
      itemData.set(id, data);
    }

    const cashWrites: Array<{ id: string; type: 'Entrada' | 'Salida'; amount: number; method: string; folio?: string; fee: boolean }> = [];
    settled.payments.forEach((p, i) => {
      if (p.method !== 'Crédito') cashWrites.push({ id: salePaymentCashId(saleId, i), type: 'Entrada', amount: p.amount, method: p.method, folio: p.folio, fee: false });
      const fee = round2(p.amount * commissionRate(p.method));
      if (fee > 0) cashWrites.push({ id: saleFeeCashId(saleId, i), type: 'Salida', amount: fee, method: p.method, fee: true });
    });
    for (const w of cashWrites) {
      if ((await tx.get(doc(db, 'cashDrawerTransactions', w.id))).exists()) {
        throw new PosError('NOT_ALLOWED', 'Ya hay movimientos de caja con este folio de venta. Vuelve a abrir la venta.');
      }
    }

    const items = lines.map((l) => {
      const data = itemData.get(l.inventoryItemId) as Loose;
      const isService = data.isService === true;
      const unitCost = round2(toNumber(data.costPrice ?? data.unitPrice ?? data.purchasePrice));
      const totalPrice = saleLineTotal(l.quantity, l.unitPrice);
      return {
        itemId: l.inventoryItemId,
        inventoryItemId: l.inventoryItemId,
        itemName: l.itemName || String(data.name ?? ''),
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        totalPrice,
        total: totalPrice,
        unitCost,
        isService,
      };
    });
    const totalCost = round2(items.reduce((s, it) => (it.isService ? s : s + it.unitCost * it.quantity), 0));
    const stockDiscounted: Record<string, number> = {};
    for (const [id, qty] of Object.entries(wanted)) if (itemData.get(id)?.isService !== true) stockDiscounted[id] = qty;

    const payments = settled.payments.map((p) => ({ ...p, date: now }));
    const sale: Loose = {
      saleDate: now,
      items,
      subTotal: totals.subTotal,
      tax: totals.tax,
      totalAmount: totals.total,
      totalCost,
      costBasis: 'frozen',
      payments,
      cardCommission: paymentsCommission(payments),
      cashReceived: settled.cashReceived,
      changeGiven: settled.change,
      customerName,
      customerPhone,
      registeredById: actor.id,
      registeredByName: actor.name,
      status: 'Completado',
      stockDiscounted,
      createdAt: serverTimestamp(),
    };
    if (settled.creditAmount > 0) {
      Object.assign(sale, { creditAmount: settled.creditAmount, creditPaid: 0, creditPayments: [], creditStatus: 'Pendiente' satisfies CreditStatus });
    }

    tx.set(saleRef, cleanObjectForFirestore(sale));
    for (const [id, qty] of Object.entries(stockDiscounted)) {
      tx.update(doc(db, 'inventoryItems', id), { stock: increment(-qty), updatedAt: serverTimestamp() });
      tx.set(doc(collection(db, 'inventoryMovements')), {
        itemId: id,
        itemName: items.find((it) => it.inventoryItemId === id)?.itemName ?? '',
        saleId,
        type: 'sale',
        quantityChanged: -qty,
        date: now,
        userId: actor.id,
        userName: actor.name,
      });
    }
    const cashBase = { date: now, userId: actor.id, userName: actor.name, relatedType: 'Venta', relatedId: saleId, source: 'taller', createdAt: serverTimestamp() };
    for (const w of cashWrites) {
      tx.set(doc(db, 'cashDrawerTransactions', w.id), cleanObjectForFirestore({
        ...cashBase,
        type: w.type,
        amount: w.amount,
        concept: w.fee ? `Comisión Terminal (${w.method}) - Venta POS #${saleId}` : `Venta POS #${saleId}`,
        paymentMethod: w.method,
        folio: w.folio ?? null,
        origin: (w.fee ? 'card_fee' : 'sale') satisfies CashOrigin,
      }));
    }
    return { sale: { ...sale, createdAt: now, id: saleId } as unknown as SaleReceipt, alreadyRegistered: false };
  });

  if (!outcome.alreadyRegistered) {
    const credit = settled.creditAmount > 0 ? ` (${formatMXN(settled.creditAmount)} a crédito de ${customerName})` : '';
    await logAudit('Registrar', `Registró la venta POS #${saleId} por ${formatMXN(totals.total)}${credit}.`, {
      entityType: 'Venta',
      entityId: saleId,
      userId: actor.id,
      userName: actor.name,
    });
  }
  return outcome;
};

// ── Cancelar ─────────────────────────────────────────────────────────────────
export interface CancelSaleInput {
  reason: string;
  actor: CashActor | null;
  /** Quien cancela puede revertir dinero de otro día (pos:delete_sale + finances:delete_entries). D25: el Asesor solo cancela las del día. */
  allowPastDays: boolean;
}

export interface CancelSaleResult {
  alreadyCancelled: boolean;
  reversals: number;
  /** Artículos que ya no existen y no recibieron su stock de regreso. */
  stockNotRestored: string[];
}

export const isSameMxDay = (value: unknown, now: Date = new Date()): boolean => {
  const d = parseAnyDate(value);
  return !!d && mxDayKey(d) === mxDayKey(now);
};

const isPermissionDenied = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'permission-denied';

/** La venta tal como está en el servidor (sin caché); null si no existe o no se pudo leer. */
const readSaleFromServer = async (saleRef: DocumentReference): Promise<Loose | null> => {
  const snap = await getDocFromServer(saleRef).catch(() => null);
  return snap?.exists() ? (snap.data() as Loose) : null;
};

/**
 * Cancela una venta (POS-04, FIN-V03, BILL-04, D25): con motivo y autor, en una transacción. Cada cobro, comisión y
 * abono de caja recibe su contra-asiento (`<id>__rev`) con fecha de hoy y el stock descontado regresa una sola vez:
 * dos cancelaciones a la vez → la segunda relee la venta ya cancelada y no hace nada. Con CFDI vigente no se cancela.
 */
const cancelSale = async (saleId: string, input: CancelSaleInput): Promise<CancelSaleResult> => {
  const actor = requireActor(input.actor);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason) throw new PosError('INVALID', 'Escribe el motivo de la cancelación.');
  const saleRef = doc(db, 'sales', saleId);
  const now = new Date();
  const nowIso = now.toISOString();

  // Una consulta no puede ir dentro de la transacción: aquí salen los movimientos viejos (ids aleatorios); los nuevos se
  // derivan dentro de los pagos y abonos que se leen ahí.
  const linked = await getDocs(query(collection(db, 'cashDrawerTransactions'), where('relatedId', '==', saleId)));
  const linkedIds = linked.docs.map((d) => d.id);

  type CancelOutcome = { alreadyCancelled: boolean; reversals: number; stockNotRestored: string[]; data: Loose };
  const cancelledOutcome = (data: Loose): CancelOutcome => {
    // Mismo autor y motivo recién: es esta misma petición, cuyo commit se aplicó y cuya respuesta se perdió.
    const own = isOwnRetry({ byUid: data.cancelledByUid, reason: data.cancellationReason, at: data.cancellationTimestamp }, actor.id, reason, now);
    return {
      alreadyCancelled: !own,
      reversals: own ? toNumber(data.cancellationReversals) : 0,
      stockNotRestored: own && Array.isArray(data.stockNotRestored) ? data.stockNotRestored.map(String) : [],
      data,
    };
  };

  const transaction = runTransaction(db, async (tx): Promise<CancelOutcome> => {
    const snap = await tx.get(saleRef);
    if (!snap.exists()) throw new PosError('NOT_FOUND', 'La venta ya no existe.');
    const data = snap.data() as Loose;
    if (data.status === 'Cancelado') return cancelledOutcome(data);
    if (hasActiveInvoice(data)) throw new PosError('INVOICED', 'La venta tiene un CFDI vigente o en proceso: cancélalo o concílialo primero en Facturación.');
    if (isBeingInvoiced(data, now)) throw new PosError('INVOICED', 'El cliente está facturando esta venta en este momento. Espera unos minutos y vuelve a intentarlo.');
    if (!input.allowPastDays && !isSameMxDay(data.saleDate, now)) {
      throw new PosError('NOT_ALLOWED', 'Solo las ventas de hoy se pueden cancelar. Una de otro día la cancela el Superadministrador.');
    }

    const ids = new Set(linkedIds);
    const payments = Array.isArray(data.payments) ? data.payments : [];
    payments.forEach((_, i) => {
      ids.add(salePaymentCashId(saleId, i));
      ids.add(saleFeeCashId(saleId, i));
    });
    const abonos = Array.isArray(data.creditPayments) ? data.creditPayments : [];
    abonos.forEach((_, n) => {
      ids.add(creditPaymentCashId(saleId, n));
      ids.add(creditFeeCashId(saleId, n));
    });
    const reversals: Array<[DocumentReference, ReturnType<typeof buildReversalData>]> = [];
    for (const id of ids) {
      const original = await tx.get(doc(db, 'cashDrawerTransactions', id));
      if (!original.exists()) continue;
      const tx0: Loose & { id: string } = { ...(original.data() as Loose), id };
      if (tx0.relatedId !== saleId || isNonEmptyString(tx0.reversalOf)) continue;
      const c = classifyCashTx(tx0);
      if (c.origin === 'legacy_fleet' || !(c.amount > 0)) continue;
      const revRef = doc(db, 'cashDrawerTransactions', reversalDocId(id));
      if ((await tx.get(revRef)).exists()) continue;
      reversals.push([revRef, buildReversalData(tx0, { reason, actor, date: nowIso })]);
    }

    const discounted: Record<string, number> =
      data.stockDiscounted && typeof data.stockDiscounted === 'object'
        ? (data.stockDiscounted as Record<string, number>)
        : aggregateQuantities(
            (Array.isArray(data.items) ? (data.items as Loose[]) : [])
              .filter((it) => !it?.isService)
              .map((it) => ({ id: it?.inventoryItemId ?? it?.itemId, quantity: it?.quantity })),
          );
    const restore: Array<[string, number, string]> = [];
    const stockNotRestored: string[] = [];
    for (const [itemId, qty] of Object.entries(discounted)) {
      if (!(toNumber(qty) > 0)) continue;
      const itemSnap = await tx.get(doc(db, 'inventoryItems', itemId));
      if (itemSnap.exists()) restore.push([itemId, toNumber(qty), String(itemSnap.get('name') ?? '')]);
      else stockNotRestored.push(itemId);
    }

    for (const [ref, rev] of reversals) tx.set(ref, cleanObjectForFirestore({ ...rev, createdAt: serverTimestamp() }));
    for (const [itemId, qty, name] of restore) {
      tx.update(doc(db, 'inventoryItems', itemId), { stock: increment(qty), updatedAt: serverTimestamp() });
      tx.set(doc(collection(db, 'inventoryMovements')), {
        itemId,
        itemName: name,
        saleId,
        type: 'sale_cancel',
        quantityChanged: qty,
        date: nowIso,
        userId: actor.id,
        userName: actor.name,
      });
    }
    const update: Loose = {
      status: 'Cancelado',
      cancellationReason: reason,
      cancellationTimestamp: nowIso,
      cancelledByUid: actor.id,
      cancelledByName: actor.name,
      cancellationReversals: reversals.length,
      updatedAt: serverTimestamp(),
    };
    if (saleCreditState(data).status) update.creditStatus = 'Cancelado' satisfies CreditStatus;
    if (stockNotRestored.length) update.stockNotRestored = stockNotRestored;
    tx.update(saleRef, cleanObjectForFirestore(update));
    return { alreadyCancelled: false, reversals: reversals.length, stockNotRestored, data };
  });
  // Dos cancelaciones a la vez de quien no es Superadministrador: las reglas evalúan la segunda contra la venta ya
  // cancelada y la niegan con permission-denied, que la transacción no reintenta. Si al releerla ya está cancelada, es lo
  // mismo que el reintento del Superadministrador: «ya estaba cancelada».
  const outcome = await transaction.catch(async (e: unknown): Promise<CancelOutcome> => {
    if (!isPermissionDenied(e)) throw e;
    const fresh = await readSaleFromServer(saleRef);
    if (fresh?.status !== 'Cancelado') throw e;
    return cancelledOutcome(fresh);
  });

  if (!outcome.alreadyCancelled) {
    const money = outcome.reversals ? `: ${outcome.reversals} contra-asiento${outcome.reversals === 1 ? '' : 's'} de caja` : '';
    const missing = outcome.stockNotRestored.length ? ` (${outcome.stockNotRestored.length} artículo(s) ya no existían y no recibieron stock)` : '';
    await logAudit('Cancelar', `Canceló la venta POS #${saleId} por ${formatMXN(outcome.data.totalAmount)}${money}${missing}. Motivo: ${reason}`, {
      entityType: 'Venta',
      entityId: saleId,
      userId: actor.id,
      userName: actor.name,
    });
  }
  return { alreadyCancelled: outcome.alreadyCancelled, reversals: outcome.reversals, stockNotRestored: outcome.stockNotRestored };
};

// ── Abonos a crédito (D19) ───────────────────────────────────────────────────
export interface CreditPaymentInput {
  /** De `newPaymentRequestId`, fija por intento: un reintento (también el automático de la transacción) no duplica. */
  requestId: string;
  amount: number;
  method: CreditPaymentMethod;
  folio?: string;
  note?: string;
  actor: CashActor | null;
}

export interface CreditPaymentResult {
  pending: number;
  status: CreditStatus;
  alreadyRegistered: boolean;
}

/**
 * Abono del cliente a una venta a crédito: entra a caja el día del abono (`origin: 'customer_payment'`, no es ingreso
 * nuevo: la venta ya contó el día que se hizo) y baja su saldo. No se abona más de lo pendiente.
 */
const registerCreditPayment = async (saleId: string, input: CreditPaymentInput): Promise<CreditPaymentResult> => {
  const actor = requireActor(input.actor);
  const amount = round2(toNumber(input.amount, NaN));
  if (!(amount > 0)) throw new PosError('INVALID', 'El abono debe ser mayor a $0.');
  if (!isNonEmptyString(input.requestId)) throw new PosError('INVALID', 'Falta la llave del abono.');
  const requestId = input.requestId;
  if (!(CREDIT_PAYMENT_METHODS as readonly string[]).includes(input.method)) throw new PosError('INVALID', 'Método de pago inválido.');
  const folio = isNonEmptyString(input.folio) ? input.folio.trim() : '';
  if (needsPaymentFolio(input.method) && !folio) throw new PosError('INVALID', `Falta el folio o referencia del abono con ${input.method}.`);
  const note = isNonEmptyString(input.note) ? input.note.trim() : '';
  const saleRef = doc(db, 'sales', saleId);
  const nowIso = new Date().toISOString();

  type CreditOutcome = { pending: number; status: CreditStatus; customer: string; alreadyRegistered: boolean; recorded: { amount: number; method: string } };
  // Esta misma petición ya se guardó (respuesta perdida): se reporta y se audita lo que quedó, no lo que se reenvió.
  const registeredOutcome = (data: Loose, prior: CreditPaymentRecord): CreditOutcome => {
    const state = saleCreditState(data);
    return { pending: state.pending, status: state.status as CreditStatus, customer: String(data.customerName ?? ''), alreadyRegistered: true, recorded: { amount: toNumber(prior.amount), method: String(prior.method) } };
  };

  let attemptedCount = -1;
  const attempt = () => runTransaction(db, async (tx): Promise<CreditOutcome> => {
    const snap = await tx.get(saleRef);
    if (!snap.exists()) throw new PosError('NOT_FOUND', 'La venta ya no existe.');
    const data = snap.data() as Loose;
    if (data.status === 'Cancelado') throw new PosError('CANCELLED', 'La venta está cancelada.');
    const customer = String(data.customerName ?? '');
    const list = Array.isArray(data.creditPayments) ? (data.creditPayments as CreditPaymentRecord[]) : [];
    attemptedCount = list.length;
    const state = saleCreditState(data);
    const prior = list.find((p) => p?.requestId === requestId);
    if (prior) return registeredOutcome(data, prior);
    if (!(state.pending > 0)) throw new PosError('OVERPAID', 'Esta venta ya no tiene saldo pendiente.');
    if (amount > state.pending + 0.005) throw new PosError('OVERPAID', `El abono pasa del saldo pendiente (${formatMXN(state.pending)}).`);

    const n = list.length;
    const payRef = doc(db, 'cashDrawerTransactions', creditPaymentCashId(saleId, n));
    const feeRef = doc(db, 'cashDrawerTransactions', creditFeeCashId(saleId, n));
    if ((await tx.get(payRef)).exists() || (await tx.get(feeRef)).exists()) {
      throw new PosError('NOT_ALLOWED', 'Ya hay un abono con ese número en caja. Vuelve a abrir la venta.');
    }
    const record: CreditPaymentRecord = { id: payRef.id, requestId, amount, method: input.method, date: nowIso, userId: actor.id, userName: actor.name, ...(folio ? { folio } : {}), ...(note ? { note } : {}) };
    const nextList = [...list, record];
    const paid = round2(nextList.reduce((s, p) => s + toNumber(p.amount), 0));
    const next = saleCreditState({ ...data, creditPayments: nextList });

    const cashBase = { date: nowIso, userId: actor.id, userName: actor.name, relatedType: 'Venta', relatedId: saleId, source: 'taller', createdAt: serverTimestamp() };
    tx.set(payRef, cleanObjectForFirestore({
      ...cashBase,
      type: 'Entrada',
      amount,
      concept: `Abono de ${String(data.customerName ?? 'cliente')} - Venta POS #${saleId}`,
      paymentMethod: input.method,
      folio: folio || null,
      notes: note,
      origin: 'customer_payment' satisfies CashOrigin,
    }));
    const fee = round2(amount * commissionRate(input.method));
    if (fee > 0) {
      tx.set(feeRef, cleanObjectForFirestore({
        ...cashBase,
        type: 'Salida',
        amount: fee,
        concept: `Comisión Terminal (${input.method}) - Abono venta POS #${saleId}`,
        paymentMethod: input.method,
        origin: 'card_fee' satisfies CashOrigin,
      }));
    }
    tx.update(saleRef, cleanObjectForFirestore({
      creditPayments: nextList,
      creditPaid: paid,
      creditStatus: next.status,
      lastCreditPaymentAt: nowIso,
      updatedAt: serverTimestamp(),
    }));
    return { pending: next.pending, status: next.status as CreditStatus, customer, alreadyRegistered: false, recorded: { amount, method: input.method as string } };
  });

  // Dos abonos a la vez de quien no es Superadministrador: el segundo llega con el número de abono que ya ocupó el primero
  // y las reglas lo niegan con permission-denied, que la transacción no reintenta. Se relee la venta: si este abono ya
  // quedó, se responde como al reintento; si entró otro, se vuelve a intentar con el número siguiente.
  const register = async (): Promise<CreditOutcome> => {
    for (let tries = 0; ; tries++) {
      try {
        return await attempt();
      } catch (e) {
        if (!isPermissionDenied(e) || tries >= 2) throw e;
        const fresh = await readSaleFromServer(saleRef);
        const list = fresh && Array.isArray(fresh.creditPayments) ? (fresh.creditPayments as CreditPaymentRecord[]) : null;
        const prior = list?.find((p) => p?.requestId === requestId);
        if (fresh && prior) return registeredOutcome(fresh, prior);
        if (!list || list.length === attemptedCount) throw e;
      }
    }
  };
  const result = await register();


  await logAudit('Pagar', `Registró un abono de ${formatMXN(result.recorded.amount)} (${result.recorded.method}) a la venta POS #${saleId} de ${result.customer || 'cliente'}. Saldo: ${formatMXN(result.pending)}.`, {
    entityType: 'Venta',
    entityId: saleId,
    userId: actor.id,
    userName: actor.name,
  });
  return { pending: result.pending, status: result.status, alreadyRegistered: result.alreadyRegistered };
};

export const saleService = {
  newPaymentRequestId,
  onOpenCreditSales,
  registerSale,
  cancelSale,
  registerCreditPayment,
};
