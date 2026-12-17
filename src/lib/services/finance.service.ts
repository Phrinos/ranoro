// src/lib/services/finance.service.ts
// Lecturas por rango para los reportes de Administración, cortes del día y gastos fijos (fixedMonthlyExpenses).
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import { cleanObjectForFirestore } from '../forms';
import { formatMXN, round2 } from '../money';
import { isDayKey, mxDayKey, mxDayRange, shiftMonthKey, type DateRange } from '../date-mx';
import { cashCutExpectation, summarizeCashDay, type CashDaySummary } from '../finance-reports';
import { expenseFrequency, type ExpenseFrequency } from '../finance-metrics';
import type { CashActor } from '../finance-reversal';
import { logAudit } from './admin.service';
import { fetchDateRangeFromServer, subscribeDateRange, type DocWithId, type LiveMeta } from './range-query';

export type { DocWithId, LiveMeta };

export class FinanceError extends Error {
  constructor(
    readonly code: 'INVALID' | 'FUTURE_DAY' | 'DUPLICATE_CUT' | 'NOT_FOUND' | 'NOT_ALLOWED' | 'NO_ACTOR',
    message: string,
  ) {
    super(message);
    this.name = 'FinanceError';
  }
}

export interface FinanceActor extends CashActor {
  role?: string;
}

const SUPERADMIN = 'Superadministrador';

function assertActor(actor: FinanceActor | null | undefined): asserts actor is FinanceActor {
  if (!actor?.id) throw new FinanceError('NO_ACTOR', 'No hay sesión activa.');
}

// ── Documentos por rango ─────────────────────────────────────────────────────
const RANGE_FIELD = {
  serviceRecords: 'deliveryDateTime',
  sales: 'saleDate',
  purchases: 'invoiceDate',
  cashDrawerTransactions: 'date',
} as const;

export type RangeCollection = keyof typeof RANGE_FIELD;

/** Órdenes por fecha de entrega, ventas por fecha de venta, compras por fecha de factura y caja por fecha. */
const onRange = (
  collectionName: RangeCollection,
  range: DateRange,
  onChange: (docs: DocWithId[], meta: LiveMeta) => void,
): (() => void) => subscribeDateRange(collectionName, RANGE_FIELD[collectionName], range, onChange);

/**
 * Órdenes canceladas en el rango (por `cancellationTimestamp`): el anticipo que el taller retuvo al cancelar (D31) es
 * ingreso del día de la cancelación y esas órdenes no tienen fecha de entrega. Se unen a las de `onRange` por id.
 */
const onCancelledServicesInRange = (range: DateRange, onChange: (docs: DocWithId[], meta: LiveMeta) => void): (() => void) =>
  subscribeDateRange('serviceRecords', 'cancellationTimestamp', range, onChange);

const onCollection = (collectionName: 'users' | 'inventoryItems' | 'fixedMonthlyExpenses', onChange: (docs: DocWithId[], meta: LiveMeta) => void) =>
  onSnapshot(
    collection(db, collectionName),
    { includeMetadataChanges: true },
    (snap) => onChange(snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id })), { loaded: true, fromCache: snap.metadata.fromCache, error: null }),
    (error) => {
      console.warn(`[finance] ${collectionName}:`, error.message);
      onChange([], { loaded: true, fromCache: false, error });
    },
  );

// ── Cortes del día ───────────────────────────────────────────────────────────
export interface ChannelSnapshot {
  income: number;
  expenses: number;
  net: number;
}

export interface DailyCutHistoryEntry {
  income: number;
  expenses: number;
  netBalance: number;
  transactionCount: number;
  openingFloat?: number | null;
  expectedCash?: number | null;
  countedCash?: number | null;
  cashDifference?: number | null;
  closedByName: string;
  closedAt: unknown;
  reopenedByName?: string;
  reopenedAt?: unknown;
  reopenReason?: string;
}

export interface DailyCut {
  id: string;
  date: string;
  income: number;
  expenses: number;
  netBalance: number;
  breakdown?: { cash: ChannelSnapshot; card: ChannelSnapshot; transfer: ChannelSnapshot };
  bySource?: Record<string, { total: number; count: number }>;
  transactionCount: number;
  /** H19: fondo inicial en efectivo, efectivo esperado y arqueo contado al cerrar el corte. */
  openingFloat?: number | null;
  expectedCash?: number | null;
  countedCash?: number | null;
  cashDifference?: number | null;
  closedBy: string;
  closedByName: string;
  closedAt?: unknown;
  notes?: string | null;
  /** Sin campo = cerrado (cortes anteriores a este cambio). */
  status?: 'closed' | 'reopened';
  reopenedByName?: string;
  reopenedAt?: unknown;
  reopenReason?: string;
  history?: DailyCutHistoryEntry[];
}

export interface CloseDailyCutOptions {
  notes?: string;
  /** Fondo de caja inicial en efectivo del día (≥ 0). */
  openingFloat?: number | null;
  /** Efectivo contado físicamente al cierre (≥ 0, opcional). */
  countedCash?: number | null;
}

export const isCutClosed = (cut: Pick<DailyCut, 'status'> | null | undefined): boolean => !!cut && cut.status !== 'reopened';

const toCut = (id: string, data: Record<string, unknown>): DailyCut => ({ ...(data as Omit<DailyCut, 'id'>), id });

const onDailyCut = (dayKey: string, onChange: (cut: DailyCut | null, meta: LiveMeta) => void): (() => void) =>
  onSnapshot(
    doc(db, 'dailyCuts', dayKey),
    { includeMetadataChanges: true },
    (snap) => onChange(snap.exists() ? toCut(snap.id, snap.data()) : null, { loaded: true, fromCache: snap.metadata.fromCache, error: null }),
    (error) => {
      console.warn('[finance] dailyCuts:', error.message);
      onChange(null, { loaded: true, fromCache: false, error });
    },
  );

const onDailyCutsInMonth = (monthKey: string, onChange: (cuts: DailyCut[], meta: LiveMeta) => void): (() => void) =>
  onSnapshot(
    query(
      collection(db, 'dailyCuts'),
      where('date', '>=', `${monthKey}-01`),
      where('date', '<', `${shiftMonthKey(monthKey, 1)}-01`),
      orderBy('date', 'desc'),
    ),
    { includeMetadataChanges: true },
    (snap) => onChange(snap.docs.map((d) => toCut(d.id, d.data())), { loaded: true, fromCache: snap.metadata.fromCache, error: null }),
    (error) => {
      console.warn('[finance] dailyCuts (mes):', error.message);
      onChange([], { loaded: true, fromCache: false, error });
    },
  );

/**
 * Cierra el corte del día con lo que dice el SERVIDOR (nunca la caché ni lo que se pintó): si no hay conexión o
 * permiso, lanza y no guarda nada. Un día ya cerrado solo se vuelve a cerrar si un Superadmin lo reabrió; el cierre
 * anterior queda en `history`.
 */
const closeDailyCut = async (
  dayKey: string,
  actor: FinanceActor | null,
  options?: string | CloseDailyCutOptions,
): Promise<CashDaySummary> => {
  assertActor(actor);
  if (!isDayKey(dayKey)) throw new FinanceError('INVALID', 'Día inválido.');
  if (dayKey > mxDayKey()) throw new FinanceError('FUTURE_DAY', 'No se puede cerrar el corte de un día que no ha llegado.');

  const opts: CloseDailyCutOptions = typeof options === 'string' ? { notes: options } : (options ?? {});
  if (opts.openingFloat !== undefined && opts.openingFloat !== null && (!Number.isFinite(opts.openingFloat) || opts.openingFloat < 0)) {
    throw new FinanceError('INVALID', 'El fondo de caja no puede ser negativo.');
  }
  if (opts.countedCash !== undefined && opts.countedCash !== null && (!Number.isFinite(opts.countedCash) || opts.countedCash < 0)) {
    throw new FinanceError('INVALID', 'El efectivo contado no puede ser negativo.');
  }

  const txs = await fetchDateRangeFromServer('cashDrawerTransactions', RANGE_FIELD.cashDrawerTransactions, mxDayRange(dayKey));
  const summary = summarizeCashDay(txs);
  const cashCount = cashCutExpectation({
    openingFloat: opts.openingFloat ?? 0,
    cashNet: summary.cash.net,
    countedCash: opts.countedCash,
  });
  const ref = doc(db, 'dailyCuts', dayKey);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const prev = snap.exists() ? toCut(snap.id, snap.data()) : null;
    if (prev && isCutClosed(prev)) throw new FinanceError('DUPLICATE_CUT', 'El corte de este día ya fue cerrado.');
    const history: DailyCutHistoryEntry[] = prev
      ? [
          ...(prev.history ?? []),
          {
            income: prev.income, expenses: prev.expenses, netBalance: prev.netBalance, transactionCount: prev.transactionCount,
            openingFloat: prev.openingFloat ?? null, expectedCash: prev.expectedCash ?? null,
            countedCash: prev.countedCash ?? null, cashDifference: prev.cashDifference ?? null,
            closedByName: prev.closedByName, closedAt: prev.closedAt ?? null,
            reopenedByName: prev.reopenedByName, reopenedAt: prev.reopenedAt ?? null, reopenReason: prev.reopenReason,
          },
        ]
      : [];
    tx.set(ref, cleanObjectForFirestore({
      date: dayKey,
      income: summary.income,
      expenses: summary.expenses,
      netBalance: summary.net,
      breakdown: { cash: summary.cash, card: summary.card, transfer: summary.transfer },
      bySource: summary.bySource,
      transactionCount: summary.count,
      openingFloat: cashCount.openingFloat,
      expectedCash: cashCount.expectedCash,
      countedCash: cashCount.countedCash,
      cashDifference: cashCount.cashDifference,
      closedBy: actor.id,
      closedByName: actor.name,
      notes: opts.notes?.trim() || null,
      status: 'closed',
      history,
      closedAt: serverTimestamp(),
    }));
  });

  const cashAudit = cashCount.countedCash !== null
    ? `; fondo ${formatMXN(cashCount.openingFloat)}, efectivo esperado ${formatMXN(cashCount.expectedCash)}, contado ${formatMXN(cashCount.countedCash)} (dif. ${formatMXN(cashCount.cashDifference ?? 0)})`
    : cashCount.openingFloat > 0
      ? `; fondo ${formatMXN(cashCount.openingFloat)}, efectivo esperado ${formatMXN(cashCount.expectedCash)}`
      : '';
  await logAudit('Registrar', `Cerró el corte de caja del ${dayKey}: ingresos ${formatMXN(summary.income)}, egresos ${formatMXN(summary.expenses)}, neto ${formatMXN(summary.net)} (${summary.count} movimientos${cashAudit}).`, {
    entityType: 'Corte de caja',
    entityId: dayKey,
    userId: actor.id,
    userName: actor.name,
  });
  return summary;
};

/** Solo Superadmin. El corte queda como «reabierto» (no se borra) hasta que alguien lo vuelva a cerrar. */
const reopenDailyCut = async (dayKey: string, actor: FinanceActor | null, reason: string): Promise<void> => {
  assertActor(actor);
  if (actor.role !== SUPERADMIN) throw new FinanceError('NOT_ALLOWED', 'Solo el Superadministrador puede reabrir un corte.');
  const why = reason.trim();
  if (!why) throw new FinanceError('INVALID', 'Escribe el motivo de la reapertura.');
  const ref = doc(db, 'dailyCuts', dayKey);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new FinanceError('NOT_FOUND', 'Ese día no tiene corte.');
    if (!isCutClosed(toCut(snap.id, snap.data()))) throw new FinanceError('INVALID', 'El corte ya está reabierto.');
    tx.update(ref, { status: 'reopened', reopenedBy: actor.id, reopenedByName: actor.name, reopenReason: why, reopenedAt: serverTimestamp() });
  });
  await logAudit('Editar', `Reabrió el corte de caja del ${dayKey}. Motivo: ${why}`, {
    entityType: 'Corte de caja',
    entityId: dayKey,
    userId: actor.id,
    userName: actor.name,
  });
};

// ── Gastos fijos ─────────────────────────────────────────────────────────────
// `type` y no `interface`: así encaja en los helpers de finance-metrics, que reciben Record<string, unknown>.
export type FixedExpense = {
  id: string;
  name: string;
  amount: number;
  category: string;
  frequency: ExpenseFrequency;
  isActive: boolean;
  notes?: string;
};

export interface FixedExpenseInput {
  name: string;
  amount: number;
  category: string;
  frequency: ExpenseFrequency;
  isActive: boolean;
  notes?: string;
}

const toFixedExpense = (d: DocWithId): FixedExpense => ({
  id: d.id,
  name: String(d.name ?? ''),
  amount: Number(d.amount ?? d.monto ?? d.monthlyAmount ?? d.cost ?? 0) || 0,
  category: String(d.category ?? ''),
  frequency: expenseFrequency(d),
  isActive: d.isActive !== false && d.active !== false,
  notes: String(d.notes ?? d.notas ?? ''),
});

const onFixedExpenses = (onChange: (expenses: FixedExpense[], meta: LiveMeta) => void) =>
  onCollection('fixedMonthlyExpenses', (docs, meta) => onChange(docs.map(toFixedExpense), meta));

function assertSuperadmin(actor: FinanceActor | null | undefined): asserts actor is FinanceActor {
  assertActor(actor);
  if (actor.role !== SUPERADMIN) throw new FinanceError('NOT_ALLOWED', 'Solo el Superadministrador puede cambiar los gastos fijos.');
}

const saveFixedExpense = async (input: FixedExpenseInput, actor: FinanceActor | null, id?: string): Promise<string> => {
  assertSuperadmin(actor);
  const name = input.name.trim();
  const amount = round2(Number(input.amount));
  if (!name) throw new FinanceError('INVALID', 'Falta el nombre.');
  if (!(amount >= 0)) throw new FinanceError('INVALID', 'Monto inválido.');
  const data = cleanObjectForFirestore({
    name, amount, category: input.category, frequency: input.frequency, isActive: input.isActive, notes: input.notes?.trim() ?? '',
    updatedAt: new Date().toISOString(), updatedByUid: actor.id, updatedByName: actor.name,
  });
  let docId = id;
  if (id) await updateDoc(doc(db, 'fixedMonthlyExpenses', id), data);
  else docId = (await addDoc(collection(db, 'fixedMonthlyExpenses'), { ...data, createdAt: new Date().toISOString(), createdByUid: actor.id, createdByName: actor.name })).id;
  await logAudit(id ? 'Editar' : 'Crear', `${id ? 'Editó' : 'Creó'} el gasto fijo «${name}» (${input.frequency}) por ${formatMXN(amount)}.`, {
    entityType: 'Gasto fijo', entityId: docId, userId: actor.id, userName: actor.name,
  });
  return docId!;
};

const setFixedExpenseActive = async (expense: FixedExpense, isActive: boolean, actor: FinanceActor | null): Promise<void> => {
  assertSuperadmin(actor);
  await updateDoc(doc(db, 'fixedMonthlyExpenses', expense.id), { isActive, updatedAt: new Date().toISOString(), updatedByUid: actor.id, updatedByName: actor.name });
  await logAudit('Editar', `${isActive ? 'Activó' : 'Desactivó'} el gasto fijo «${expense.name}».`, {
    entityType: 'Gasto fijo', entityId: expense.id, userId: actor.id, userName: actor.name,
  });
};

/** Un gasto fijo es configuración, no un movimiento de dinero: se puede borrar (Superadmin) y queda en la bitácora. */
const deleteFixedExpense = async (expense: FixedExpense, actor: FinanceActor | null): Promise<void> => {
  assertSuperadmin(actor);
  await deleteDoc(doc(db, 'fixedMonthlyExpenses', expense.id));
  await logAudit('Eliminar', `Eliminó el gasto fijo «${expense.name}» (${expense.frequency}) de ${formatMXN(expense.amount)}.`, {
    entityType: 'Gasto fijo', entityId: expense.id, userId: actor.id, userName: actor.name,
  });
};

export const financeService = {
  onRange,
  onCancelledServicesInRange,
  onUsers: (onChange: (docs: DocWithId[], meta: LiveMeta) => void) => onCollection('users', onChange),
  onInventory: (onChange: (docs: DocWithId[], meta: LiveMeta) => void) => onCollection('inventoryItems', onChange),
  onDailyCut,
  onDailyCutsInMonth,
  closeDailyCut,
  reopenDailyCut,
  onFixedExpenses,
  saveFixedExpense,
  setFixedExpenseActive,
  deleteFixedExpense,
};
