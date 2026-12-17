// src/lib/finance-metrics.ts
// Única definición de ingreso, costo, comisión y utilidad del taller. Pura (solo importa ./money) porque
// functions/src/shared/finance-metrics.ts es una copia EXACTA para el cron del tablero: cambia los dos a la vez
// (tests/unit/functions-shared.test.ts truena si difieren).
import { round2, splitIva, toNumber } from './money';

// ── Comisiones de terminal ───────────────────────────────────────────────────
// Tasas netas que cobra el banco, ya con el IVA de la comisión (3.5 % + IVA = 4.06 %). D25: sin plazos de 9 a 24 MSI.
export const CARD_RATE = 0.0406;
export const CARD_MSI_3_RATE = 0.09512;
export const CARD_MSI_6_RATE = 0.12992;

export function commissionRate(method: unknown): number {
  if (method === 'Tarjeta') return CARD_RATE;
  if (method === 'Tarjeta 3 MSI' || method === 'Tarjeta MSI') return CARD_MSI_3_RATE;
  if (method === 'Tarjeta 6 MSI') return CARD_MSI_6_RATE;
  return 0;
}

/** D25: de 9 a 24 MSI ya no se ofrecen; los documentos viejos aún los traen como texto y aquí se rechazan (sin tasa). */
export const isOfferedPaymentMethod = (method: unknown): boolean =>
  !String(method ?? '').includes('MSI') || commissionRate(method) > 0;

export interface PaymentLike {
  method?: unknown;
  amount?: unknown;
}

/** Igual que los escritores de caja: se redondea la comisión de cada pago y luego se suma. */
export function paymentsCommission(payments: readonly PaymentLike[] | undefined | null): number {
  if (!Array.isArray(payments)) return 0;
  return round2(payments.reduce((sum, p) => sum + round2(toNumber(p?.amount) * commissionRate(p?.method)), 0));
}

export type MoneyChannel = 'cash' | 'card' | 'transfer';

export function moneyChannel(method: unknown): MoneyChannel {
  const m = String(method ?? '').toLowerCase();
  if (m.includes('tarjeta') || m.includes('card')) return 'card';
  if (m.includes('transfer')) return 'transfer';
  return 'cash';
}

// ── Órdenes y ventas ─────────────────────────────────────────────────────────
export type CostLookup = ReadonlyMap<string, number>;

export interface DocMetrics {
  /** Cobrado, con IVA incluido. */
  revenue: number;
  /** Ingreso sin el IVA trasladado. */
  revenueNet: number;
  iva: number;
  /** Costo de insumos o productos, tal como se registró. */
  cost: number;
  /** Comisión de terminal. */
  commission: number;
  /** Utilidad sin IVA (D25): ingreso sin IVA − costo − comisión. */
  profit: number;
}

type Loose = Record<string, unknown>;

const sumPayments = (payments: unknown): number =>
  Array.isArray(payments) ? payments.reduce((s: number, p: PaymentLike) => s + toNumber(p?.amount), 0) : 0;

const positive = (...values: unknown[]): number => {
  for (const v of values) {
    const n = toNumber(v);
    if (n > 0) return n;
  }
  return 0;
};

/** Pago con tarjeta a un plazo que ya no tiene tasa (9 a 24 MSI históricos, D25). */
const isUnratedCardPayment = (p: PaymentLike): boolean =>
  moneyChannel(p?.method) === 'card' && commissionRate(p?.method) === 0 && toNumber(p?.amount) > 0;

function docCommission(doc: Loose, revenue: number): number {
  const payments = doc.payments;
  const persisted = round2(toNumber(doc.cardCommission));
  if (Array.isArray(payments) && payments.length > 0) {
    const list = payments as PaymentLike[];
    const computed = paymentsCommission(list);
    // La comisión de esos plazos solo la conoce el documento: se guardó al cobrar, con la tasa de entonces. Nunca baja
    // de lo que cuestan los pagos con tasa vigente.
    if (persisted > 0 && list.some(isUnratedCardPayment)) return Math.max(persisted, computed);
    return computed;
  }
  if (persisted > 0) return persisted;
  return round2(revenue * commissionRate(doc.paymentMethod));
}

function metrics(revenue: number, cost: number, commission: number): DocMetrics {
  const { net, iva } = splitIva(revenue);
  return { revenue: round2(revenue), revenueNet: net, iva, cost: round2(cost), commission, profit: round2(net - cost - commission) };
}

/** Total de la orden: `totalCost` (así lo guarda el editor), luego `totalAmount`, luego la suma de pagos. */
export function serviceRevenue(service: Loose): number {
  return round2(positive(service.totalCost, service.total, service.totalAmount) || sumPayments(service.payments));
}

/** Costo de insumos: el costo congelado en la orden y, si falta, el costo actual del inventario. */
export function serviceSuppliesCost(service: Loose, costs?: CostLookup): number {
  const items = Array.isArray(service.serviceItems) ? (service.serviceItems as Loose[]) : [];
  let total = 0;
  for (const item of items) {
    const supplies = Array.isArray(item?.suppliesUsed) ? (item.suppliesUsed as Loose[]) : [];
    for (const su of supplies) {
      const unit = positive(su?.unitCost, su?.unitPrice) || (costs?.get(String(su?.supplyId ?? '')) ?? 0);
      total += unit * toNumber(su?.quantity);
    }
  }
  return round2(total);
}

export function serviceMetrics(service: Loose, costs?: CostLookup): DocMetrics {
  const revenue = serviceRevenue(service);
  return metrics(revenue, serviceSuppliesCost(service, costs), docCommission(service, revenue));
}

/**
 * Costo de la venta: `totalCost` congelado, luego `unitCost` por renglón, luego el costo actual del inventario. Una venta
 * con `costBasis: 'frozen'` (Corte 10) ya trae su costo de la venta aunque sea 0: nunca se recalcula con el de hoy.
 */
export function saleCost(sale: Loose, costs?: CostLookup): number {
  const frozen = toNumber(sale.totalCost);
  if (sale.costBasis === 'frozen' || frozen > 0) return round2(frozen);
  const items = Array.isArray(sale.items) ? (sale.items as Loose[]) : [];
  let total = 0;
  for (const it of items) {
    if (it?.isService) continue;
    const id = String(it?.inventoryItemId ?? it?.itemId ?? '');
    const unit = positive(it?.unitCost) || (costs?.get(id) ?? 0);
    total += unit * (toNumber(it?.quantity) || 1);
  }
  return round2(total);
}

export function saleMetrics(sale: Loose, costs?: CostLookup): DocMetrics {
  const revenue = round2(toNumber(sale.totalAmount) || sumPayments(sale.payments));
  return metrics(revenue, saleCost(sale, costs), docCommission(sale, revenue));
}

export const isDeliveredService = (s: Loose): boolean => s.status === 'Entregado';

// ── Anticipo retenido (D31) ──────────────────────────────────────────────────
// El anticipo de una orden de carrocería entra a caja el día que se cobra (origin 'service': el corte de ese día lo
// cuenta, el estado de resultados no). La orden se reconoce como ingreso al entregarse, por su total. Si se cancela con
// la pintura ya pedida, el anticipo no se devuelve: `retainedDeposit` es ingreso del taller el día de la cancelación.

const depositPaymentsOf = (s: Loose): Loose[] =>
  Array.isArray(s.payments) ? (s.payments as Loose[]).filter((p) => p?.kind === 'deposit') : [];

const paintWasOrdered = (s: Loose): boolean => {
  const paint = s.paint as Loose | null | undefined;
  return typeof paint?.orderedAt === 'string' && paint.orderedAt.trim() !== '';
};

/**
 * Anticipo que el taller retuvo al cancelar la orden; 0 si no hay. `retainedDeposit` se acota a lo que de verdad se
 * cobró como anticipo (pagos `kind: 'deposit'`) y solo cuenta en una orden Cancelada con la pintura pedida y sin
 * devolución: el campo lo podría escribir a mano alguien con acceso a la orden.
 */
export function retainedDepositOf(s: Loose): number {
  if (s.status !== 'Cancelado' || s.depositRefunded === true || s.previousStatus === 'Entregado' || !paintWasOrdered(s)) return 0;
  const paid = round2(depositPaymentsOf(s).reduce((sum, p) => sum + Math.max(0, toNumber(p.amount)), 0));
  return round2(Math.min(paid, Math.max(0, toNumber(s.retainedDeposit))));
}

/** Ingreso, IVA, comisión y utilidad sin IVA de un anticipo retenido (sin costo de insumos: la orden no se hizo). */
export function retainedDepositMetrics(s: Loose): DocMetrics {
  const revenue = retainedDepositOf(s);
  return metrics(revenue, 0, revenue > 0 ? paymentsCommission(depositPaymentsOf(s)) : 0);
}
export const isCountedSale = (s: Loose): boolean => s.status !== 'Cancelado';
export const isCountedPurchase = (p: Loose): boolean => p.status !== 'Cancelado';

// ── Compras ──────────────────────────────────────────────────────────────────
export interface PurchaseAmounts {
  total: number;
  taxes: number;
  /** Sin el IVA acreditable cuando la compra lo registró. */
  net: number;
}

export function purchaseAmounts(purchase: Loose): PurchaseAmounts {
  const items = Array.isArray(purchase.items) ? (purchase.items as Loose[]) : [];
  const fromItems = items.reduce((s, it) => s + toNumber(it?.purchasePrice) * (toNumber(it?.quantity) || 1), 0);
  const total = round2(positive(purchase.invoiceTotal, purchase.total) || fromItems);
  const taxes = round2(toNumber(purchase.taxes));
  return { total, taxes: taxes > 0 && taxes < total ? taxes : 0, net: taxes > 0 && taxes < total ? round2(total - taxes) : total };
}

// ── Gastos fijos y nómina ────────────────────────────────────────────────────
export type ExpenseFrequency = 'mensual' | 'quincenal' | 'semanal';

const FREQUENCY_FACTOR: Record<ExpenseFrequency, number> = { mensual: 1, quincenal: 2, semanal: 52 / 12 };

export const isExpenseActive = (e: Loose): boolean => e.isActive !== false && e.active !== false;

export function expenseAmount(e: Loose): number {
  return toNumber(e.amount ?? e.monto ?? e.monthlyAmount ?? e.cost);
}

export function expenseFrequency(e: Loose): ExpenseFrequency {
  const f = e.frequency ?? e.frecuencia;
  return f === 'quincenal' || f === 'semanal' ? f : 'mensual';
}

/** Equivalente mensual de un gasto fijo activo (quincenal ×2, semanal ×52/12); 0 si está inactivo. */
export function monthlyEquivalent(e: Loose): number {
  if (!isExpenseActive(e)) return 0;
  return round2(expenseAmount(e) * FREQUENCY_FACTOR[expenseFrequency(e)]);
}

function toMillis(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object') {
    const o = v as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof o.toDate === 'function') return o.toDate().getTime();
    const secs = typeof o.seconds === 'number' ? o.seconds : o._seconds;
    return typeof secs === 'number' ? secs * 1000 : null;
  }
  const t = typeof v === 'number' ? v : Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

/**
 * Nómina mensual: sueldos de usuarios no archivados contratados antes de que termine el periodo. Sin `hireDate` se
 * cuentan siempre (no hay con qué saber desde cuándo). Recibe filas de `payrollRows` (./hr): el sueldo sale de
 * `users/{uid}/private/hr`, no del doc de usuario (D26).
 */
export function monthlyPayroll(users: readonly Loose[], periodEnd: Date): number {
  const end = periodEnd.getTime();
  return round2(
    users.reduce((sum, u) => {
      if (u.isArchived === true) return sum;
      const hired = toMillis(u.hireDate);
      if (hired !== null && hired >= end) return sum;
      return sum + Math.max(0, toNumber(u.monthlySalary));
    }, 0),
  );
}

// ── Libro de caja (cashDrawerTransactions) ───────────────────────────────────
// Movimientos históricos de flotilla: siguen en la colección aunque el módulo se retire. Sin este filtro el corte
// contaría los abonos de renta como ingreso del taller y los gastos de vehículo como egreso.
export const LEGACY_FLEET_TX_TYPES: ReadonlySet<string> = new Set(['Flotilla', 'GastoVehiculo', 'RetiroSocio', 'OwnerWithdrawal']);

/**
 * De dónde sale un movimiento de caja. Los escritores nuevos guardan `origin`; los viejos se infieren.
 * - service / sale / purchase: cobro o pago de un documento que ya cuenta en los reportes (la orden, la venta, la
 *   compra); en el estado de resultados no suman otra vez.
 * - supplier_payment / customer_payment: abono a una cuenta por pagar o por cobrar; mueve saldo, no es gasto ni
 *   ingreso nuevo.
 * - card_fee: comisión de terminal; es egreso propio.
 * - manual: entrada o salida capturada a mano; es ingreso o egreso propio.
 * - legacy_fleet: flotilla histórica; fuera de todo reporte del taller.
 */
export const CASH_ORIGINS = ['service', 'sale', 'purchase', 'supplier_payment', 'customer_payment', 'card_fee', 'manual', 'legacy_fleet'] as const;
export type CashOrigin = (typeof CASH_ORIGINS)[number];

const ORIGIN_SET: ReadonlySet<string> = new Set(CASH_ORIGINS);
const PNL_ORIGINS: ReadonlySet<CashOrigin> = new Set<CashOrigin>(['manual', 'card_fee']);

export type CashDirection = 'in' | 'out';

export interface CashTxLike {
  [key: string]: unknown;
  type?: unknown;
  relatedType?: unknown;
  concept?: unknown;
  origin?: unknown;
  reversalOf?: unknown;
  paymentMethod?: unknown;
  method?: unknown;
  amount?: unknown;
}

export interface CashTxClass {
  /** Sentido real del dinero en este movimiento. */
  direction: CashDirection;
  origin: CashOrigin;
  channel: MoneyChannel;
  amount: number;
  isReversal: boolean;
  /** Sentido del movimiento original (en una reversa es el contrario de `direction`). */
  lineDirection: CashDirection;
  /** Importe con signo sobre la línea original: una reversa resta de la línea de lo que revierte. */
  lineAmount: number;
  /** Entra al corte de caja del día. */
  inCashCut: boolean;
  /** Suma en el estado de resultados (Movimientos y Resumen). */
  inProfitAndLoss: boolean;
}

export function cashTxDirection(t: CashTxLike): CashDirection {
  const type = String(t.type ?? '').toLowerCase();
  if (type === 'salida' || type === 'out') return 'out';
  if (type === 'entrada' || type === 'in' || type === 'venta' || type === 'servicio') return 'in';
  return /compra|purchase|gasto/.test(String(t.relatedType ?? '').toLowerCase()) ? 'out' : 'in';
}

export function cashTxOrigin(t: CashTxLike): CashOrigin {
  if (typeof t.origin === 'string' && ORIGIN_SET.has(t.origin)) return t.origin as CashOrigin;
  const related = String(t.relatedType ?? '');
  const type = String(t.type ?? '');
  if (LEGACY_FLEET_TX_TYPES.has(related) || LEGACY_FLEET_TX_TYPES.has(type)) return 'legacy_fleet';
  const out = cashTxDirection(t) === 'out';
  if (related === 'Servicio' || type === 'Servicio') return out ? 'card_fee' : 'service';
  if (related === 'Venta' || type === 'Venta') return out ? 'card_fee' : 'sale';
  if (related === 'Compra' || related === 'Purchase') return 'purchase';
  if (typeof t.concept === 'string' && t.concept.startsWith('Pago a proveedor')) return 'supplier_payment';
  return 'manual';
}

export function classifyCashTx(t: CashTxLike): CashTxClass {
  const direction = cashTxDirection(t);
  const origin = cashTxOrigin(t);
  const amount = round2(Math.abs(toNumber(t.amount)));
  const isReversal = typeof t.reversalOf === 'string' && t.reversalOf.length > 0;
  const lineDirection: CashDirection = isReversal ? (direction === 'in' ? 'out' : 'in') : direction;
  return {
    direction,
    origin,
    channel: moneyChannel(t.paymentMethod ?? t.method),
    amount,
    isReversal,
    lineDirection,
    lineAmount: isReversal ? -amount : amount,
    inCashCut: origin !== 'legacy_fleet',
    inProfitAndLoss: PNL_ORIGINS.has(origin),
  };
}
