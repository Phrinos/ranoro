// src/lib/constants/app.ts
// ── Application-wide constants ──

import type { AppRole } from '@/types';
import { ALL_PERMISSIONS } from '../permissions';
import { WORKSHOP_DEFAULTS, toTicketSettings, type TicketSettings } from '@/lib/workshop/config';

export const AUTH_USER_LOCALSTORAGE_KEY = 'authUser';

// =======================================
// ===     DEFAULT TICKET SETTINGS     ===
// =======================================
// Derivado de BUSINESS (src/lib/constants/business.ts); lo editable vive en workshopConfig/main.
export const defaultTicketSettings: TicketSettings = toTicketSettings(WORKSHOP_DEFAULTS);

// =======================================
// ===        DEFAULT APP ROLES        ===
// =======================================
export const placeholderAppRoles: AppRole[] = [
  {
    id: "superadmin_role",
    name: "Superadministrador",
    permissions: ALL_PERMISSIONS.map(p => p.id),
  },
  {
    id: "asesor_role",
    name: "Asesor",
    permissions: [
      'inventory:view',
      'services:view', 'services:create', 'services:edit',
      'pos:view_sales', 'pos:create_sale',
      'fleet:view', 'fleet:create', 'fleet:edit',
      'purchases:view',
    ],
  },
  {
    id: "tech_role",
    name: "Técnico",
    permissions: [
      'services:view', 'services:edit',
      'inventory:view',
    ],
  },
  {
    id: "recepcion_role",
    name: "Recepcionista",
    permissions: [
      'services:view', 'services:create',
      'pos:view_sales', 'pos:create_sale',
      'inventory:view',
      'fleet:view', 'fleet:create',
    ],
  },
  {
    id: "cajero_role",
    name: "Cajero",
    permissions: [
      'pos:view_sales', 'pos:create_sale',
      'inventory:view',
      'services:view',
    ],
  },
];

// =======================================
// ===     FALLBACK USER (dev only)    ===
// =======================================
import type { User } from '@/types';
export const defaultSuperAdmin: User = {
  id: "superadmin",
  name: "Super Admin",
  email: "admin@example.com",
  role: "Superadministrador",
  isArchived: false,
};
