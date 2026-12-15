// src/lib/services/purchase.service.ts
// Compras a proveedor y cuentas por pagar. Registrar, anular y pagar van en transacción. Solo el efectivo toca la caja
// del taller (la tarjeta y la transferencia salen del banco); los ids de caja son fijos (`<compra>__pay`,
// `<cuenta>__pay_n`) y anular revierte con contra-asiento (D25), nunca borra.
import {
  collection,
  doc,
  getDoc,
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
import type { PayableAccount } from '@/types';
import { cleanObjectForFirestore } from '../forms';
import { logAudit } from './admin.service';
import { classifyCashTx, type CashOrigin } from '../finance-metrics';
import { buildReversalData, reversalDocId, type CashActor } from '../finance-reversal';
import { formatMXN, round2, toNumber } from '../money';
import { PosError } from '../pos/errors';
import { isOwnRetry } from '../pos/retry';
import { aggregateQuantities, isArchivedItem, roundQty } from '../pos/inventory-math';
import {
  OPEN_PAYABLE_STATUSES,
  PURCHASE_PAYMENT_METHODS,
  SUPPLIER_PAYMENT_METHODS,
  dueDateKeyFromPicker,
  isCashMethod,
  isCreditPurchaseMethod,
  payableState,
  purchaseDateFromPicker,
  type PayableStatus,
  type PurchasePaymentMethod,
  type SupplierPaymentMethod,
} from '../pos/purchase-math';

type Loose = Record<string, unknown>;

export const purchaseCashId = (purchaseId: string) => `${purchaseId}__pay`;
export const supplierPaymentCashId = (accountId: string, index: number) => `${accountId}__pay_${index}`;

function requireActor(actor: CashActor | null | undefined): CashActor {
  if (!actor?.id) throw new PosError('NO_ACTOR', 'No hay sesión activa.');
  return { id: actor.id, name: actor.name ?? '' };
}

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

// ── Lecturas ─────────────────────────────────────────────────────────────────
/** Cuentas por pagar abiertas (incluye las viejas con estado en inglés). */
const onOpenPayables = (callback: (accounts: PayableAccount[]) => void, onError?: (error: Error) => void): (() => void) =>
  onSnapshot(
    query(collection(db, 'payableAccounts'), where('status', 'in', [...OPEN_PAYABLE_STATUSES]), limit(500)),
    (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as Loose), id: d.id }) as PayableAccount)),
    (err) => {
      console.warn('[payableAccounts] abiertas:', err.message);
      onError?.(err);
    },
  );

/** Id para una compra nueva, generado al abrir el diálogo: si el registro se reintenta, no se duplica. */
const newPurchaseId = (): string => doc(collection(db, 'purchases')).id;
/** Llave de un intento de pago a proveedor: el diálogo la genera una vez y la reusa en cada reintento. */
const newPaymentRequestId = (): string => doc(collection(db, 'payableAccounts')).id;

const getPayable = async (accountId: string): Promise<(PayableAccount & Loose) | null> => {
  const snap = await getDoc(doc(db, 'payableAccounts', accountId));
  return snap.exists() ? ({ ...(snap.data() as Loose), id: snap.id } as PayableAccount & Loose) : null;
};

// ── Registrar ────────────────────────────────────────────────────────────────
export interface PurchaseLineInput {
  inventoryItemId: string;
  itemName?: string;
  quantity: number;
  purchasePrice: number;
  /** Nuevo precio de venta; vacío o 0 no cambia el del artículo (POS-V06). */
  sellingPrice?: number | null;
}

export interface RegisterPurchaseInput {
  /** Id generado al abrir el diálogo: un reintento con el mismo id no registra otra compra. */
  purchaseId?: string;
  supplierId: string;
  invoiceId?: string;
  purchaseDate?: Date | string | null;
  items: ReadonlyArray<PurchaseLineInput>;
  paymentMethod: string;
  dueDate?: Date | string | null;
  invoiceTotal?: number | null;
  subtotal?: number | null;
  taxes?: number | null;
  discounts?: number | null;
  note?: string | null;
}

export interface RegisterPurchaseResult {
  purchaseId: string;
  alreadyRegistered: boolean;
}

const optionalMoney = (v: unknown): number | null => {
  const n = toNumber(v, NaN);
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
};

/**
 * Registra una compra (POS-01, POS-06, POS-V05, POS-V06, FIN-V04). En una transacción lee el proveedor y cada artículo
 * (si falta uno, aborta), suma el stock con `increment`, actualiza el costo y, solo si se capturó, el precio de venta.
 * A crédito crea la cuenta por pagar (mismo id que la compra) con su vencimiento y sube la deuda del proveedor; en
 * efectivo, una salida de caja; con tarjeta o transferencia, nada en caja.
 */
const registerPurchase = async (input: RegisterPurchaseInput, actorInput: CashActor | null): Promise<RegisterPurchaseResult> => {
  const actor = requireActor(actorInput);
  if (!isNonEmptyString(input.supplierId)) throw new PosError('INVALID', 'Falta el proveedor de la compra.');
  const method = String(input.paymentMethod ?? '');
  if (!(PURCHASE_PAYMENT_METHODS as readonly string[]).includes(method)) throw new PosError('INVALID', 'Selecciona un método de pago válido.');
  const lines = (input.items ?? []).map((l) => ({
    inventoryItemId: isNonEmptyString(l.inventoryItemId) ? l.inventoryItemId : '',
    itemName: isNonEmptyString(l.itemName) ? l.itemName.trim() : '',
    quantity: roundQty(toNumber(l.quantity)),
    purchasePrice: round2(toNumber(l.purchasePrice, NaN)),
    sellingPrice: toNumber(l.sellingPrice) > 0 ? round2(toNumber(l.sellingPrice)) : null,
  }));
  if (lines.length === 0) throw new PosError('INVALID', 'La compra debe incluir al menos un artículo.');
  for (const l of lines) {
    if (!l.inventoryItemId) throw new PosError('INVALID', 'Cada renglón debe ser un artículo del inventario.');
    if (!(l.quantity > 0)) throw new PosError('INVALID', `La cantidad de «${l.itemName || 'un artículo'}» debe ser mayor a 0.`);
    if (!Number.isFinite(l.purchasePrice) || l.purchasePrice < 0) throw new PosError('INVALID', `El costo de «${l.itemName || 'un artículo'}» no es válido.`);
  }
  const invoiceDate = purchaseDateFromPicker(input.purchaseDate ?? null);
  const credit = isCreditPurchaseMethod(method);
  const dueDate = credit ? dueDateKeyFromPicker(input.dueDate ?? null, invoiceDate) : null;
  const itemsTotal = round2(lines.reduce((s, l) => s + l.purchasePrice * l.quantity, 0));
  const declared = optionalMoney(input.invoiceTotal);
  const invoiceTotal = declared && declared > 0 ? declared : itemsTotal;
  if (!(invoiceTotal > 0)) throw new PosError('INVALID', 'El total de la compra debe ser mayor a $0.');
  const taxes = optionalMoney(input.taxes);
  if (taxes !== null && taxes >= invoiceTotal) throw new PosError('INVALID', 'El IVA no puede ser igual o mayor al total.');
  const note = isNonEmptyString(input.note) ? input.note.trim() : '';
  const invoiceId = isNonEmptyString(input.invoiceId) ? input.invoiceId.trim() : '';

  const purchaseRef = isNonEmptyString(input.purchaseId) ? doc(db, 'purchases', input.purchaseId) : doc(collection(db, 'purchases'));
  const purchaseId = purchaseRef.id;
  const supplierRef = doc(db, 'suppliers', input.supplierId);
  const payableRef = credit ? doc(db, 'payableAccounts', purchaseId) : null;
  const cashRef = isCashMethod(method) ? doc(db, 'cashDrawerTransactions', purchaseCashId(purchaseId)) : null;
  const quantities = aggregateQuantities(lines.map((l) => ({ id: l.inventoryItemId, quantity: l.quantity })));

  const outcome = await runTransaction(db, async (tx) => {
    if ((await tx.get(purchaseRef)).exists()) return { alreadyRegistered: true, supplierName: '' };
    const supplierSnap = await tx.get(supplierRef);
    if (!supplierSnap.exists()) throw new PosError('NOT_FOUND', 'El proveedor ya no existe.');
    const supplierName = String(supplierSnap.get('name') ?? '');
    const names = new Map<string, string>();
    for (const id of Object.keys(quantities)) {
      const snap = await tx.get(doc(db, 'inventoryItems', id));
      const label = lines.find((l) => l.inventoryItemId === id)?.itemName || 'un artículo';
      if (!snap.exists() || isArchivedItem(snap.data() as Loose)) throw new PosError('ITEM_NOT_FOUND', `«${label}» ya no está en el inventario.`);
      if (snap.get('isService') === true) throw new PosError('INVALID', `«${label}» es un servicio: no se compra ni lleva stock.`);
      names.set(id, String(snap.get('name') ?? label));
    }
    if (payableRef && (await tx.get(payableRef)).exists()) throw new PosError('NOT_ALLOWED', 'Ya hay una cuenta por pagar con este folio de compra.');
    if (cashRef && (await tx.get(cashRef)).exists()) throw new PosError('NOT_ALLOWED', 'Ya hay un movimiento de caja con este folio de compra.');

    // El último renglón de un artículo repetido fija su costo y precio, igual que antes.
    const prices = new Map<string, { cost: number; sale: number | null }>();
    for (const l of lines) prices.set(l.inventoryItemId, { cost: l.purchasePrice, sale: l.sellingPrice ?? prices.get(l.inventoryItemId)?.sale ?? null });
    for (const [id, qty] of Object.entries(quantities)) {
      const p = prices.get(id)!;
      tx.update(doc(db, 'inventoryItems', id), {
        stock: increment(qty),
        costPrice: p.cost,
        ...(p.sale !== null ? { salePrice: p.sale } : {}),
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(collection(db, 'inventoryMovements')), {
        itemId: id,
        itemName: names.get(id) ?? '',
        purchaseId,
        type: 'purchase',
        quantityChanged: qty,
        date: invoiceDate,
        userId: actor.id,
        userName: actor.name,
      });
    }

    tx.set(purchaseRef, cleanObjectForFirestore({
      supplierId: input.supplierId,
      supplierName,
      invoiceId: invoiceId || `COMPRA-${purchaseId.slice(-6).toUpperCase()}`,
      invoiceDate,
      dueDate,
      items: lines.map((l) => ({
        inventoryItemId: l.inventoryItemId,
        itemName: l.itemName || names.get(l.inventoryItemId) || '',
        quantity: l.quantity,
        purchasePrice: l.purchasePrice,
        sellingPrice: l.sellingPrice,
        subtotal: round2(l.quantity * l.purchasePrice),
      })),
      subtotal: optionalMoney(input.subtotal),
      taxes,
      discounts: optionalMoney(input.discounts),
      invoiceTotal,
      paymentMethod: method,
      status: 'Completado',
      paymentStatus: credit ? 'Pendiente' : 'Pagado',
      payableAccountId: payableRef?.id ?? null,
      cashTransactionId: cashRef?.id ?? null,
      note,
      createdAt: serverTimestamp(),
      createdBy: { userId: actor.id, userName: actor.name },
    }));

    if (payableRef) {
      tx.set(payableRef, cleanObjectForFirestore({
        supplierId: input.supplierId,
        supplierName,
        invoiceId: invoiceId || `COMPRA-${purchaseId.slice(-6).toUpperCase()}`,
        invoiceDate,
        dueDate,
        totalAmount: invoiceTotal,
        paidAmount: 0,
        payments: [],
        status: 'Pendiente' satisfies PayableStatus,
        purchaseId,
        createdAt: serverTimestamp(),
      }));
      tx.update(supplierRef, { debtAmount: increment(invoiceTotal) });
    }
    if (cashRef) {
      // El efectivo sale hoy aunque la factura sea de otro día: no se escribe en un día cuyo corte ya pudo cerrarse.
      tx.set(cashRef, cleanObjectForFirestore({
        date: new Date().toISOString(),
        createdAt: serverTimestamp(),
        type: 'Salida',
        amount: invoiceTotal,
        concept: `Compra a ${supplierName}${invoiceId ? ` (Factura: ${invoiceId})` : ''}`,
        paymentMethod: 'Efectivo',
        userId: actor.id,
        userName: actor.name,
        relatedType: 'Compra',
        relatedId: purchaseId,
        origin: 'purchase' satisfies CashOrigin,
        source: 'taller',
      }));
    }
    return { alreadyRegistered: false, supplierName };
  });

  if (!outcome.alreadyRegistered) {
    const due = dueDate ? `, vence ${dueDate}` : '';
    await logAudit('Registrar', `Registró una compra a ${outcome.supplierName}${invoiceId ? ` con factura #${invoiceId}` : ''} por ${formatMXN(invoiceTotal)} (${method}${due}).`, {
      entityType: 'Compra',
      entityId: purchaseId,
      userId: actor.id,
      userName: actor.name,
    });
  }
  return { purchaseId, alreadyRegistered: outcome.alreadyRegistered };
};

// ── Editar (solo datos que no mueven dinero ni stock) ────────────────────────
export interface PurchaseMetaInput {
  invoiceId?: string;
  note?: string;
  /** Solo en compras a crédito: mueve también el vencimiento de su cuenta por pagar. */
  dueDate?: Date | string | null;
}

/** POS-07: el folio, la nota y el vencimiento se corrigen; importes, artículos y método no (para eso se anula). */
const updatePurchaseMeta = async (purchaseId: string, input: PurchaseMetaInput, actorInput: CashActor | null): Promise<void> => {
  const actor = requireActor(actorInput);
  const purchaseRef = doc(db, 'purchases', purchaseId);
  const label = await runTransaction(db, async (tx) => {
    const snap = await tx.get(purchaseRef);
    if (!snap.exists()) throw new PosError('NOT_FOUND', 'La compra ya no existe.');
    const data = snap.data() as Loose;
    if (data.status === 'Cancelado') throw new PosError('CANCELLED', 'La compra está anulada.');
    const update: Loose = { updatedAt: serverTimestamp(), updatedBy: { userId: actor.id, userName: actor.name } };
    if (input.invoiceId !== undefined) update.invoiceId = input.invoiceId.trim() || data.invoiceId;
    if (input.note !== undefined) update.note = input.note.trim();
    const payableId = isNonEmptyString(data.payableAccountId) ? data.payableAccountId : null;
    const payableRef = payableId ? doc(db, 'payableAccounts', payableId) : null;
    const payableSnap = payableRef ? await tx.get(payableRef) : null;
    if (input.dueDate !== undefined && isCreditPurchaseMethod(data.paymentMethod)) {
      const due = dueDateKeyFromPicker(input.dueDate, String(data.invoiceDate ?? new Date().toISOString()));
      update.dueDate = due;
      if (payableRef && payableSnap?.exists()) tx.update(payableRef, { dueDate: due, updatedAt: serverTimestamp() });
    }
    if (payableRef && payableSnap?.exists() && update.invoiceId !== undefined) tx.update(payableRef, { invoiceId: update.invoiceId });
    tx.update(purchaseRef, cleanObjectForFirestore(update));
    return `#${String(update.invoiceId ?? data.invoiceId ?? purchaseId)} de ${String(data.supplierName ?? '')}`;
  });
  await logAudit('Editar', `Editó los datos de la compra ${label}.`, { entityType: 'Compra', entityId: purchaseId, userId: actor.id, userName: actor.name });
};

// ── Anular ───────────────────────────────────────────────────────────────────
export interface VoidPurchaseResult {
  alreadyVoided: boolean;
  reversals: number;
  stockNotReverted: string[];
}

/**
 * Anula una compra (POS-V01, D25): queda con estado «Cancelado» (deja de contar en reportes), su stock se resta, su
 * cuenta por pagar se cancela y baja la deuda del proveedor por lo pendiente, y cada salida de caja (la compra en
 * efectivo y los pagos al proveedor) recibe su contra-asiento. No borra nada. El costo y precio de los artículos se
 * quedan como están: ya pudieron cambiar con otra compra.
 */
const voidPurchase = async (purchaseId: string, input: { reason: string; actor: CashActor | null }): Promise<VoidPurchaseResult> => {
  const actor = requireActor(input.actor);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason) throw new PosError('INVALID', 'Escribe el motivo de la anulación.');
  const purchaseRef = doc(db, 'purchases', purchaseId);
  const nowIso = new Date().toISOString();
  const linked = await getDocs(query(collection(db, 'cashDrawerTransactions'), where('relatedId', '==', purchaseId)));
  const linkedIds = linked.docs.map((d) => d.id);

  const outcome = await runTransaction(db, async (tx) => {
    const snap = await tx.get(purchaseRef);
    if (!snap.exists()) throw new PosError('NOT_FOUND', 'La compra ya no existe.');
    const data = snap.data() as Loose;
    if (data.status === 'Cancelado') {
      // Mismo autor y motivo recién: es esta misma petición, cuyo commit se aplicó y cuya respuesta se perdió.
      const own = isOwnRetry({ byUid: data.voidedByUid, reason: data.voidReason, at: data.voidedAt }, actor.id, reason);
      return {
        alreadyVoided: !own,
        reversals: own ? toNumber(data.voidReversals) : 0,
        stockNotReverted: own && Array.isArray(data.stockNotReverted) ? data.stockNotReverted.map(String) : [],
        data,
      };
    }

    const payableId = isNonEmptyString(data.payableAccountId) ? data.payableAccountId : null;
    const payableRef = payableId ? doc(db, 'payableAccounts', payableId) : null;
    const payableSnap = payableRef ? await tx.get(payableRef) : null;
    const payable = payableSnap?.exists() ? (payableSnap.data() as Loose) : null;
    const supplierRef = isNonEmptyString(data.supplierId) ? doc(db, 'suppliers', data.supplierId) : null;
    const supplierSnap = supplierRef && payable ? await tx.get(supplierRef) : null;

    const ids = new Set(linkedIds);
    if (isNonEmptyString(data.cashTransactionId)) ids.add(data.cashTransactionId);
    ids.add(purchaseCashId(purchaseId));
    if (payableId && payable) {
      const pays = Array.isArray(payable.payments) ? payable.payments : [];
      pays.forEach((_, n) => ids.add(supplierPaymentCashId(payableId, n)));
    }
    const reversals: Array<[DocumentReference, ReturnType<typeof buildReversalData>]> = [];
    for (const id of ids) {
      const original = await tx.get(doc(db, 'cashDrawerTransactions', id));
      if (!original.exists()) continue;
      const tx0: Loose & { id: string } = { ...(original.data() as Loose), id };
      const belongs = tx0.relatedId === purchaseId || id === data.cashTransactionId || (payableId !== null && id.startsWith(`${payableId}__pay_`));
      if (!belongs || isNonEmptyString(tx0.reversalOf)) continue;
      const c = classifyCashTx(tx0);
      if (c.origin === 'legacy_fleet' || !(c.amount > 0)) continue;
      const revRef = doc(db, 'cashDrawerTransactions', reversalDocId(id));
      if ((await tx.get(revRef)).exists()) continue;
      reversals.push([revRef, buildReversalData(tx0, { reason, actor, date: nowIso })]);
    }

    const quantities = aggregateQuantities(
      (Array.isArray(data.items) ? (data.items as Loose[]) : []).map((it) => ({ id: it?.inventoryItemId, quantity: it?.quantity })),
    );
    const revert: Array<[string, number, string]> = [];
    const stockNotReverted: string[] = [];
    for (const [itemId, qty] of Object.entries(quantities)) {
      const itemSnap = await tx.get(doc(db, 'inventoryItems', itemId));
      if (itemSnap.exists()) revert.push([itemId, qty, String(itemSnap.get('name') ?? '')]);
      else stockNotReverted.push(itemId);
    }

    for (const [ref, rev] of reversals) tx.set(ref, cleanObjectForFirestore({ ...rev, createdAt: serverTimestamp() }));
    for (const [itemId, qty, name] of revert) {
      tx.update(doc(db, 'inventoryItems', itemId), { stock: increment(-qty), updatedAt: serverTimestamp() });
      tx.set(doc(collection(db, 'inventoryMovements')), {
        itemId,
        itemName: name,
        purchaseId,
        type: 'purchase_void',
        quantityChanged: -qty,
        date: nowIso,
        userId: actor.id,
        userName: actor.name,
      });
    }
    if (payableRef && payable) {
      const st = payableState(payable);
      if (st.pending > 0 && supplierRef && supplierSnap?.exists()) {
        const debt = round2(toNumber(supplierSnap.get('debtAmount')));
        tx.update(supplierRef, { debtAmount: Math.max(0, round2(debt - st.pending)) });
      }
      tx.update(payableRef, { status: 'Cancelado' satisfies PayableStatus, cancelledAt: nowIso, cancellationReason: reason, updatedAt: serverTimestamp() });
    }
    tx.update(purchaseRef, cleanObjectForFirestore({
      status: 'Cancelado',
      paymentStatus: 'Cancelado',
      voidReason: reason,
      voidedAt: nowIso,
      voidedByUid: actor.id,
      voidedByName: actor.name,
      voidReversals: reversals.length,
      ...(stockNotReverted.length ? { stockNotReverted } : {}),
      updatedAt: serverTimestamp(),
    }));
    return { alreadyVoided: false, reversals: reversals.length, stockNotReverted, data };
  });

  if (!outcome.alreadyVoided) {
    const money = outcome.reversals ? `, ${outcome.reversals} contra-asiento${outcome.reversals === 1 ? '' : 's'} de caja` : '';
    await logAudit('Cancelar', `Anuló la compra #${String(outcome.data.invoiceId ?? purchaseId)} de ${String(outcome.data.supplierName ?? '')} por ${formatMXN(outcome.data.invoiceTotal)}: stock restado${money}. Motivo: ${reason}`, {
      entityType: 'Compra',
      entityId: purchaseId,
      userId: actor.id,
      userName: actor.name,
    });
  }
  return { alreadyVoided: outcome.alreadyVoided, reversals: outcome.reversals, stockNotReverted: outcome.stockNotReverted };
};

// ── Pagos a proveedor ────────────────────────────────────────────────────────
export interface SupplierPaymentInput {
  /** De `newPaymentRequestId`, fija por intento: un reintento (también el automático de la transacción) no duplica. */
  requestId: string;
  amount: number;
  method: SupplierPaymentMethod;
  note?: string;
  actor: CashActor | null;
}

/**
 * Abono a una cuenta por pagar (FIN-V04): baja su saldo y la deuda del proveedor; si es en efectivo, sale de caja con
 * `origin: 'supplier_payment'` (no es gasto nuevo: la compra ya contó el día de la factura). No se paga de más.
 */
const payPayable = async (accountId: string, input: SupplierPaymentInput): Promise<{ pending: number; status: PayableStatus; alreadyRegistered: boolean }> => {
  const actor = requireActor(input.actor);
  const amount = round2(toNumber(input.amount, NaN));
  if (!(amount > 0)) throw new PosError('INVALID', 'El pago debe ser mayor a $0.');
  if (!isNonEmptyString(input.requestId)) throw new PosError('INVALID', 'Falta la llave del pago.');
  const requestId = input.requestId;
  if (!(SUPPLIER_PAYMENT_METHODS as readonly string[]).includes(input.method)) throw new PosError('INVALID', 'Método de pago inválido.');
  const note = isNonEmptyString(input.note) ? input.note.trim() : '';
  const accountRef = doc(db, 'payableAccounts', accountId);
  const nowIso = new Date().toISOString();

  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(accountRef);
    if (!snap.exists()) throw new PosError('NOT_FOUND', 'La cuenta por pagar ya no existe.');
    const data = snap.data() as Loose;
    const st = payableState(data);
    const supplier = String(data.supplierName ?? '');
    if (st.status === 'Cancelado') throw new PosError('CANCELLED', 'La cuenta por pagar está cancelada.');
    const pays = Array.isArray(data.payments) ? (data.payments as Loose[]) : [];
    const prior = pays.find((p) => p?.requestId === requestId);
    // Esta misma petición ya se guardó (respuesta perdida): se reporta y se audita lo que quedó, no lo que se reenvió.
    if (prior) return { pending: st.pending, status: st.status, supplier, alreadyRegistered: true, recorded: { amount: toNumber(prior.amount), method: String(prior.method) } };
    if (!(st.pending > 0)) throw new PosError('OVERPAID', 'Esta cuenta ya está pagada.');
    if (amount > st.pending + 0.005) throw new PosError('OVERPAID', `El pago pasa del saldo pendiente (${formatMXN(st.pending)}).`);
    const supplierRef = isNonEmptyString(data.supplierId) ? doc(db, 'suppliers', data.supplierId) : null;
    const supplierSnap = supplierRef ? await tx.get(supplierRef) : null;
    const n = pays.length;
    const cashRef = isCashMethod(input.method) ? doc(db, 'cashDrawerTransactions', supplierPaymentCashId(accountId, n)) : null;
    if (cashRef && (await tx.get(cashRef)).exists()) throw new PosError('NOT_ALLOWED', 'Ya hay un pago con ese número en caja. Vuelve a abrir la cuenta.');

    const paidAmount = round2(st.paid + amount);
    const next = payableState({ ...data, paidAmount });
    tx.update(accountRef, cleanObjectForFirestore({
      payments: [...pays, { requestId, amount, method: input.method, date: nowIso, userId: actor.id, userName: actor.name, cashTransactionId: cashRef?.id ?? null, ...(note ? { note } : {}) }],
      paidAmount,
      status: next.status,
      lastPaymentAt: nowIso,
      updatedAt: serverTimestamp(),
    }));
    if (supplierRef && supplierSnap?.exists()) {
      tx.update(supplierRef, { debtAmount: Math.max(0, round2(toNumber(supplierSnap.get('debtAmount')) - amount)) });
    }
    if (cashRef) {
      tx.set(cashRef, cleanObjectForFirestore({
        date: nowIso,
        createdAt: serverTimestamp(),
        type: 'Salida',
        amount,
        concept: `Pago a proveedor ${String(data.supplierName ?? '')}${data.invoiceId ? ` - Factura ${String(data.invoiceId)}` : ''}`,
        notes: note,
        paymentMethod: 'Efectivo',
        userId: actor.id,
        userName: actor.name,
        relatedType: 'PagoProveedor',
        relatedId: isNonEmptyString(data.purchaseId) ? data.purchaseId : accountId,
        origin: 'supplier_payment' satisfies CashOrigin,
        source: 'taller',
      }));
    }
    return { pending: next.pending, status: next.status, supplier, alreadyRegistered: false, recorded: { amount, method: input.method as string } };
  });


  await logAudit('Pagar', `Pagó ${formatMXN(result.recorded.amount)} (${result.recorded.method}) a ${result.supplier || 'proveedor'}. Saldo de la cuenta: ${formatMXN(result.pending)}.`, {
    entityType: 'Compra',
    entityId: accountId,
    userId: actor.id,
    userName: actor.name,
  });
  return { pending: result.pending, status: result.status, alreadyRegistered: result.alreadyRegistered };
};

export type { PurchasePaymentMethod, SupplierPaymentMethod };

export const purchaseService = {
  newPurchaseId,
  newPaymentRequestId,
  onOpenPayables,
  getPayable,
  registerPurchase,
  updatePurchaseMeta,
  voidPurchase,
  payPayable,
};
