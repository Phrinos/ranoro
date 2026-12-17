// src/lib/finance-reports.ts
// Los tres reportes de Administración sobre la misma definición (finance-metrics):
// - Corte del día: el libro de caja por método de pago (base efectivo; incluye cobros, comisiones, compras y abonos).
// - Movimientos: documentos (órdenes entregadas, anticipos retenidos de órdenes canceladas, ventas, compras) + caja
//   propia (manual y comisiones). Los cobros y pagos de caja ligados a un documento (también el anticipo de una orden,
//   que cuenta al entregarla) se listan como detalle y NO suman: cada peso cuenta una vez.
// - Resumen del mes: estado de resultados estimado con la utilidad sin IVA (D25).
import { round2, splitIva, toNumber } from './money';
import {
  classifyCashTx,
  isCountedPurchase,
  isCountedSale,
  isDeliveredService,
  monthlyEquivalent,
  retainedDepositMetrics,
  retainedDepositOf,
  monthlyPayroll,
  purchaseAmounts,
  saleMetrics,
  serviceMetrics,
  isExpenseActive,
  type CashOrigin,
  type CashTxLike,
  type CostLookup,
  type MoneyChannel,
} from './finance-metrics';
import { isInRange, parseAnyDate, type DateRange } from './date-mx';
import { displayServiceFolio } from './service-folio';
import type { PayrollRow } from './hr';

type Loose = Record<string, unknown>;
type WithId = Loose & { id: string };

export const cashTxText = (t: Loose): string => {
  for (const v of [t.concept, t.note, t.notes, t.description]) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
};

// ── Corte del día ────────────────────────────────────────────────────────────
export interface ChannelTotals {
  income: number;
  expenses: number;
  net: number;
}

export interface CashDaySummary {
  income: number;
  expenses: number;
  net: number;
  cash: ChannelTotals;
  card: ChannelTotals;
  transfer: ChannelTotals;
  bySource: Record<string, { total: number; count: number }>;
  count: number;
}

const SOURCE_LABEL: Record<CashOrigin, { in: string; out: string }> = {
  service: { in: 'Cobro de orden', out: 'Devolución de orden' },
  sale: { in: 'Venta PDV', out: 'Devolución de venta' },
  purchase: { in: 'Devolución de compra', out: 'Compra' },
  supplier_payment: { in: 'Pago a proveedor', out: 'Pago a proveedor' },
  customer_payment: { in: 'Abono de cliente', out: 'Abono de cliente' },
  card_fee: { in: 'Comisión de terminal', out: 'Comisión de terminal' },
  manual: { in: 'Entrada manual', out: 'Salida manual' },
  legacy_fleet: { in: 'Flotilla (histórico)', out: 'Flotilla (histórico)' },
};

// ── Anticipos de carrocería en caja (D30–D31) ────────────────────────────────
// El anticipo entra a caja con id fijo `<orden>__deposit` (serviceDepositCashId en service.service.ts) y su
// devolución es el contra-asiento `<orden>__deposit__rev`, con `reversalOf` apuntando al anticipo. Solo se rotulan:
// siguen siendo cobros de la orden (origin 'service') y cuentan igual que antes en el corte y en los reportes.
export const DEPOSIT_CASH_SUFFIX = '__deposit';
export const DEPOSIT_EXCESS_SUFFIX = '__deposit_excess';

const endsWithDeposit = (v: unknown): boolean => typeof v === 'string' && v.endsWith(DEPOSIT_CASH_SUFFIX);
const endsWithDepositExcess = (v: unknown): boolean => typeof v === 'string' && v.endsWith(DEPOSIT_EXCESS_SUFFIX);

/** Cobro del anticipo de una orden (no su comisión ni su devolución). */
export const isDepositCashTx = (t: CashTxLike): boolean => endsWithDeposit(t.id) && !endsWithDeposit(t.reversalOf);

/** Devolución del anticipo al cancelar sin la pintura pedida (D31) o al cancelar una orden entregada. */
export const isDepositRefundCashTx = (t: CashTxLike): boolean => endsWithDeposit(t.reversalOf);

/** Devolución de excedente cuando el anticipo superó el total final de la orden al entregarla. */
export const isDepositExcessCashTx = (t: CashTxLike): boolean =>
  endsWithDepositExcess(t.id) && !endsWithDepositExcess(t.reversalOf);

export function cashSourceLabel(t: CashTxLike): string {
  const c = classifyCashTx(t);
  if (c.origin === 'service' && isDepositRefundCashTx(t)) return 'Devolución de anticipo';
  if (c.origin === 'service' && !c.isReversal && isDepositExcessCashTx(t)) return 'Devolución de excedente';
  if (c.origin === 'service' && !c.isReversal && isDepositCashTx(t)) return 'Anticipo de orden';
  return c.isReversal ? 'Reversa' : SOURCE_LABEL[c.origin][c.direction];
}

export interface DepositCashSummary {
  /** Anticipos cobrados (con IVA), aunque después se hayan devuelto. */
  collected: number;
  collectedCount: number;
  /** Anticipos o excedentes de anticipo devueltos. */
  refunded: number;
  refundedCount: number;
}

/** Anticipos cobrados y devueltos entre los movimientos de caja que se le pasen (ya filtrados por día o rango). */
export function summarizeDepositCash(txs: readonly Loose[]): DepositCashSummary {
  let collected = 0, collectedCount = 0, refunded = 0, refundedCount = 0;
  for (const t of txs) {
    const c = classifyCashTx(t);
    if (c.origin !== 'service') continue;
    if (isDepositRefundCashTx(t) || (!c.isReversal && isDepositExcessCashTx(t))) { refunded += c.amount; refundedCount++; }
    else if (!c.isReversal && isDepositCashTx(t)) { collected += c.amount; collectedCount++; }
  }
  return { collected: round2(collected), collectedCount, refunded: round2(refunded), refundedCount };
}

export function summarizeCashDay(txs: readonly Loose[]): CashDaySummary {
  const zero = (): ChannelTotals => ({ income: 0, expenses: 0, net: 0 });
  const byChannel: Record<MoneyChannel, ChannelTotals> = { cash: zero(), card: zero(), transfer: zero() };
  const bySource: Record<string, { total: number; count: number }> = {};
  let count = 0;
  for (const t of txs) {
    const c = classifyCashTx(t);
    if (!c.inCashCut) continue;
    count++;
    const bucket = byChannel[c.channel];
    if (c.direction === 'in') bucket.income += c.amount;
    else bucket.expenses += c.amount;
    const label = cashSourceLabel(t);
    const src = (bySource[label] ??= { total: 0, count: 0 });
    src.total = round2(src.total + (c.direction === 'in' ? c.amount : -c.amount));
    src.count += 1;
  }
  for (const b of Object.values(byChannel)) {
    b.income = round2(b.income);
    b.expenses = round2(b.expenses);
    b.net = round2(b.income - b.expenses);
  }
  const income = round2(byChannel.cash.income + byChannel.card.income + byChannel.transfer.income);
  const expenses = round2(byChannel.cash.expenses + byChannel.card.expenses + byChannel.transfer.expenses);
  return { income, expenses, net: round2(income - expenses), ...byChannel, bySource, count };
}

/** Diferencia entre lo que se guardó al cerrar el corte y lo que hay hoy en el libro (movimientos posteriores). */
export function cutDrift(saved: { income?: unknown; expenses?: unknown; transactionCount?: unknown }, live: CashDaySummary) {
  const income = round2(live.income - toNumber(saved.income));
  const expenses = round2(live.expenses - toNumber(saved.expenses));
  const count = live.count - toNumber(saved.transactionCount);
  return { income, expenses, net: round2(income - expenses), count, changed: income !== 0 || expenses !== 0 || count !== 0 };
}

// ── Arqueo de efectivo del corte (H19) ───────────────────────────────────────
export interface CashCutExpectation {
  /** Fondo de caja inicial del día en efectivo (≥ 0). */
  openingFloat: number;
  /** Efectivo esperado en caja física: fondo inicial + entradas en efectivo − salidas en efectivo. */
  expectedCash: number;
  /** Efectivo contado físicamente al cerrar; null si no se capturó arqueo. */
  countedCash: number | null;
  /** Contado − esperado (> 0 sobrante, < 0 faltante, 0 cuadrado); null si no se capturó contado. */
  cashDifference: number | null;
}

export function cashCutExpectation(input: {
  openingFloat?: unknown;
  cashNet: number;
  countedCash?: unknown;
}): CashCutExpectation {
  const openingFloat = round2(Math.max(0, toNumber(input.openingFloat)));
  const expectedCash = round2(openingFloat + toNumber(input.cashNet));
  const hasCounted = input.countedCash !== null && input.countedCash !== undefined && input.countedCash !== '';
  const countedNum = hasCounted ? Number(input.countedCash) : NaN;
  const countedCash = Number.isFinite(countedNum) ? round2(Math.max(0, countedNum)) : null;
  const cashDifference = countedCash === null ? null : round2(countedCash - expectedCash);
  return { openingFloat, expectedCash, countedCash, cashDifference };
}

// ── Movimientos ──────────────────────────────────────────────────────────────
export type MovementKind = 'Servicio' | 'Venta' | 'Compra' | 'Entrada' | 'Salida';

export interface MovementRow {
  key: string;
  id: string;
  date: Date;
  kind: MovementKind;
  description: string;
  notes?: string;
  /** Importe positivo; el signo lo da `isIncome`. */
  amount: number;
  /** Sentido real del dinero en la fila. */
  isIncome: boolean;
  /** Suma en los KPI. Falso para el detalle de caja ligado a una orden, venta o compra. */
  counts: boolean;
  /** Línea del KPI a la que suma y con qué signo (una reversa resta de la línea de lo que revierte). */
  line: 'income' | 'expense' | null;
  lineAmount: number;
  cost: number;
  /** Utilidad sin IVA; solo en órdenes y ventas. */
  profit: number | null;
  /** D31: anticipo que el taller retuvo al cancelar una orden (ingreso del día de la cancelación). */
  retainedDeposit?: boolean;
  origin?: CashOrigin;
  isReversal?: boolean;
  reversalOf?: string;
  relatedId?: string;
  raw: WithId;
}

export interface MovementInput {
  services: readonly WithId[];
  sales: readonly WithId[];
  purchases: readonly WithId[];
  cash: readonly WithId[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function serviceDate(s: Loose): Date | null {
  return parseAnyDate(s.deliveryDateTime);
}

export function buildMovementRows(input: MovementInput, range: DateRange, costs?: CostLookup): MovementRow[] {
  const rows: MovementRow[] = [];

  for (const s of input.services) {
    const d = serviceDate(s);
    if (!isDeliveredService(s) || !d || !isInRange(d, range)) continue;
    const m = serviceMetrics(s, costs);
    const folio = displayServiceFolio(s);
    const plate = str(s.vehiclePlate) || str(s.vehicleIdentifier) || str(s.licensePlate);
    rows.push({
      key: `svc:${s.id}`, id: s.id, date: d, kind: 'Servicio',
      description: `Orden #${folio}${plate ? ` — ${plate}` : ''}`,
      notes: str(s.notes) || undefined,
      amount: m.revenue, isIncome: true, counts: true, line: 'income', lineAmount: m.revenue,
      cost: m.cost, profit: m.profit, raw: s,
    });
  }

  for (const s of input.services) {
    const d = parseAnyDate(s.cancellationTimestamp);
    if (retainedDepositOf(s) <= 0 || !d || !isInRange(d, range)) continue;
    const m = retainedDepositMetrics(s);
    rows.push({
      key: `ret:${s.id}`, id: s.id, date: d, kind: 'Servicio',
      description: `Anticipo retenido — Orden #${displayServiceFolio(s)} (cancelada)`,
      notes: str(s.cancellationReason) || undefined,
      amount: m.revenue, isIncome: true, counts: true, line: 'income', lineAmount: m.revenue,
      cost: 0, profit: m.profit, retainedDeposit: true, raw: s,
    });
  }

  for (const s of input.sales) {
    const d = parseAnyDate(s.saleDate);
    if (!isCountedSale(s) || !d || !isInRange(d, range)) continue;
    const m = saleMetrics(s, costs);
    rows.push({
      key: `sale:${s.id}`, id: s.id, date: d, kind: 'Venta',
      description: `Venta PDV — ${str(s.customerName) || 'Cliente Mostrador'}`,
      notes: str(s.notes) || undefined,
      amount: m.revenue, isIncome: true, counts: true, line: 'income', lineAmount: m.revenue,
      cost: m.cost, profit: m.profit, raw: s,
    });
  }

  for (const p of input.purchases) {
    const d = parseAnyDate(p.invoiceDate ?? p.purchaseDate);
    if (!isCountedPurchase(p) || !d || !isInRange(d, range)) continue;
    const { total } = purchaseAmounts(p);
    const invoice = str(p.invoiceId);
    rows.push({
      key: `pur:${p.id}`, id: p.id, date: d, kind: 'Compra',
      description: `Compra — ${str(p.supplierName) || 'Proveedor'}${invoice ? ` #${invoice}` : ''}`,
      notes: str(p.notes) || undefined,
      amount: total, isIncome: false, counts: true, line: 'expense', lineAmount: total,
      cost: 0, profit: null, raw: p,
    });
  }

  for (const t of input.cash) {
    const d = parseAnyDate(t.date);
    const c = classifyCashTx(t);
    if (!c.inCashCut || !d || !isInRange(d, range)) continue;
    const isIncome = c.direction === 'in';
    rows.push({
      key: `cash:${t.id}`, id: t.id, date: d, kind: isIncome ? 'Entrada' : 'Salida',
      description: cashTxText(t) || (isIncome ? 'Entrada de caja' : 'Salida de caja'),
      notes: str(t.notes) || str(t.note) || undefined,
      amount: c.amount, isIncome,
      counts: c.inProfitAndLoss,
      line: c.inProfitAndLoss ? (c.lineDirection === 'in' ? 'income' : 'expense') : null,
      lineAmount: c.inProfitAndLoss ? c.lineAmount : 0,
      cost: 0, profit: null,
      origin: c.origin, isReversal: c.isReversal,
      reversalOf: str(t.reversalOf) || undefined,
      relatedId: str(t.relatedId) || undefined,
      raw: t,
    });
  }

  return rows.sort((a, b) => b.date.getTime() - a.date.getTime());
}

export interface MovementTotals {
  income: number;
  expense: number;
  net: number;
  /** Σ utilidad sin IVA de órdenes y ventas. */
  profit: number;
}

export function movementTotals(rows: readonly MovementRow[]): MovementTotals {
  let income = 0, expense = 0, profit = 0;
  for (const r of rows) {
    if (r.line === 'income') income += r.lineAmount;
    else if (r.line === 'expense') expense += r.lineAmount;
    if (r.profit !== null) profit += r.profit;
  }
  income = round2(income);
  expense = round2(expense);
  return { income, expense, net: round2(income - expense), profit: round2(profit) };
}

// ── Resumen del mes ──────────────────────────────────────────────────────────
export interface MonthSummaryInput extends MovementInput {
  fixedExpenses: readonly Loose[];
  /** Usuarios con el sueldo de su `private/hr` (payrollRows de ./hr): el doc de usuario ya no trae sueldo. */
  users: readonly PayrollRow[];
}

export interface MonthSummary {
  serviceRevenue: number;
  serviceCount: number;
  /** D31: anticipos retenidos de órdenes canceladas con la pintura ya pedida (IVA incluido). */
  retainedDeposits: number;
  retainedDepositCount: number;
  saleRevenue: number;
  saleCount: number;
  manualIncome: number;
  /** Ingresos con IVA incluido. */
  totalRevenue: number;
  /** IVA trasladado de órdenes, anticipos retenidos y ventas. */
  ivaTrasladado: number;
  revenueNet: number;
  purchaseCost: number;
  purchaseCount: number;
  cardFees: number;
  payroll: number;
  fixedTotal: number;
  manualExpenses: number;
  totalExpenses: number;
  /** Utilidad neta sin IVA (D25). */
  netProfit: number;
  staffCount: number;
  /** Hay sueldos en usuarios y además nómina en gastos fijos activos o en salidas manuales de caja: puede contarse dos veces. */
  payrollOverlap: boolean;
}

export function summarizeMonth(input: MonthSummaryInput, range: DateRange): MonthSummary {
  const rows = buildMovementRows(input, range);
  let serviceRevenue = 0, serviceCount = 0, saleRevenue = 0, saleCount = 0, retainedDeposits = 0, retainedDepositCount = 0;
  let manualIncome = 0, manualExpenses = 0, cardFees = 0, purchaseCost = 0, purchaseCount = 0;
  for (const r of rows) {
    if (r.retainedDeposit) { retainedDeposits += r.amount; retainedDepositCount++; }
    else if (r.kind === 'Servicio') { serviceRevenue += r.amount; serviceCount++; }
    else if (r.kind === 'Venta') { saleRevenue += r.amount; saleCount++; }
    else if (r.kind === 'Compra') { purchaseCost += purchaseAmounts(r.raw).net; purchaseCount++; }
    else if (r.counts && r.origin === 'card_fee') cardFees += r.lineAmount;
    else if (r.counts && r.line === 'income') manualIncome += r.lineAmount;
    else if (r.counts && r.line === 'expense') manualExpenses += r.lineAmount;
  }
  const docsRevenue = round2(serviceRevenue + retainedDeposits + saleRevenue);
  const ivaTrasladado = splitIva(docsRevenue).iva;
  const totalRevenue = round2(docsRevenue + manualIncome);
  const revenueNet = round2(totalRevenue - ivaTrasladado);
  const payroll = monthlyPayroll(input.users, range.end);
  const fixedTotal = round2(input.fixedExpenses.reduce((s, e) => s + monthlyEquivalent(e), 0));
  const totalExpenses = round2(purchaseCost + cardFees + payroll + fixedTotal + manualExpenses);
  const staffCount = input.users.filter((u) => monthlyPayroll([u], range.end) > 0).length;
  const isPayrollText = (text: string) => /n[oó]mina|sueldo/i.test(text);
  const payrollOverlap =
    payroll > 0 &&
    (input.fixedExpenses.some((e) => isExpenseActive(e) && isPayrollText(str(e.category) + ' ' + str(e.name))) ||
      rows.reduce((sum, r) => (r.counts && r.line === 'expense' && r.origin === 'manual' && isPayrollText(r.description) ? sum + r.lineAmount : sum), 0) > 0);
  return {
    serviceRevenue: round2(serviceRevenue), serviceCount,
    retainedDeposits: round2(retainedDeposits), retainedDepositCount,
    saleRevenue: round2(saleRevenue), saleCount,
    manualIncome: round2(manualIncome),
    totalRevenue, ivaTrasladado, revenueNet,
    purchaseCost: round2(purchaseCost), purchaseCount,
    cardFees: round2(cardFees), payroll, fixedTotal, manualExpenses: round2(manualExpenses),
    totalExpenses,
    netProfit: round2(revenueNet - totalExpenses),
    staffCount, payrollOverlap,
  };
}
