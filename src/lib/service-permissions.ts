// Qué puede hacer cada usuario con una orden de servicio. Une los permisos del rol (appRoles) con lo que firestore.rules
// le deja escribir al rol: el Técnico guarda solo por la Server Action con lista blanca (saveServiceAsTechnicianAction)
// y nunca cobra ni cancela, porque las reglas no le dejan escribir caja ni estados finales. Se evalúa igual en la UI y
// en cada handler (SHARED-02).

export const STAFF_ROLES = ['Superadministrador', 'Asesor'] as const;

export const isStaffRole = (role: unknown): boolean => role === 'Superadministrador' || role === 'Asesor';
export const isTechnicianRole = (role: unknown): boolean => role === 'Técnico' || role === 'Tecnico';
export const isSuperAdminRole = (role: unknown): boolean => role === 'Superadministrador';

export interface ServiceAbilities {
  view: boolean;
  /** Crear órdenes y cotizaciones. */
  create: boolean;
  /** Guardar cambios de una orden (el Técnico, solo sus campos y por el servidor). */
  edit: boolean;
  /** Guarda por la Server Action del Técnico, no por saveService. */
  technicianSave: boolean;
  /** «Entregar y Cobrar». */
  charge: boolean;
  /** Cancelar una orden sin entregar (no mueve dinero). */
  cancel: boolean;
  /** Cancelar una orden entregada: contra-asiento de sus cobros y regreso del stock. */
  cancelDelivered: boolean;
  /** Borrar físicamente una cotización (las reglas solo dejan borrar al Superadministrador). */
  deleteQuote: boolean;
  /** Ver utilidad y márgenes. */
  viewProfits: boolean;
  /** Ver lo cobrado (dinero del día): solo el personal con finances:view; el Técnico no ve caja (QA c19A H21). */
  viewRevenue: boolean;
}

export function serviceAbilities(permissions: ReadonlySet<string>, role: unknown): ServiceAbilities {
  const has = (p: string) => isSuperAdminRole(role) || permissions.has(p);
  const staff = isStaffRole(role);
  const technician = isTechnicianRole(role);
  const edit = has('services:edit') && (staff || technician);
  return {
    view: has('services:view'),
    create: has('services:create') && staff,
    edit,
    technicianSave: edit && technician,
    charge: has('services:edit') && staff,
    cancel: has('services:edit') && staff,
    cancelDelivered: has('services:delete') && has('finances:delete_entries') && staff,
    deleteQuote: has('services:delete') && isSuperAdminRole(role),
    viewProfits: has('services:view_profits'),
    viewRevenue: has('finances:view') && staff,
  };
}

/** Lo que el Técnico puede cambiar de una orden (SRV-17, SRV-V02); lo demás lo descarta el servidor. */
export const TECHNICIAN_FIELDS = ['technicianId', 'subStatus', 'bodyworkStage', 'photoReports', 'safetyInspection', 'notes'] as const;
