// src/app/(app)/usuarios/lib/user-rules.ts
// Reglas puras de usuarios, roles y pestañas (sin Firebase ni React) para probarlas en Vitest.
import { ALL_PERMISSIONS, PERMISSION_GROUPS } from '@/lib/permissions';
import { fixedRoleFromName, isSuperAdminRole, roleKey } from '@/lib/roles';

interface UserLike {
  id: string;
  role?: unknown;
  isArchived?: boolean;
}

export type StandingChange = { kind: 'archive' } | { kind: 'role'; role: string };

/**
 * Devuelve el motivo por el que NO se puede archivar o cambiar el rol de `target`, o null si se puede (AUTH-22).
 * Nadie se archiva ni se quita el rol de Superadministrador a sí mismo, y siempre queda al menos un Superadministrador
 * activo que pueda administrar el sistema.
 */
export function guardUserChange(params: {
  actorId: string;
  target: UserLike;
  users: readonly UserLike[];
  change: StandingChange;
}): string | null {
  const { actorId, target, users, change } = params;
  const losesSuperAdmin =
    change.kind === 'archive' ? true : !isSuperAdminRole(change.role);
  if (change.kind === 'archive' && target.id === actorId) return 'No puedes archivarte a ti mismo.';
  if (!isSuperAdminRole(target.role) || target.isArchived || !losesSuperAdmin) return null;
  if (target.id === actorId) return 'No puedes quitarte el rol de Superadministrador a ti mismo.';
  const otherActiveAdmins = users.filter((u) => u.id !== target.id && !u.isArchived && isSuperAdminRole(u.role));
  if (otherActiveAdmins.length === 0) {
    return change.kind === 'archive'
      ? 'Es el último Superadministrador activo: no se puede archivar.'
      : 'Es el último Superadministrador activo: no se le puede cambiar el rol.';
  }
  return null;
}

/** Los ids a guardar en un rol: solo los del catálogo, sin repetir y en el orden del catálogo. */
export function permissionsToSave(selected: Iterable<string>): string[] {
  const chosen = new Set(selected);
  return ALL_PERMISSIONS.map((p) => p.id).filter((id) => chosen.has(id));
}

export const PERMISSION_SECTIONS = PERMISSION_GROUPS.map((g) => ({ name: g.groupName, permissions: g.permissions }));

/** Documentos de `appRoles` que ya no son un rol fijo, con cuántos usuarios traen ese texto de rol. */
export function legacyRoles<R extends { id: string; name?: unknown }>(
  roles: readonly R[],
  users: readonly UserLike[],
): { role: R; userCount: number }[] {
  return roles
    .filter((r) => fixedRoleFromName(r.name) === null)
    .map((role) => {
      const key = roleKey(role.name);
      return { role, userCount: users.filter((u) => roleKey(u.role) === key).length };
    });
}

/** La pestaña de la URL si es una de las válidas; si no, la primera (patrón CAT-28: la URL manda). */
export function tabFromParam<T extends string>(param: string | null | undefined, values: readonly T[]): T {
  return values.find((v) => v === param) ?? values[0];
}
