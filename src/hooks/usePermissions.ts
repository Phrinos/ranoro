// src/hooks/usePermissions.ts
"use client";

import * as React from 'react';
import { useRoles } from '@/lib/contexts/roles-context';
import { useAuthContext } from '@/lib/contexts/auth-context';
import { ALL_PERMISSIONS, PERMISSION_GROUPS } from '@/lib/permissions';

const LABEL_TO_ID = new Map<string, string>();
const VALID_IDS = new Set<string>();

for (const group of PERMISSION_GROUPS) {
  for (const perm of group.permissions) {
    VALID_IDS.add(perm.id);
    LABEL_TO_ID.set(perm.label, perm.id);
  }
}

const LEGACY_ID_MAP: Record<string, string[]> = {
  'dashboard:view': [],
  'services:view_history': ['services:view'],
  'inventory:manage': ['inventory:view', 'inventory:create', 'inventory:edit', 'inventory:delete'],
  'inventory:view_public_info': ['inventory:view'],
  'fleet:manage': ['fleet:view', 'fleet:create', 'fleet:edit', 'vehicles:view', 'vehicles:manage'],
  'rentals:view': ['fleet:view'],
  'rentals:manage': ['fleet:manage_rentals'],
  'finances:view_report': ['finances:view'],
  'personnel:manage': ['admin:manage_users_roles'],
  'audits:view': ['admin:view_audit'],
  'ticket_config:manage': ['admin:settings'],
  'workshop:manage': ['admin:settings'],
};

export function normalizePermissions(raw: string[]): Set<string> {
  const resolved = new Set<string>();
  for (const perm of raw) {
    if (VALID_IDS.has(perm)) {
      resolved.add(perm);
      continue;
    }
    const fromLabel = LABEL_TO_ID.get(perm);
    if (fromLabel) {
      resolved.add(fromLabel);
      continue;
    }
    const fromLegacy = LEGACY_ID_MAP[perm];
    if (fromLegacy) {
      for (const newId of fromLegacy) resolved.add(newId);
    }
  }
  return resolved;
}

/**
 * Hook reactivo para obtener los permisos del usuario actual desde AuthContext y RolesContext.
 */
export const usePermissions = (): Set<string> => {
  const { currentUser } = useAuthContext();
  const roles = useRoles();

  return React.useMemo(() => {
    if (!currentUser) return new Set<string>();
    if (currentUser.role === 'Superadministrador') {
      return new Set(ALL_PERMISSIONS.map((p) => p.id));
    }
    const normalizedRole = currentUser.role.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const userRole = roles.find(
      (r) =>
        r &&
        r.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === normalizedRole
    );
    const rawPermissions = userRole?.permissions || [];
    return normalizePermissions(rawPermissions);
  }, [currentUser, roles]);
};
