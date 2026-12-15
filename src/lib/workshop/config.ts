// src/lib/workshop/config.ts
// Modelo de workshopConfig/main: perfil público del taller, formato del ticket y flags. Puro (sin Firebase): lo usan
// el cliente, el servidor y scripts/seed-workshop-config.ts.

// Extensión .ts explícita: scripts/seed-workshop-config.ts carga este archivo con Node (type stripping), que exige
// rutas completas en los imports de valores.
import { BUSINESS, businessAddressLines, formatBusinessAddress, mapsSearchUrl } from '../constants/business.ts';
import type { ServiceLine } from '../bodywork';

export const WORKSHOP_CONFIG_COLLECTION = 'workshopConfig';
export const WORKSHOP_CONFIG_DOC_ID = 'main';
// El contacto interno (datos personales) no va en workshopConfig, que es de lectura pública.
export const WORKSHOP_CONTACT_COLLECTION = 'settings';
export const WORKSHOP_CONTACT_DOC_ID = 'workshopContact';
export const CONTACT_FIELDS = ['contactPersonName', 'contactPersonPhone', 'contactPersonRole'] as const;

export interface WorkshopFeatures {
  /** D13: la mecánica se apaga, no se borra. */
  mecanica: boolean;
  /** D16: la facturación queda en pausa hasta actualizar el domicilio fiscal. */
  facturacion: boolean;
}

export interface WorkshopProfile {
  name: string;
  logoUrl: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  addressLine1: string;
  addressLine2: string | null;
  cityState: string | null;
  googleMapsUrl: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
}

export interface TicketLayout {
  logoWidth: number;
  headerFontSize: number;
  bodyFontSize: number;
  itemsFontSize: number;
  totalsFontSize: number;
  footerFontSize: number;
  blankLinesTop: number;
  blankLinesBottom: number;
  nameBold: boolean;
  phoneBold: boolean;
  addressLine1Bold: boolean;
  addressLine2Bold: boolean;
  cityStateBold: boolean;
  footerLine1: string | null;
  footerLine1Bold: boolean;
  footerLine2: string | null;
  footerLine2Bold: boolean;
  fixedFooterText: string | null;
  fixedFooterTextBold: boolean;
}

export interface WorkshopConfig extends WorkshopProfile, TicketLayout {
  features: WorkshopFeatures;
  /** Línea de las órdenes nuevas. */
  serviceLine: ServiceLine;
  /** Días en que el taller cierra además de domingos y festivos de ley ('yyyy-MM-dd'); los descuenta la fecha compromiso. */
  closedDates: string[];
}

/** Lo que lee el ticket de 80 mm: identidad del perfil más su formato. */
export type TicketSettings = Pick<WorkshopProfile, 'name' | 'logoUrl' | 'phone' | 'addressLine1' | 'addressLine2' | 'cityState'> &
  TicketLayout;

export interface WorkshopContact {
  contactPersonName: string | null;
  contactPersonPhone: string | null;
  contactPersonRole: string | null;
}

export const PROFILE_FIELDS = [
  'name', 'logoUrl', 'phone', 'whatsapp', 'email', 'addressLine1', 'addressLine2', 'cityState',
  'googleMapsUrl', 'facebookUrl', 'instagramUrl',
] as const satisfies ReadonlyArray<keyof WorkshopProfile>;

const NUMBER_FIELDS = {
  logoWidth: [20, 300],
  headerFontSize: [8, 16],
  bodyFontSize: [8, 16],
  itemsFontSize: [8, 16],
  totalsFontSize: [8, 16],
  footerFontSize: [8, 16],
  blankLinesTop: [0, 10],
  blankLinesBottom: [0, 10],
} as const satisfies Partial<Record<keyof TicketLayout, readonly [number, number]>>;

const BOOLEAN_FIELDS = [
  'nameBold', 'phoneBold', 'addressLine1Bold', 'addressLine2Bold', 'cityStateBold',
  'footerLine1Bold', 'footerLine2Bold', 'fixedFooterTextBold',
] as const satisfies ReadonlyArray<keyof TicketLayout>;

const TICKET_TEXT_FIELDS = ['footerLine1', 'footerLine2', 'fixedFooterText'] as const satisfies ReadonlyArray<keyof TicketLayout>;

export const TICKET_FIELDS = [
  ...(Object.keys(NUMBER_FIELDS) as Array<keyof typeof NUMBER_FIELDS>),
  ...BOOLEAN_FIELDS,
  ...TICKET_TEXT_FIELDS,
] as const;

export const TICKET_LAYOUT_LIMITS = NUMBER_FIELDS;

const address = businessAddressLines();

export const WORKSHOP_DEFAULTS: WorkshopConfig = {
  name: BUSINESS.name.toUpperCase(),
  logoUrl: BUSINESS.logoUrl,
  phone: BUSINESS.phone,
  whatsapp: BUSINESS.whatsapp,
  email: BUSINESS.email,
  addressLine1: address.line1,
  addressLine2: address.line2,
  cityState: address.cityState,
  googleMapsUrl: null,
  facebookUrl: BUSINESS.social.facebook,
  instagramUrl: BUSINESS.social.instagram,
  logoWidth: 120,
  headerFontSize: 10,
  bodyFontSize: 10,
  itemsFontSize: 10,
  totalsFontSize: 10,
  footerFontSize: 10,
  blankLinesTop: 0,
  blankLinesBottom: 0,
  nameBold: false,
  phoneBold: false,
  addressLine1Bold: false,
  addressLine2Bold: false,
  cityStateBold: false,
  footerLine1: '¡Gracias por su preferencia!',
  footerLine1Bold: false,
  footerLine2: 'Para dudas o aclaraciones, no dude en contactarnos.',
  footerLine2Bold: false,
  // D28: el pie del desarrollador se conserva y es editable.
  fixedFooterText: '© 2026 Ranoro® Sistema de Administracion de Talleres. Todos los derechos reservados.',
  fixedFooterTextBold: false,
  features: { mecanica: false, facturacion: false },
  serviceLine: 'bodywork',
  closedDates: [],
};

export const WORKSHOP_CONTACT_DEFAULTS: WorkshopContact = {
  contactPersonName: null,
  contactPersonPhone: null,
  contactPersonRole: null,
};

function pick<T, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, source[key]])) as Pick<T, K>;
}

/** Si a TICKET_FIELDS le falta un campo de TicketLayout, esto deja de compilar. */
export function toTicketSettings(config: WorkshopConfig): TicketSettings {
  const { name, logoUrl, phone, addressLine1, addressLine2, cityState } = config;
  return { name, logoUrl, phone, addressLine1, addressLine2, cityState, ...pick(config, TICKET_FIELDS) };
}

/** Texto opcional: '' y espacios cuentan como vacío (null); undefined o un tipo ajeno, como ausente. */
export function readOptionalText(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export const MAX_CLOSED_DATES = 120;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Cierres válidos ('yyyy-MM-dd'), sin repetir y en orden; lo demás se descarta. */
export function normalizeClosedDates(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const days = raw.filter((d): d is string => typeof d === 'string' && DAY_KEY.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)));
  return [...new Set(days)].sort().slice(-MAX_CLOSED_DATES);
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/**
 * Combina el documento guardado con los valores por defecto. Un campo ausente o de tipo inválido toma el defecto;
 * un texto opcional en null (o vacío) se respeta como «sin dato» y la UI lo omite. Los obligatorios nunca quedan vacíos.
 */
export function mergeWorkshopConfig(raw: unknown): WorkshopConfig {
  const data = asRecord(raw);
  const config: WorkshopConfig = { ...WORKSHOP_DEFAULTS, features: { ...WORKSHOP_DEFAULTS.features }, closedDates: [] };

  for (const key of ['name', 'logoUrl', 'addressLine1'] as const) {
    const value = readOptionalText(data[key]);
    if (value) config[key] = value;
  }
  for (const key of ['phone', 'whatsapp', 'email', 'addressLine2', 'cityState', 'googleMapsUrl', 'facebookUrl', 'instagramUrl'] as const) {
    const value = readOptionalText(data[key]);
    if (value !== undefined) config[key] = value;
  }
  for (const key of TICKET_TEXT_FIELDS) {
    const value = readOptionalText(data[key]);
    if (value !== undefined) config[key] = value;
  }
  for (const [key, [min, max]] of Object.entries(NUMBER_FIELDS) as Array<[keyof typeof NUMBER_FIELDS, readonly [number, number]]>) {
    const value = data[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) config[key] = value;
  }
  for (const key of BOOLEAN_FIELDS) {
    const value = data[key];
    if (typeof value === 'boolean') config[key] = value;
  }

  const features = asRecord(data.features);
  if (typeof features.mecanica === 'boolean') config.features.mecanica = features.mecanica;
  if (typeof features.facturacion === 'boolean') config.features.facturacion = features.facturacion;
  if (data.serviceLine === 'bodywork' || data.serviceLine === 'mechanical') config.serviceLine = data.serviceLine;
  config.closedDates = normalizeClosedDates(data.closedDates);

  return config;
}

export function mergeWorkshopContact(raw: unknown): WorkshopContact {
  const data = asRecord(raw);
  const contact: WorkshopContact = { ...WORKSHOP_CONTACT_DEFAULTS };
  for (const key of CONTACT_FIELDS) {
    const value = readOptionalText(data[key]);
    if (value !== undefined) contact[key] = value;
  }
  return contact;
}

/** Enlace de ubicación: el capturado en Opciones o, si no hay, una búsqueda por el domicilio mostrado. */
export function workshopMapsUrl(config: Pick<WorkshopConfig, 'googleMapsUrl' | 'addressLine1' | 'addressLine2' | 'cityState'>): string {
  if (config.googleMapsUrl) return config.googleMapsUrl;
  const shown = [config.addressLine1, config.addressLine2, config.cityState].filter(Boolean).join(', ');
  return mapsSearchUrl(shown || formatBusinessAddress());
}
