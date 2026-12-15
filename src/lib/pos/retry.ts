// Reintentos de una operación cuyo commit sí se aplicó pero cuya respuesta se perdió (red, o el reintento automático de
// la transacción del SDK): la segunda vuelta encuentra la operación hecha y debe reportarla como propia, no como ajena.
import { parseAnyDate } from '../date-mx';

/** Repetir el mismo cierre (mismo autor y motivo) dentro de esta ventana se toma como el reintento de la misma petición. */
export const OWN_RETRY_WINDOW_MS = 10 * 60_000;

export interface ClosedBy {
  byUid: unknown;
  reason: unknown;
  at: unknown;
}

/** ¿La cancelación o anulación que ya está guardada es la de esta misma petición? */
export function isOwnRetry(closed: ClosedBy, actorId: string, reason: string, now: Date = new Date()): boolean {
  if (closed.byUid !== actorId) return false;
  if (typeof closed.reason !== 'string' || closed.reason.trim() !== reason.trim()) return false;
  const at = parseAnyDate(closed.at);
  if (!at) return false;
  const age = now.getTime() - at.getTime();
  return age >= -OWN_RETRY_WINDOW_MS && age <= OWN_RETRY_WINDOW_MS;
}
