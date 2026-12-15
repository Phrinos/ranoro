// src/lib/constants/app.ts
// ── Application-wide constants ──

import { WORKSHOP_DEFAULTS, toTicketSettings, type TicketSettings } from '@/lib/workshop/config';

// Clave vieja del perfil en localStorage (AUTH-16): ya no se escribe; useAuth la borra al arrancar y al salir.
export const AUTH_USER_LOCALSTORAGE_KEY = 'authUser';

// =======================================
// ===     DEFAULT TICKET SETTINGS     ===
// =======================================
// Derivado de BUSINESS (src/lib/constants/business.ts); lo editable vive en workshopConfig/main.
export const defaultTicketSettings: TicketSettings = toTicketSettings(WORKSHOP_DEFAULTS);
