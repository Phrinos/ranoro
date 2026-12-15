// src/hooks/usePermissions.ts
"use client";

import * as React from 'react';
import { useRolesState } from '@/lib/contexts/roles-context';
import { useAuthContext } from '@/lib/contexts/auth-context';
import { ALL_PERMISSIONS, PERMISSION_GROUPS, RETIRED_FLEET_PERMISSIONS } from '@/lib/permissions';
import { findRoleDoc, isSuperAdminRole, ruleRoleOf } from '@/lib/roles';
import type { AppRole } from '@/types';

const LABEL_TO_ID = new Map<string, string>();
const VALID_IDS = new Set<string>();

for (const group of PERMISSION_GROUPS) {
  for (const perm of group.permissions) {
    VALID_IDS.add(perm.id);
    LABEL_TO_ID.set(perm.label, perm.id);
  }
}

const LEGACY_ID_MAP: Record<string, readonly string[]> = {
  ...RETIRED_FLEET_PERMISSIONS,
  // Sin pantalla que los evalúe (SHARED-02): se quitaron del catálogo y no dan nada.
  'dashboard:view': [],
  'admin:view_audit': [],
  'reports:view': [],
  'reports:export': [],
  'reports:view_payroll': [],
  'services:view_history': ['services:view'],
  'inventory:manage': ['inventory:view', 'inventory:create', 'inventory:edit', 'inventory:delete'],
  'inventory:view_public_info': ['inventory:view'],
  'finances:view_report': ['finances:view'],
  'personnel:manage': ['admin:manage_users_roles'],
  'audits:view': [],
  'ticket_config:manage': ['admin:settings'],
  'workshop:manage': ['admin:settings'],
};

export function normalizePermissions(raw: readonly unknown[] | null | undefined): Set<string> {
  const resolved = new Set<string>();
  for (const perm of Array.isArray(raw) ? raw : []) {
    if (typeof perm !== 'string') continue;
    if (VALID_IDS.has(perm)) {
      resolved.add(perm);
      continue;
    }
    const fromLabel = LABEL_TO_ID.get(perm);
    if (fromLabel) {
      resolved.add(fromLabel);
      continue;
    }
    const fromLegacy = Object.hasOwn(LEGACY_ID_MAP, perm) ? LEGACY_ID_MAP[perm] : undefined;
    if (fromLegacy) {
      for (const newId of fromLegacy) resolved.add(newId);
    }
  }
  return resolved;
}

/**
 * Permisos de interfaz de un usuario. Solo cuenta un `users.role` que las reglas reconocen (texto exacto, D26): con
 * cualquier otro rol las reglas niegan todo, así que la interfaz tampoco ofrece nada (SEC-10). El Superadministrador
 * tiene todo; Asesor y Técnico, lo de su documento de `appRoles` (se busca sin acentos ni mayúsculas). Nunca truena con
 * un `role`, un `name` o unos `permissions` ausentes o de otro tipo (C1V-AUTH-B01).
 */
export function permissionsFor(
  user: { role?: unknown } | null | undefined,
  roles: readonly (AppRole | null | undefined)[],
): Set<string> {
  const role = ruleRoleOf(user?.role);
  if (!role) return new Set<string>();
  if (role === 'Superadministrador') return new Set(ALL_PERMISSIONS.map((p) => p.id));
  const raw: unknown = findRoleDoc(roles, role)?.permissions;
  return normalizePermissions(Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string') : []);
}

export interface PermissionsState {
  permissions: Set<string>;
  /** Ya se puede decidir: hay usuario y (si no es Superadministrador) ya cargaron los roles. */
  ready: boolean;
  /** Los roles no cargaron tras varios intentos. */
  failed: boolean;
  retry: () => void;
}

/** Permisos del usuario actual con su estado de carga: quien niega acceso debe esperar a `ready`. */
export function usePermissionsState(): PermissionsState {
  const { currentUser, isLoading } = useAuthContext();
  const { roles, loaded, failed, retry } = useRolesState();
  const permissions = React.useMemo(() => permissionsFor(currentUser, roles), [currentUser, roles]);
  const ready = !isLoading && (isSuperAdminRole(currentUser?.role) || loaded);
  return { permissions, ready, failed: !ready && failed, retry };
}

/** Permisos del usuario actual (vacío mientras cargan los roles; para gatear acciones, no para negar la página). */
export const usePermissions = (): Set<string> => usePermissionsState().permissions;
