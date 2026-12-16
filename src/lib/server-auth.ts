import 'server-only';
import { NextResponse } from 'next/server';
import { getAdminAuth, getAdminDb } from '@/lib/firebaseAdmin';
import { STAFF_ROLES, ruleRoleOf } from '@/lib/roles';

export type MinRole = 'any' | 'staff' | 'superadmin';

export type AuthedActor = {
  uid: string;
  role: string;
};

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

async function verifyActor(idToken: string, minRole: MinRole): Promise<AuthedActor> {
  let decoded;
  try {
    decoded = await getAdminAuth().verifyIdToken(idToken);
  } catch {
    throw new AuthError(401, 'Token inválido o expirado');
  }

  const snap = await getAdminDb().collection('users').doc(decoded.uid).get();
  if (!snap.exists) throw new AuthError(403, 'Usuario no registrado');
  const data = (snap.data() || {}) as { role?: string; isArchived?: boolean };
  if (data.isArchived) throw new AuthError(403, 'Usuario archivado');
  const role = data.role || '';
  // Mismo criterio que firestore.rules: texto exacto de users.role (src/lib/roles.ts).
  const fixedRole = ruleRoleOf(role);

  if (minRole === 'superadmin' && fixedRole !== 'Superadministrador') {
    throw new AuthError(403, 'Requiere rol Superadministrador');
  }
  if (minRole === 'staff' && !(fixedRole && STAFF_ROLES.has(fixedRole))) {
    throw new AuthError(403, 'Requiere rol de operación');
  }
  if (!fixedRole) {
    throw new AuthError(403, 'Rol de usuario no autorizado');
  }

  return { uid: decoded.uid, role };
}

type RequireOpts = {
  minRole?: MinRole;
};

/**
 * Autoriza un route handler con `Authorization: Bearer <Firebase ID token>` de un usuario con rol suficiente (la llave
 * de servicio interno del bot de WhatsApp se retiró con él, SEC-16). Lanza AuthError (con .status) si no cumple.
 */
export async function requireAuth(request: Request, opts: RequireOpts = {}): Promise<AuthedActor> {
  const minRole = opts.minRole ?? 'staff';
  const authz = request.headers.get('authorization') || '';
  const token = authz.toLowerCase().startsWith('bearer ') ? authz.slice(7).trim() : '';
  if (!token) throw new AuthError(401, 'No autenticado');

  return verifyActor(token, minRole);
}

/**
 * Versión para route handlers que no quieren manejar el throw: retorna el actor
 * o una NextResponse de error lista para devolver.
 *
 *   const guard = await authGuard(request, { minRole: 'staff' });
 *   if ('response' in guard) return guard.response;
 *   const { actor } = guard;
 */
export async function authGuard(
  request: Request,
  opts: RequireOpts = {},
): Promise<{ actor: AuthedActor } | { response: NextResponse }> {
  try {
    const actor = await requireAuth(request, opts);
    return { actor };
  } catch (e) {
    if (e instanceof AuthError) {
      return { response: NextResponse.json({ error: e.message }, { status: e.status }) };
    }
    console.error('[auth] Error inesperado en authGuard:', e);
    return { response: NextResponse.json({ error: 'Error de autorización' }, { status: 500 }) };
  }
}

/**
 * Autoriza una Server Action. Como las Server Actions no exponen el Request,
 * el cliente debe pasar su Firebase ID token como argumento.
 * Lanza AuthError si no cumple.
 */
export async function requireActionAuth(
  idToken: string | undefined | null,
  opts: { minRole?: MinRole } = {},
): Promise<AuthedActor> {
  if (!idToken) throw new AuthError(401, 'No autenticado');
  return verifyActor(idToken, opts.minRole ?? 'staff');
}
