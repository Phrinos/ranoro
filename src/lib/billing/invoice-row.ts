// src/lib/billing/invoice-row.ts
// Un CFDI emitido tal como lo ve el panel /facturacion (lo arma el servidor desde `cfdiInvoices`). Neutro: lo importan
// las Server Actions y las pestañas del panel.

export interface InvoiceBillingData {
  rfc: string;
  name: string;
  email: string;
  zip: string;
  taxSystem: string;
  cfdiUse: string | null;
}

export interface InvoiceRow {
  invoiceId: string;
  uuid: string | null;
  folio: string;
  ticketCollection: 'serviceRecords' | 'sales';
  ticketId: string;
  total: number;
  /** Estado del CFDI en Facturapi: valid, pending, canceled… */
  status: string;
  /** Estado de la solicitud de cancelación: none, pending, accepted, rejected, expired, verifying. */
  cancellationStatus: string;
  cancellationMotive: string | null;
  livemode: boolean;
  invoicedAt: string;
  customerName: string | null;
  billing: InvoiceBillingData | null;
  paymentForm: string | null;
  emailSentAt: string | null;
}

export type InvoiceTone = 'ok' | 'warning' | 'muted' | 'danger';

/** Lo que el panel dice de un CFDI: su estado y el de su cancelación, que depende de que el receptor la acepte. */
export function invoiceStatusInfo(status: string, cancellationStatus: string): { label: string; tone: InvoiceTone } {
  if (status === 'canceled' || status === 'cancelled') return { label: 'Cancelada', tone: 'muted' };
  if (status === 'pending') return { label: 'Timbrando', tone: 'warning' };
  if (status === 'failed') return { label: 'Falló el timbrado', tone: 'danger' };
  switch (cancellationStatus) {
    case 'pending':
    case 'verifying':
      return { label: 'Cancelación pendiente', tone: 'warning' };
    case 'rejected':
      return { label: 'Vigente · cancelación rechazada', tone: 'danger' };
    case 'expired':
      return { label: 'Vigente · cancelación vencida', tone: 'danger' };
    default:
      return { label: 'Vigente', tone: 'ok' };
  }
}

/** Se puede pedir la cancelación de un CFDI vigente sin otra solicitud en curso. */
export const canRequestCancellation = (row: Pick<InvoiceRow, 'status' | 'cancellationStatus'>): boolean =>
  row.status === 'valid' && row.cancellationStatus !== 'pending' && row.cancellationStatus !== 'verifying';

/**
 * Motivos que se ofrecen (BILL-04): 02 errores sin relación y 03 operación no realizada. 01 (con sustituto) y 04
 * (factura global) piden otro CFDI que este sistema no emite.
 */
export const CANCEL_MOTIVES = {
  '02': 'Comprobante emitido con errores sin relación',
  '03': 'No se llevó a cabo la operación',
} as const;
export type CancelMotive = keyof typeof CANCEL_MOTIVES;
export const isCancelMotive = (v: unknown): v is CancelMotive => v === '02' || v === '03';
