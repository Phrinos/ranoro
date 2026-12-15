// src/lib/service-delivery-date.ts
// Fecha de entrega de una orden «Entregado» a la que le falta `deliveryDateTime`. Caja, Movimientos, Resumen, el corte y
// el cron del tablero consultan las órdenes por ese campo: sin él, la orden no existe para el dinero.
// Sin imports a propósito: la usan la capa de servicios y scripts/rellenar-fecha-entrega.ts, que corre con node y no
// resuelve el alias '@/' ni imports relativos sin extensión.

/** Orden de preferencia: el cierre registrado, el último pago, la fecha de la orden, su recepción y su alta. */
export const DELIVERY_DATE_SOURCES = ['completedAt', 'closedAt', 'payments', 'serviceDate', 'receptionDateTime', 'createdAt'] as const;
export type DeliveryDateSource = (typeof DELIVERY_DATE_SOURCES)[number];

export interface InferredDeliveryDate {
  date: Date;
  source: DeliveryDateSource;
}

type Loose = Record<string, unknown>;

/** ISO, 'yyyy-MM-dd' (medianoche de CDMX, UTC-6), Date, milisegundos, Timestamp o {seconds}; lo demás es null. */
export function toDeliveryDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  let d: Date | null = null;
  if (v instanceof Date) d = v;
  else if (typeof v === 'number') d = new Date(v);
  else if (typeof v === 'string') {
    const s = v.trim();
    d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T06:00:00.000Z`) : new Date(s);
  } else if (typeof v === 'object') {
    const o = v as { toDate?: () => Date; seconds?: number; _seconds?: number; nanoseconds?: number };
    if (typeof o.toDate === 'function') d = o.toDate();
    else {
      const secs = typeof o.seconds === 'number' ? o.seconds : o._seconds;
      if (typeof secs === 'number') d = new Date(secs * 1000 + Math.floor((o.nanoseconds ?? 0) / 1e6));
    }
  }
  return d && Number.isFinite(d.getTime()) ? d : null;
}

export const hasDeliveryDate = (record: Loose): boolean => toDeliveryDate(record.deliveryDateTime) !== null;

/**
 * Solo falta si no hay nada: ausente, null o texto vacío. Un valor presente que no se puede leer NO se pisa: puede ser
 * una fecha real en un formato que aquí no se entiende (p. ej. un Timestamp que el formulario volvió `Invalid Date`).
 */
export const isMissingDeliveryDate = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function lastPaymentDate(payments: unknown): Date | null {
  if (!Array.isArray(payments)) return null;
  let last: Date | null = null;
  for (const p of payments) {
    const d = toDeliveryDate((p as { date?: unknown } | null)?.date);
    if (d && (!last || d > last)) last = d;
  }
  return last;
}

/** La mejor fecha disponible en la orden; null si no trae ninguna (no se inventa). */
export function inferDeliveryDate(record: Loose): InferredDeliveryDate | null {
  for (const source of DELIVERY_DATE_SOURCES) {
    const date = source === 'payments' ? lastPaymentDate(record.payments) : toDeliveryDate(record[source]);
    if (date) return { date, source };
  }
  return null;
}

/**
 * Lo que hay que agregar al guardar una orden: `deliveryDateTime` si queda «Entregado» y el campo falta (la mejor fecha
 * disponible; `now` solo si la orden no trae ninguna). Null si no hace falta nada o si hay un valor que no se pisa.
 */
export function deliveryDatePatch(record: Loose, now: Date = new Date()): { deliveryDateTime: string } | null {
  if (record.status !== 'Entregado' || !isMissingDeliveryDate(record.deliveryDateTime)) return null;
  return { deliveryDateTime: (inferDeliveryDate(record)?.date ?? now).toISOString() };
}
