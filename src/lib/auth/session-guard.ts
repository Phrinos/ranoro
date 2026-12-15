// src/lib/auth/session-guard.ts
// Cuándo se expulsa a un usuario de la app (Corte 13: AUTH-01, AUTH-24, SHARED-V02). Solo con un dato DEFINITIVO:
//   - una lectura del SERVIDOR de users/{uid} que dice que no existe o que está archivado;
//   - una negación que sigue después de renovar el token y volver a leer del servidor (con las reglas de hoy, un
//     usuario archivado o sin perfil no puede leer su propio doc: `isActiveUser()` en firestore.rules);
//   - Auth que se niega a renovar el token porque la cuenta se deshabilitó o se revocó (lo hace «Archivar»).
// Un permission-denied pasajero (token renovándose), una caché vacía o un corte de red NO expulsan: se conserva lo que
// había y se reintenta. Sin React ni Firebase: se prueba en Node con dobles.

export const LOGIN_PATH = '/login';
export const ACCESS_DENIED_PATH = '/acceso-denegado';

export type ExpelReason = 'archived' | 'missing' | 'denied' | 'disabled';

/**
 * A dónde va la app cuando Auth avisa «sin sesión»; null si aquí nunca hubo sesión (el layout manda al login).
 * «Salir», el cierre por cambio de día y la expulsión borran el día guardado (`sessionMarker`) ANTES de cerrar la sesión,
 * y la marca es la misma para todas las pestañas. Si sigue ahí, la sesión la cerró Auth: la cuenta se deshabilitó, se
 * borró o se le revocaron las sesiones (lo hace «Archivar»), con la app abierta (también mientras se renovaba el token
 * para confirmar el acceso, `probing`) o cerrada (al arrancar, Auth recarga al usuario y con `user-disabled` lo descarta
 * sin avisar el motivo). Eso es acceso denegado. Sin la marca, otra pestaña salió: al login.
 */
export function authEndedDestination(state: {
  hadSession: boolean;
  probing: boolean;
  sessionMarker: boolean;
}): string | null {
  if (state.probing || state.sessionMarker) return ACCESS_DENIED_PATH;
  return state.hadSession ? LOGIN_PATH : null;
}

export type ProfileVerdict =
  | { kind: 'active'; data: Record<string, unknown> }
  | { kind: 'expel'; reason: ExpelReason }
  /** Todavía no se sabe (caché sin confirmar, red, error pasajero): no cambiar nada y esperar o reintentar. */
  | { kind: 'wait' };

export interface ProfileRead {
  exists: boolean;
  fromCache: boolean;
  data: Record<string, unknown> | undefined;
}

/** Códigos de Firebase Auth que significan que la cuenta ya no puede entrar. */
const DEAD_ACCOUNT_CODES = new Set([
  'auth/user-disabled',
  'auth/user-not-found',
  'auth/user-token-expired',
  'auth/invalid-user-token',
]);

export function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : '';
}

/** Lo que dice una lectura del perfil (getDoc u onSnapshot). Una lectura de caché nunca expulsa. */
export function verdictFromRead(read: ProfileRead): ProfileVerdict {
  if (!read.exists || !read.data) return read.fromCache ? { kind: 'wait' } : { kind: 'expel', reason: 'missing' };
  if (read.data.isArchived === true) return read.fromCache ? { kind: 'wait' } : { kind: 'expel', reason: 'archived' };
  return { kind: 'active', data: read.data };
}

export interface AccessProbe {
  /** `getIdToken(true)`: fuerza un token nuevo. */
  refreshToken(): Promise<unknown>;
  /** `getDocFromServer(users/{uid})`. */
  readFromServer(): Promise<ProfileRead>;
}

/**
 * Tras un error al leer el perfil, confirma con el servidor antes de decidir. Solo un permission-denied abre la
 * revisión; cualquier otro error (red, cuota, cancelación) es pasajero.
 */
export async function confirmAccess(probe: AccessProbe, firstError: unknown): Promise<ProfileVerdict> {
  if (errorCode(firstError) !== 'permission-denied') return { kind: 'wait' };
  try {
    await probe.refreshToken();
  } catch (error) {
    return DEAD_ACCOUNT_CODES.has(errorCode(error)) ? { kind: 'expel', reason: 'disabled' } : { kind: 'wait' };
  }
  try {
    return verdictFromRead(await probe.readFromServer());
  } catch (error) {
    return errorCode(error) === 'permission-denied' ? { kind: 'expel', reason: 'denied' } : { kind: 'wait' };
  }
}

/**
 * ¿La sesión es de un día anterior (cierre automático diario, CDMX)? `savedDay` es el día que se guardó al entrar a la
 * app y `lastSignInDay` el del último inicio de sesión en Auth: quien acaba de iniciar sesión hoy no se expulsa aunque
 * haya quedado guardado un día viejo (entró directo por /login sin pasar por la app).
 */
export function isStaleSession(savedDay: string | null, todayDay: string, lastSignInDay: string | null): boolean {
  return savedDay !== null && savedDay !== todayDay && lastSignInDay !== todayDay;
}

/** Espera antes del reintento número `attempt` (0, 1, 2…) de volver a escuchar el perfil. */
export function retryDelayMs(attempt: number): number {
  const delays = [2_000, 5_000, 15_000, 30_000];
  return delays[Math.min(Math.max(attempt, 0), delays.length - 1)];
}
