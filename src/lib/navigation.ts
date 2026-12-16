// src/lib/navigation.ts
// Catálogo del menú de la app (Corte 13): secciones, permisos, flags, el ítem activo y la página de inicio de cada
// usuario. Sin React ni íconos (los pone el menú por id), para probarlo en Node. Los permisos son de interfaz: un ítem
// se ve si el usuario tiene alguno de los suyos; la página destino vuelve a gatear con RequirePermission.
import { isStaffRole } from '@/lib/service-permissions';

export type NavItemId =
  | 'tablero'
  | 'ordenes'
  | 'cotizaciones'
  | 'historial'
  | 'solicitudes'
  | 'agenda'
  | 'vehiculos'
  | 'precios'
  | 'punto-de-venta'
  | 'ventas'
  | 'credito'
  | 'inventario'
  | 'compras'
  | 'proveedores'
  | 'caja'
  | 'facturacion'
  | 'personal'
  | 'usuarios'
  | 'opciones';

export interface NavFlags {
  mecanica: boolean;
  facturacion: boolean;
}

export interface NavItem {
  id: NavItemId;
  label: string;
  /** Ruta con `?tab=` opcional. */
  href: string;
  /** Basta con tener uno. */
  permissions: readonly string[];
  /** Solo el staff (Superadministrador y Asesor): el Técnico tiene el permiso pero las reglas no le dejan leer el contenido. */
  staffOnly?: boolean;
  /** Ítem hijo: se pinta sangrado bajo su padre. */
  parent?: NavItemId;
  /** También queda activo en las subrutas (`/servicios/RNR-…`, `/vehiculos/abc`). */
  prefix?: boolean;
  /** Solo aparece con el flag encendido (D13: lo mecánico se apaga, no se borra). */
  requiresFlag?: keyof NavFlags;
  /** Con el flag apagado se ve con la nota «en pausa» (D16). */
  pausedWithoutFlag?: keyof NavFlags;
}

export interface NavSection {
  id: 'taller' | 'ventas' | 'equipo';
  /** Encabezado de la sección; el primer grupo no lleva. */
  label: string | null;
  items: readonly NavItem[];
}

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    id: 'taller',
    label: null,
    items: [
      { id: 'tablero', label: 'Tablero', href: '/dashboard', permissions: ['finances:view'] },
      { id: 'ordenes', label: 'Órdenes', href: '/servicios?tab=activos', permissions: ['services:view'], prefix: true },
      { id: 'cotizaciones', label: 'Cotizaciones', href: '/servicios?tab=cotizaciones', permissions: ['services:view'], parent: 'ordenes' },
      { id: 'historial', label: 'Historial', href: '/servicios?tab=historial', permissions: ['services:view'], parent: 'ordenes' },
      { id: 'solicitudes', label: 'Solicitudes', href: '/solicitudes', permissions: ['services:view'], prefix: true, staffOnly: true },
      { id: 'agenda', label: 'Agenda', href: '/agenda', permissions: ['services:view', 'services:create', 'agenda:view'] },
      { id: 'vehiculos', label: 'Vehículos', href: '/vehiculos', permissions: ['vehicles:view', 'vehicles:manage'], prefix: true },
      { id: 'precios', label: 'Lista de precios', href: '/listadeprecios', permissions: ['inventory:view', 'inventory:create', 'inventory:edit'], requiresFlag: 'mecanica' },
    ],
  },
  {
    id: 'ventas',
    label: 'Ventas y dinero',
    items: [
      { id: 'punto-de-venta', label: 'Punto de venta', href: '/punto-de-venta/nueva-venta', permissions: ['pos:create_sale'] },
      { id: 'ventas', label: 'Ventas', href: '/punto-de-venta?tab=ventas', permissions: ['pos:view_sales'] },
      { id: 'credito', label: 'Crédito de clientes', href: '/punto-de-venta?tab=credito', permissions: ['pos:view_sales'] },
      { id: 'inventario', label: 'Inventario', href: '/punto-de-venta?tab=inventario', permissions: ['inventory:view'] },
      { id: 'compras', label: 'Compras', href: '/punto-de-venta?tab=compras', permissions: ['purchases:view'] },
      { id: 'proveedores', label: 'Proveedores', href: '/punto-de-venta?tab=proveedores', permissions: ['suppliers:view', 'purchases:view'] },
      { id: 'caja', label: 'Caja', href: '/administracion', permissions: ['finances:view'], prefix: true },
      { id: 'facturacion', label: 'Facturación', href: '/facturacion', permissions: ['billing:manage'], prefix: true, pausedWithoutFlag: 'facturacion' },
    ],
  },
  {
    id: 'equipo',
    label: 'Equipo',
    items: [
      { id: 'personal', label: 'Personal', href: '/personal', permissions: ['admin:manage_users_roles', 'finances:view'], prefix: true },
      { id: 'usuarios', label: 'Usuarios', href: '/usuarios', permissions: ['admin:manage_users_roles'], prefix: true },
      { id: 'opciones', label: 'Opciones', href: '/opciones', permissions: ['admin:settings'], prefix: true },
    ],
  },
];

/** Acción principal del menú (botón grafito), fuera de las secciones. */
export const NEW_ORDER_ACTION = { label: 'Nueva orden', href: '/servicios/nuevo', permissions: ['services:create'] } as const;

/** Pestaña que pinta cada página cuando la URL no trae `?tab=` (la primera de su lista). */
const DEFAULT_TAB: Readonly<Record<string, string>> = {
  '/servicios': 'activos',
  '/punto-de-venta': 'inventario',
};

/** Orden en que se elige la página de inicio: la primera visible para el usuario. */
const HOME_PRIORITY: readonly NavItemId[] = ['tablero', 'ordenes', 'agenda', 'punto-de-venta', 'vehiculos'];

export function splitHref(href: string): { path: string; tab: string | null } {
  const [path, query = ''] = href.split('?');
  return { path, tab: new URLSearchParams(query).get('tab') };
}

/** `role` es el `users.role` del usuario: los ítems `staffOnly` no salen sin un rol de staff. */
export function canSeeNavItem(item: NavItem, permissions: ReadonlySet<string>, flags: NavFlags, role: unknown): boolean {
  if (item.requiresFlag && !flags[item.requiresFlag]) return false;
  if (item.staffOnly && !isStaffRole(role)) return false;
  return item.permissions.some((p) => permissions.has(p));
}

/** Secciones con solo los ítems que el usuario puede ver; las vacías no salen. */
export function visibleNavSections(permissions: ReadonlySet<string>, flags: NavFlags, role: unknown): NavSection[] {
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => canSeeNavItem(item, permissions, flags, role)),
  })).filter((section) => section.items.length > 0);
}

export function isNavItemPaused(item: NavItem, flags: NavFlags): boolean {
  return Boolean(item.pausedWithoutFlag && !flags[item.pausedWithoutFlag]);
}

/**
 * El ítem activo para la URL actual, uno solo. Gana la ruta exacta con su pestaña (sin `?tab=` cuenta la pestaña que
 * la página pinta por defecto); luego la ruta exacta de un ítem sin pestaña; al final una subruta de un ítem `prefix`.
 * Así `/servicios?tab=historial` marca Historial (no Órdenes) y `/punto-de-venta?tab=ventas` marca Ventas.
 */
export function activeNavItemId(
  items: readonly NavItem[],
  pathname: string,
  search: { get(name: string): string | null } | null,
): NavItemId | null {
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  let best: { id: NavItemId; score: number } | null = null;
  for (const item of items) {
    const { path, tab } = splitHref(item.href);
    let score = 0;
    if (cleanPath === path) {
      if (tab) {
        const current = search?.get('tab') || DEFAULT_TAB[path] || null;
        score = current === tab ? 3 : item.prefix ? 1 : 0;
      } else {
        score = 2;
      }
    } else if (item.prefix && cleanPath.startsWith(`${path}/`)) {
      score = 1;
    }
    if (score > 0 && (!best || score > best.score)) best = { id: item.id, score };
  }
  return best?.id ?? null;
}

/** La página de inicio del usuario: el tablero si lo ve, si no la primera de su menú (el Técnico cae en Órdenes). */
export function homeHref(permissions: ReadonlySet<string>, flags: NavFlags, role: unknown): string | null {
  const visible = NAV_SECTIONS.flatMap((s) => s.items).filter((item) => canSeeNavItem(item, permissions, flags, role));
  for (const id of HOME_PRIORITY) {
    const item = visible.find((i) => i.id === id);
    if (item) return item.href;
  }
  return visible[0]?.href ?? null;
}
