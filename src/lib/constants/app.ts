// src/lib/constants/app.ts
// ── Application-wide constants ──

import { WORKSHOP_DEFAULTS, toTicketSettings, type TicketSettings } from '@/lib/workshop/config';

export const AUTH_USER_LOCALSTORAGE_KEY = 'authUser';

// =======================================
// ===     DEFAULT TICKET SETTINGS     ===
// =======================================
// Derivado de BUSINESS (src/lib/constants/business.ts); lo editable vive en workshopConfig/main.
export const defaultTicketSettings: TicketSettings = toTicketSettings(WORKSHOP_DEFAULTS);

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
