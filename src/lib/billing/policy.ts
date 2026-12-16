// src/lib/billing/policy.ts
// Reglas de la autofacturación en /facturar (CFDI 4.0 vía Facturapi), en un solo lugar: las leen el servidor
// (src/app/(public)/facturar/actions.ts), el portal, la hoja de servicio y los textos (PIVOT-36, BILL-25).
// Neutro: sin Firebase ni Facturapi, se importa desde cliente y servidor.
import { formatInTimeZone } from 'date-fns-tz';
import { MX_TZ, mxMonthKey, parseAnyDate } from '../date-mx';

export const INVOICE_POLICY = {
  /** Horas desde la entrega (orden) o la venta para pedir la factura. */
  maxHours: 48,
  /** El último día del mes, hasta esta hora (CDMX). */
  endOfMonthCutoffHour: 20,
  /** Costo administrativo por cancelar o volver a emitir por errores en los datos del cliente (MXN). */
  reissueFeeMXN: 250,
} as const;

/** Solo se factura lo que ya se pagó y se entregó (BILL-01, SEC-V01). */
export const INVOICEABLE_STATUS = { serviceRecords: 'Entregado', sales: 'Completado' } as const;

export type TicketCollection = keyof typeof INVOICEABLE_STATUS;

export const INVOICE_MESSAGES = {
  paused: 'La facturación en línea no está disponible por el momento.',
  notFound:
    'No encontramos una compra con ese folio y ese monto. Revisa que el folio y el monto con IVA sean exactos. Las órdenes de servicio se facturan desde el enlace de tu orden; si no lo tienes, pídelo al taller.',
  linkNotFound: 'No encontramos la orden de este enlace. Pide al taller el enlace vigente de tu orden.',
  notInvoiceable: 'Este ticket todavía no se puede facturar: solo se facturan servicios entregados y compras pagadas.',
  cancelled: 'Este ticket fue cancelado y no se puede facturar.',
  credit: 'Las ventas a crédito no se facturan en línea. Solicita tu factura directamente en el taller.',
  previousCancelled:
    'La factura de este ticket se canceló. Para emitir una nueva, solicítala directamente en el taller.',
  noDate: 'No pudimos validar la fecha de este ticket. Solicita tu factura directamente en el taller.',
  expired: `El plazo de ${INVOICE_POLICY.maxHours} horas para facturar este ticket ya venció.`,
  otherMonth: 'Solo se pueden facturar tickets del mes en curso.',
  endOfMonthClosed: `El último día del mes la facturación cierra a las ${INVOICE_POLICY.endOfMonthCutoffHour}:00 h (hora del centro).`,
  tooManyAttempts: 'Hiciste demasiados intentos en poco tiempo. Espera unos minutos e inténtalo de nuevo.',
  inProgress: 'Ya hay una factura en proceso para este ticket. Espera un minuto y vuelve a buscarlo.',
  generic: 'No pudimos completar la solicitud. Inténtalo de nuevo en unos minutos.',
} as const;

/** Fecha que cuenta para el plazo: la entrega de la orden o la de la venta. */
export function invoicingDateOf(ticket: Record<string, unknown>, collection: TicketCollection): Date | null {
  return collection === 'serviceRecords'
    ? parseAnyDate(ticket.deliveryDateTime)
    : parseAnyDate(ticket.saleDate ?? ticket.createdAt);
}

/**
 * ¿Se puede facturar hoy un ticket de esa fecha? 48 h desde la entrega o la venta, dentro del mismo mes de CDMX y, el
 * último día del mes, antes de las 20:00. Sin fecha legible no se factura (falla cerrado). null = sí se puede.
 */
export function invoicingWindowError(ticketDate: Date | null, now: Date = new Date()): string | null {
  if (!ticketDate) return INVOICE_MESSAGES.noDate;
  const hours = (now.getTime() - ticketDate.getTime()) / 3_600_000;
  if (hours > INVOICE_POLICY.maxHours) return INVOICE_MESSAGES.expired;
  if (mxMonthKey(now) !== mxMonthKey(ticketDate)) return INVOICE_MESSAGES.otherMonth;
  const tomorrow = new Date(now.getTime() + 24 * 3_600_000);
  const isLastDay = mxMonthKey(tomorrow) !== mxMonthKey(now);
  const hourMx = Number(formatInTimeZone(now, MX_TZ, 'H'));
  if (isLastDay && hourMx >= INVOICE_POLICY.endOfMonthCutoffHour) return INVOICE_MESSAGES.endOfMonthClosed;
  return null;
}

/** El texto de las políticas que ve el cliente antes de facturar (portal y hoja de servicio). */
export const INVOICE_POLICY_TEXT = {
  window: `Tienes ${INVOICE_POLICY.maxHours} horas desde la entrega de tu vehículo o tu compra para facturar, dentro del mismo mes. El último día del mes, antes de las ${INVOICE_POLICY.endOfMonthCutoffHour}:00 h.`,
  reissue: `Cancelar o volver a emitir una factura por errores en los datos que capturaste tiene un costo administrativo de $${INVOICE_POLICY.reissueFeeMXN}.00 MXN.`,
} as const;
