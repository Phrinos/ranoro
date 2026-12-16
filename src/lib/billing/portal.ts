// src/lib/billing/portal.ts
// Lo que el portal /facturar recibe de sus Server Actions. Neutro: lo importan la isla cliente y el servidor
// (src/lib/server/invoicing.ts). Nunca lleva el id del ticket ni datos del cliente (acta 012, BILL-05).

export interface PublicTicketSummary {
  kind: 'service' | 'sale';
  folio: string;
  /** Entrega de la orden o fecha de la venta (ISO). */
  date: string | null;
  total: number;
  lines: Array<{ description: string; amount: number }>;
  invoiced: boolean;
}

/**
 * Cómo acredita el cliente su ticket (D35): una orden de servicio solo con el id de su enlace `/s/…` (aleatorio); una
 * venta de mostrador con su folio, que es su id aleatorio, y el monto. Un folio de orden (`RNR-00001`, consecutivo)
 * tecleado no se busca entre las órdenes.
 */
export type TicketQuery = { link: string } | { folio: string; total: number };

export type FindTicketResult = { success: true; ticket: PublicTicketSummary } | { success: false; error: string };

export type CreateInvoiceResult =
  /** `pending`: Facturapi lo aceptó pero el SAT aún no lo timbra; el correo sale cuando quede vigente. */
  | { success: true; alreadyInvoiced: boolean; testMode: boolean; emailSent: boolean; pending: boolean }
  | { success: false; error: string; fieldErrors?: Record<string, string> };
