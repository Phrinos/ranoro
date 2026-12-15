// src/lib/pos/purchase-math.ts
// Reglas puras de compras y cuentas por pagar: fecha de compra, vencimiento y saldo pendiente.
import { dayKeyFromPickerDate, isDayKey, mxDayKey, mxDayStart, parseAnyDate } from '../date-mx';
import { round2, toNumber } from '../money';
import { PosError } from './errors';

/** Una compra con tarjeta o transferencia no toca la caja del taller; el efectivo sí. */
export const PURCHASE_PAYMENT_METHODS = ['Efectivo', 'Transferencia', 'Tarjeta', 'Crédito'] as const;
export type PurchasePaymentMethod = (typeof PURCHASE_PAYMENT_METHODS)[number];

export const SUPPLIER_PAYMENT_METHODS = ['Efectivo', 'Transferencia', 'Tarjeta'] as const;
export type SupplierPaymentMethod = (typeof SUPPLIER_PAYMENT_METHODS)[number];

export const isCreditPurchaseMethod = (method: unknown): boolean => {
  const m = String(method ?? '').toLowerCase();
  return m === 'crédito' || m === 'credito';
};

export const isCashMethod = (method: unknown): boolean => String(method ?? '').toLowerCase() === 'efectivo';

export type PayableStatus = 'Pendiente' | 'Pagado Parcialmente' | 'Pagado' | 'Cancelado';
/** Incluye los estados en inglés de cuentas viejas para no perderlas al consultar. */
export const OPEN_PAYABLE_STATUSES: readonly string[] = ['Pendiente', 'Pagado Parcialmente', 'pending', 'overdue', 'partial'];

/** Llave 'yyyy-MM-dd' de un vencimiento guardado como llave, ISO o Timestamp. */
export function dueDayKey(value: unknown): string | null {
  if (isDayKey(value)) return value;
  const d = parseAnyDate(value);
  return d ? mxDayKey(d) : null;
}

export interface PayableState {
  total: number;
  paid: number;
  pending: number;
  status: PayableStatus;
  dueKey: string | null;
  overdue: boolean;
}

type Loose = Record<string, unknown>;

export function payableState(account: Loose, now: Date = new Date()): PayableState {
  const total = round2(toNumber(account.totalAmount ?? account.amount));
  const paid = round2(toNumber(account.paidAmount));
  const pending = Math.max(0, round2(total - paid));
  const dueKey = dueDayKey(account.dueDate);
  const status: PayableStatus =
    account.status === 'Cancelado' ? 'Cancelado' : pending <= 0.005 ? 'Pagado' : paid > 0 ? 'Pagado Parcialmente' : 'Pendiente';
  const open = status === 'Pendiente' || status === 'Pagado Parcialmente';
  return { total, paid, pending: open ? pending : 0, status, dueKey, overdue: open && !!dueKey && dueKey < mxDayKey(now) };
}

/** Σ (total − pagado) de las cuentas abiertas. */
export const totalPayablePending = (accounts: ReadonlyArray<Loose>, now?: Date): number =>
  round2(accounts.reduce((s, a) => s + payableState(a, now).pending, 0));

/**
 * Instante de la compra: el día que eligió el usuario (calendario de CDMX) con la hora actual, para que una compra de
 * hoy no quede a medianoche y una de ayer caiga en ayer. No se aceptan días futuros.
 */
export function purchaseDateFromPicker(picked: Date | string | null | undefined, now: Date = new Date()): string {
  const today = mxDayKey(now);
  if (!picked) return now.toISOString();
  const dayKey = typeof picked === 'string' ? (isDayKey(picked) ? picked : null) : dayKeyFromPickerDate(picked);
  if (!dayKey) throw new PosError('INVALID', 'La fecha de compra no es válida.');
  if (dayKey > today) throw new PosError('INVALID', 'La fecha de compra no puede ser futura.');
  const sinceMidnight = now.getTime() - mxDayStart(today).getTime();
  return new Date(mxDayStart(dayKey).getTime() + sinceMidnight).toISOString();
}

/** Vencimiento de una compra a crédito como llave de día; obligatorio y no antes del día de la compra. */
export function dueDateKeyFromPicker(picked: Date | string | null | undefined, purchaseDateIso: string): string {
  if (!picked) throw new PosError('INVALID', 'Una compra a crédito necesita fecha de vencimiento.');
  const key = typeof picked === 'string' ? (isDayKey(picked) ? picked : null) : dayKeyFromPickerDate(picked);
  if (!key) throw new PosError('INVALID', 'La fecha de vencimiento no es válida.');
  if (key < mxDayKey(new Date(purchaseDateIso))) throw new PosError('INVALID', 'El vencimiento no puede ser antes de la fecha de compra.');
  return key;
}
