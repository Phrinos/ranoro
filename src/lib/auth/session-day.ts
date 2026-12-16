// Día (CDMX) en que se entró a la app EN ESTE EQUIPO: lo usa el cierre automático diario (`isStaleSession`).
import { mxDayKey } from '@/lib/date-mx';

export const LOGIN_DATE_KEY = 'ranoro_login_date';

export function readSessionDay(): string | null {
  try {
    return window.localStorage.getItem(LOGIN_DATE_KEY);
  } catch {
    return null;
  }
}

export function writeSessionDay(day: string | null): void {
  try {
    if (day === null) window.localStorage.removeItem(LOGIN_DATE_KEY);
    else window.localStorage.setItem(LOGIN_DATE_KEY, day);
  } catch {
    // Sin localStorage la sesión sigue; solo se pierde el cierre automático al cambiar de día.
  }
}

/**
 * Inicio de sesión recién hecho en /login: el día guardado pasa a ser hoy. Sin esto, un día viejo que quedó en el equipo
 * (la pestaña se cerró sin «Salir» antes de medianoche) sacaba a la persona justo después de entrar.
 */
export function markSessionStart(now: Date = new Date()): void {
  writeSessionDay(mxDayKey(now));
}
