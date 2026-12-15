// src/lib/roles.ts
// Los tres roles fijos del taller (D26). `firestore.rules`, `storage.rules` y `server-auth.ts` comparan el texto EXACTO
// de `users.role` contra estos nombres (más 'Tecnico' sin acento, que es como está en producción): un usuario con otro
// texto no lee ni escribe nada. El catálogo de `permissions.ts` solo afina la interfaz DENTRO de esos tres roles; la
// seguridad real la ponen las reglas y las Server Actions por rol. Este módulo no importa nada: lo usan la app, el
// servidor, las pruebas y los scripts de Node (por URL).

export const FIXED_ROLES = ['Superadministrador', 'Asesor', 'Técnico'] as const;
export type FixedRole = (typeof FIXED_ROLES)[number];

/** Textos exactos de `users.role` que aceptan las reglas, y el rol fijo que significa cada uno. */
export const RULES_ROLE_NAMES: Readonly<Record<string, FixedRole>> = {
  Superadministrador: 'Superadministrador',
  Asesor: 'Asesor',
  'Técnico': 'Técnico',
  Tecnico: 'Técnico',
};

/** Roles que las reglas tratan como staff (`isStaff()`): leen y escriben operación y finanzas. */
export const STAFF_ROLES: ReadonlySet<FixedRole> = new Set<FixedRole>(['Superadministrador', 'Asesor']);

/** Clave de comparación sin acentos, espacios de orilla ni mayúsculas; '' si no es texto. */
export function roleKey(name: unknown): string {
  return typeof name === 'string'
    ? name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
    : '';
}

/** El rol fijo de un `users.role` tal como lo leen las reglas: solo cuenta el texto exacto. */
export function ruleRoleOf(role: unknown): FixedRole | null {
  return typeof role === 'string' && Object.hasOwn(RULES_ROLE_NAMES, role) ? RULES_ROLE_NAMES[role] : null;
}

/** El rol fijo al que corresponde un nombre escrito de otra forma (mayúsculas, acentos): para leer `appRoles`. */
export function fixedRoleFromName(name: unknown): FixedRole | null {
  const key = roleKey(name);
  if (!key) return null;
  return FIXED_ROLES.find((r) => roleKey(r) === key) ?? null;
}

export function isSuperAdminRole(role: unknown): boolean {
  return ruleRoleOf(role) === 'Superadministrador';
}

/** El documento de `appRoles` de un rol fijo: el primero cuyo nombre coincide sin acentos ni mayúsculas. */
export function findRoleDoc<T extends { name?: unknown }>(roles: readonly (T | null | undefined)[], role: FixedRole): T | undefined {
  return roles.find((r): r is T => r != null && fixedRoleFromName(r.name) === role);
}

export const ROLE_DESCRIPTIONS: Readonly<Record<FixedRole, string>> = {
  Superadministrador: 'Acceso total al sistema. Sus permisos no se editan.',
  Asesor: 'Atiende clientes y opera el taller: órdenes, agenda, caja, punto de venta e inventario.',
  'Técnico': 'Avanza las órdenes del taller. No cobra ni ve dinero.',
};

/** Variante de `Badge` por rol; un rol que las reglas no reconocen se pinta como advertencia. */
export const ROLE_BADGE_VARIANT: Readonly<Record<FixedRole, 'black' | 'blue' | 'lightGray'>> = {
  Superadministrador: 'black',
  Asesor: 'blue',
  'Técnico': 'lightGray',
};
