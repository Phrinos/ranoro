// src/lib/pos/sale-math.ts
// Reglas puras de una venta de mostrador: totales con IVA incluido, cobro (cambio solo del efectivo) y crédito del
// cliente (D19). Sin Firestore, para probarlas y reusarlas en el servicio, el formulario y el ticket.
import { PAYMENT_METHODS, type PaymentMethod } from '@/types';
import { parseAnyDate } from '../date-mx';
import { isCountedSale, isOfferedPaymentMethod, saleMetrics, type CostLookup } from '../finance-metrics';
import { round2, splitIva, toNumber } from '../money';
import { PosError } from './errors';

export const WALK_IN_CUSTOMER = 'Cliente Mostrador';

const normalizeText = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export const isWalkInCustomer = (name: unknown): boolean => {
  const n = normalizeText(name);
  return n === '' || n === normalizeText(WALK_IN_CUSTOMER);
};

/** D25: sin plazos de 9 a 24 MSI. */
export const POS_PAYMENT_METHODS: readonly PaymentMethod[] = PAYMENT_METHODS.filter(isOfferedPaymentMethod);

/** Cómo se abona a un crédito: lo que entra a caja el día del abono. */
export const CREDIT_PAYMENT_METHODS = ['Efectivo', 'Tarjeta', 'Transferencia'] as const;
export type CreditPaymentMethod = (typeof CREDIT_PAYMENT_METHODS)[number];

export const needsPaymentFolio = (method: unknown): boolean =>
  typeof method === 'string' && (method.includes('Tarjeta') || method.includes('Transferencia'));

export const saleLineTotal = (quantity: unknown, unitPrice: unknown): number => round2(toNumber(quantity) * toNumber(unitPrice));

export interface SaleTotals {
  /** Con IVA incluido. */
  total: number;
  subTotal: number;
  tax: number;
}

/** Total = Σ cantidad × precio de cada renglón; el IVA (16 %) se desglosa del total y absorbe el redondeo. */
export function saleTotals(lines: ReadonlyArray<{ quantity?: unknown; unitPrice?: unknown }>): SaleTotals {
  const total = round2(lines.reduce((s, l) => s + saleLineTotal(l.quantity, l.unitPrice), 0));
  const { net, iva } = splitIva(total);
  return { total, subTotal: net, tax: iva };
}

export interface SettledPayment {
  method: PaymentMethod;
  amount: number;
  folio?: string;
}

export interface SettledPayments {
  /** Lo que se aplica a la venta (Σ = total): el efectivo ya sin el cambio. */
  payments: SettledPayment[];
  /** Efectivo que entregó el cliente (antes del cambio); 0 si no hubo cambio. */
  cashReceived: number;
  change: number;
  /** Parte que queda a crédito del cliente (método «Crédito»). */
  creditAmount: number;
}

const OFFERED = new Set<string>(POS_PAYMENT_METHODS);

/**
 * Valida y asienta los pagos de una venta. Faltante → PAYMENT_MISMATCH. Un excedente solo se acepta si cabe en el
 * efectivo (es el cambio que se regresa) y se descuenta del efectivo; con tarjeta o transferencia no hay cambio.
 */
export function settleSalePayments(
  raw: ReadonlyArray<{ method?: unknown; amount?: unknown; folio?: unknown }>,
  total: number,
): SettledPayments {
  const list: SettledPayment[] = [];
  for (const p of raw ?? []) {
    const amount = round2(toNumber(p?.amount, NaN));
    if (!Number.isFinite(amount) || amount < 0) throw new PosError('INVALID', 'Un pago tiene un importe inválido.');
    if (amount === 0) continue;
    const method = typeof p?.method === 'string' ? p.method : '';
    if (!OFFERED.has(method)) throw new PosError('INVALID', method ? `«${method}» no se acepta como forma de pago.` : 'Falta el método de un pago.');
    const folio = typeof p?.folio === 'string' ? p.folio.trim() : '';
    if (needsPaymentFolio(method) && !folio) throw new PosError('INVALID', `Falta el folio o referencia del pago con ${method}.`);
    list.push({ method: method as PaymentMethod, amount, ...(folio ? { folio } : {}) });
  }
  const goal = round2(total);
  const paid = round2(list.reduce((s, p) => s + p.amount, 0));
  if (paid < goal - 0.005) {
    throw new PosError('PAYMENT_MISMATCH', `Los pagos suman ${paid.toFixed(2)} y la venta ${goal.toFixed(2)}: faltan ${round2(goal - paid).toFixed(2)}.`);
  }
  const excess = round2(paid - goal);
  const cashIn = round2(list.filter((p) => p.method === 'Efectivo').reduce((s, p) => s + p.amount, 0));
  let change = 0;
  if (excess > 0.005) {
    if (excess > cashIn + 0.005) {
      throw new PosError('PAYMENT_MISMATCH', 'Solo el efectivo da cambio: los pagos con tarjeta, transferencia o crédito no pueden pasar del total.');
    }
    change = excess;
    let left = excess;
    for (let i = list.length - 1; i >= 0 && left > 0; i--) {
      if (list[i].method !== 'Efectivo') continue;
      const take = Math.min(list[i].amount, left);
      list[i] = { ...list[i], amount: round2(list[i].amount - take) };
      left = round2(left - take);
    }
  }
  const payments = list.filter((p) => p.amount > 0);
  const creditAmount = round2(payments.filter((p) => p.method === 'Crédito').reduce((s, p) => s + p.amount, 0));
  return { payments, cashReceived: change > 0 ? cashIn : 0, change, creditAmount };
}

// ── Crédito del cliente (D19) ────────────────────────────────────────────────
export type CreditStatus = 'Pendiente' | 'Pagado Parcialmente' | 'Pagado' | 'Cancelado';
export const OPEN_CREDIT_STATUSES: readonly CreditStatus[] = ['Pendiente', 'Pagado Parcialmente'];

export interface CreditPaymentRecord {
  id: string;
  /** Llave del intento (la genera el diálogo): un reintento con la misma no vuelve a abonar. */
  requestId?: string;
  amount: number;
  method: string;
  date: string;
  folio?: string;
  note?: string;
  userId?: string;
  userName?: string;
}

type Loose = Record<string, unknown>;

/** Lo que se vendió a crédito: el campo de la venta o, en ventas viejas, la suma de sus pagos «Crédito». */
export function saleCreditAmount(sale: Loose): number {
  if (sale.creditAmount !== undefined && sale.creditAmount !== null) return round2(toNumber(sale.creditAmount));
  const payments = Array.isArray(sale.payments) ? (sale.payments as Loose[]) : [];
  return round2(payments.filter((p) => p?.method === 'Crédito').reduce((s, p) => s + toNumber(p?.amount), 0));
}

export function saleCreditPaid(sale: Loose): number {
  const list = Array.isArray(sale.creditPayments) ? (sale.creditPayments as Loose[]) : [];
  return round2(list.reduce((s, p) => s + toNumber(p?.amount), 0));
}

export const isCreditSale = (sale: Loose): boolean => saleCreditAmount(sale) > 0;

export interface CreditState {
  credit: number;
  paid: number;
  pending: number;
  status: CreditStatus | null;
}

export function saleCreditState(sale: Loose): CreditState {
  const credit = saleCreditAmount(sale);
  const paid = saleCreditPaid(sale);
  const pending = Math.max(0, round2(credit - paid));
  if (!(credit > 0)) return { credit: 0, paid: 0, pending: 0, status: null };
  if (sale.status === 'Cancelado') return { credit, paid, pending: 0, status: 'Cancelado' };
  const status: CreditStatus = pending <= 0.005 ? 'Pagado' : paid > 0 ? 'Pagado Parcialmente' : 'Pendiente';
  return { credit, paid, pending, status };
}

/** Últimos 10 dígitos del teléfono, o el nombre sin acentos ni mayúsculas: así se juntan las ventas de un cliente. */
export function customerKey(sale: Loose): string {
  const digits = String(sale.customerPhone ?? sale.whatsappNumber ?? '').replace(/\D/g, '');
  if (digits.length >= 10) return `tel:${digits.slice(-10)}`;
  return `nom:${normalizeText(sale.customerName)}`;
}

export interface CustomerCreditSummary {
  key: string;
  name: string;
  phone: string;
  credit: number;
  paid: number;
  pending: number;
  /** Ventas con saldo, de la más vieja a la más nueva. */
  sales: Array<Loose & { id: string; pending: number }>;
}

/** Saldo por cliente de las ventas a crédito con algo pendiente, de mayor a menor. */
export function summarizeCustomerCredit(sales: ReadonlyArray<Loose & { id: string }>): CustomerCreditSummary[] {
  const groups = new Map<string, CustomerCreditSummary>();
  for (const sale of sales) {
    const st = saleCreditState(sale);
    if (!(st.pending > 0)) continue;
    const key = customerKey(sale);
    const g = groups.get(key) ?? { key, name: '', phone: '', credit: 0, paid: 0, pending: 0, sales: [] };
    g.credit = round2(g.credit + st.credit);
    g.paid = round2(g.paid + st.paid);
    g.pending = round2(g.pending + st.pending);
    if (!g.name && typeof sale.customerName === 'string') g.name = sale.customerName.trim();
    if (!g.phone && typeof sale.customerPhone === 'string') g.phone = sale.customerPhone;
    g.sales.push({ ...sale, pending: st.pending });
    groups.set(key, g);
  }
  const at = (s: Loose) => parseAnyDate(s.saleDate)?.getTime() ?? 0;
  return [...groups.values()]
    .map((g) => ({ ...g, name: g.name || WALK_IN_CUSTOMER, sales: g.sales.sort((a, b) => at(a) - at(b)) }))
    .sort((a, b) => b.pending - a.pending);
}

export interface SalesKpis {
  count: number;
  total: number;
  avg: number;
  /** Utilidad sin IVA de las ventas no canceladas. */
  profit: number;
}

/**
 * KPIs de un listado de ventas, sin las canceladas. El mapa de costos (id → costo actual, archivados incluidos) es
 * obligatorio: una venta anterior al Corte 10 no trae costo congelado y sin él saldría con costo 0.
 */
export function salesKpis(sales: ReadonlyArray<Loose>, costs: CostLookup): SalesKpis {
  const counted = sales.filter(isCountedSale);
  const total = round2(counted.reduce((s, v) => s + toNumber(v.totalAmount), 0));
  return {
    count: counted.length,
    total,
    avg: counted.length ? round2(total / counted.length) : 0,
    profit: round2(counted.reduce((s, v) => s + saleMetrics(v, costs).profit, 0)),
  };
}
