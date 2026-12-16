import { isSuperAdminRole } from '@/lib/roles';

export interface VehicleAccess {
  canView: boolean;
  canManage: boolean;
  canDelete: boolean;
}

export const VEHICLE_PAGE_PERMISSIONS = ['vehicles:view', 'vehicles:manage'];

/** Borrar un vehículo pide `vehicles:delete` y, como en firestore.rules (CAT-35), ser Superadministrador. */
export function vehicleAccess(permissions: ReadonlySet<string>, role: unknown): VehicleAccess {
  const canManage = permissions.has('vehicles:manage');
  return {
    canView: canManage || permissions.has('vehicles:view'),
    canManage,
    canDelete: permissions.has('vehicles:delete') && isSuperAdminRole(role),
  };
}
