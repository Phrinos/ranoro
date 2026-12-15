// Folio de las órdenes de servicio (D27): un consecutivo con prefijo RNR que asigna el servidor
// (src/lib/server/service-orders.ts) a cada orden nueva. Las órdenes viejas sin folio no se tocan: se muestran con los
// últimos 6 caracteres de su id, igual en lista, editor, ticket, hoja, portal y reportes.
// Sin imports a propósito: lo usan el cliente, el servidor y los scripts de Node.

export const SERVICE_FOLIO_PREFIX = 'RNR-';
const FOLIO_DIGITS = 5;

/**
 * 1 → «RNR-00001». Los folios aleatorios que dejó la herramienta vieja de Mantenimiento tienen 8 caracteres
 * (`generateTicketId`); el consecutivo tiene de 5 a 7 dígitos hasta las 10 millones de órdenes, así que no chocan.
 */
export function formatServiceFolio(n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new Error(`Consecutivo de folio inválido: ${n}`);
  return `${SERVICE_FOLIO_PREFIX}${String(n).padStart(FOLIO_DIGITS, '0')}`;
}

type FolioSource = { folio?: unknown; serviceId?: unknown; id?: unknown };

const nonEmpty = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/**
 * Folio para mostrar. Una copia pública (`publicServices`) trae su propio id (el publicId) y el de la orden en
 * `serviceId`: el respaldo sale siempre del id de la orden, para que portal y lista digan lo mismo.
 */
export function displayServiceFolio(record: FolioSource | null | undefined): string {
  if (!record) return '';
  const folio = nonEmpty(record.folio);
  if (folio) return folio;
  const id = nonEmpty(record.serviceId) ?? nonEmpty(record.id);
  return id ? id.slice(-6) : '';
}
