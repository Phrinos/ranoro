// «Cotiza con fotos» (D18, Corte 11): lo que comparten el formulario del sitio, la Server Action y el buzón. Sin
// dependencias pesadas (ni zod ni Firebase): lo importa la isla del sitio y cada KB cuenta.
import { BODY_PANELS, type BodyPanelId } from '@/lib/bodywork';

export const QUOTE_REQUESTS_COLLECTION = 'quoteRequests';
/** Fotos originales de cada solicitud: `quote-requests/{id}/{n}.webp`. Solo el staff las lee (storage.rules). */
export const QUOTE_PHOTOS_PREFIX = 'quote-requests';

export const QUOTE_REQUEST_STATUSES = ['nueva', 'contactada', 'convertida', 'descartada'] as const;
export type QuoteRequestStatus = (typeof QUOTE_REQUEST_STATUSES)[number];

export const QUOTE_STATUS_LABELS: Record<QuoteRequestStatus, string> = {
  nueva: 'Nueva',
  contactada: 'Contactada',
  convertida: 'Convertida',
  descartada: 'Descartada',
};

/** Lo que el staff cambia a mano desde el buzón; «convertida» solo la pone la conversión en el servidor. */
export const MANUAL_QUOTE_STATUSES = ['nueva', 'contactada', 'descartada'] as const satisfies readonly QuoteRequestStatus[];
export type ManualQuoteStatus = (typeof MANUAL_QUOTE_STATUSES)[number];

export const isQuoteRequestStatus = (v: unknown): v is QuoteRequestStatus =>
  typeof v === 'string' && (QUOTE_REQUEST_STATUSES as readonly string[]).includes(v);

export const isManualQuoteStatus = (v: unknown): v is ManualQuoteStatus =>
  typeof v === 'string' && (MANUAL_QUOTE_STATUSES as readonly string[]).includes(v);

/** Una solicitud convertida ya es una orden: no regresa a otro estado. */
export function canChangeQuoteStatus(from: unknown, to: unknown): boolean {
  return isManualQuoteStatus(from) && isManualQuoteStatus(to) && from !== to;
}

export const QUOTE_LIMITS = {
  /** D18: hasta 6 fotos; al menos una, porque la cotización por pieza sale de ellas. */
  minPhotos: 1,
  maxPhotos: 6,
  /**
   * Lo que sube el formulario ya comprimido (WebP, o JPEG si el navegador no codifica WebP). Seis fotos al tope
   * (5.1 MB) caben en `maxTotalBytes`: el total nunca rebasa el límite de cuerpo de las Server Actions.
   */
  maxPhotoBytes: 850_000,
  /** Tope de todo el envío (plan: 5 MB como máximo). */
  maxTotalBytes: 5 * 1024 * 1024,
  /** Lado mayor de la foto comprimida. */
  photoMaxSide: 1600,
  nameMax: 80,
  phoneMax: 20,
  emailMax: 120,
  vehicleFieldMax: 40,
  otherPanelMax: 60,
  descriptionMax: 600,
  /** Solicitudes aceptadas por IP en un día de CDMX (se guarda en el servidor, compartido entre instancias). */
  perIpPerDay: 3,
  /** Tope diario global: protege el Storage y el buzón de una avalancha. */
  globalPerDay: 50,
  /** Un humano no llena el formulario en menos de esto; un bot sí. */
  minFillMs: 2_500,
} as const;

/** Piezas que el cliente puede marcar: las del catálogo (D27); «Otra pieza» pide cuál. */
export const QUOTE_PANELS: ReadonlyArray<{ id: BodyPanelId; label: string }> = BODY_PANELS.map(({ id, label }) => ({ id, label }));
export const OTHER_PANEL_ID = 'other' satisfies BodyPanelId;

/** Nombres de los campos del formulario (FormData) que lee la Server Action. */
export const QUOTE_FORM_FIELDS = {
  name: 'name',
  phone: 'phone',
  email: 'email',
  make: 'make',
  model: 'model',
  year: 'year',
  color: 'color',
  panels: 'panels',
  otherPanel: 'otherPanel',
  description: 'description',
  photos: 'photos',
  consent: 'consent',
  /** Trampa para bots: invisible para personas; si trae algo, se finge éxito y no se guarda nada. */
  // Nombre sin significado a propósito: con `website`, `url` o `company` el autocompletado del navegador o un gestor de
  // contraseñas lo llenaría y el cliente vería «enviado» sin que se guardara nada.
  honeypot: 'cq_x7',
  elapsedMs: 'elapsedMs',
  /** Llave idempotente del intento: un reintento tras corte de red devuelve ok sin duplicar solicitud ni cupo (C19-COTIZA-REQID). */
  requestId: 'requestId',
} as const;

export type QuoteFieldName = keyof typeof QUOTE_FORM_FIELDS;
export type QuoteFieldErrors = Partial<Record<QuoteFieldName, string>>;

export type SubmitQuoteResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: QuoteFieldErrors };

export interface QuotePhoto {
  /** Ruta en Storage (`quote-requests/{id}/{n}.webp`). */
  path: string;
  contentType: 'image/webp' | 'image/jpeg';
  size: number;
}

export interface QuoteStatusLogEntry {
  status: QuoteRequestStatus;
  at: string;
  byUid: string;
  byName: string;
  note?: string;
}

/** Documento `quoteRequests/{id}` (no va en src/types/index.ts: ese archivo es de los cortes 7, 9, 18 y 21). */
export interface QuoteRequest {
  id: string;
  status: QuoteRequestStatus;
  source: 'site';
  customerName: string;
  /** Normalizado con `normalizePhone` (52 + 10 dígitos en México); null si solo dejó correo. */
  customerPhone: string | null;
  customerEmail: string | null;
  vehicle: { make: string; model: string; year: number | null; color: string | null };
  panels: BodyPanelId[];
  /** Qué es «Otra pieza», si la marcó. */
  otherPanel: string | null;
  description: string | null;
  photos: QuotePhoto[];
  /** Aceptó el aviso de privacidad al enviar (ISO) y la ruta del aviso vigente. */
  privacyConsentAt: string;
  privacyNoticePath: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  statusLog?: QuoteStatusLogEntry[];
  /** Al convertir: la orden creada. */
  serviceId?: string;
  convertedAt?: string;
  convertedByUid?: string;
  convertedByName?: string;
  /**
   * Mientras el servidor convierte (evita dos órdenes por doble clic). Tras un intento fallido queda solo `serviceId`
   * (sin `claimedAt`): el reintento usa la misma orden.
   */
  conversion?: { serviceId: string; claimedAt?: string; byUid?: string } | null;
  [k: string]: unknown;
}

export const PRIVACY_NOTICE_PATH = '/legal/privacidad';

/** «Nissan Versa 2018 · gris». */
export function quoteVehicleLabel(vehicle: Partial<QuoteRequest['vehicle']> | null | undefined): string {
  if (!vehicle) return '';
  const base = [vehicle.make, vehicle.model, vehicle.year ?? undefined].filter((v) => v !== undefined && v !== null && String(v).trim() !== '').join(' ');
  return vehicle.color ? `${base} · ${vehicle.color}` : base;
}

/** Etiqueta de cada pieza marcada; «Otra pieza» con lo que escribió el cliente. */
export function quotePanelLabels(request: Pick<QuoteRequest, 'panels' | 'otherPanel'>): string[] {
  return (request.panels ?? []).map((id) => {
    if (id === OTHER_PANEL_ID && request.otherPanel) return `Otra pieza: ${request.otherPanel}`;
    return QUOTE_PANELS.find((p) => p.id === id)?.label ?? id;
  });
}

/** Tipo real de la imagen por sus primeros bytes: WebP (RIFF…WEBP) o JPEG (FF D8 FF). Nunca se confía en el nombre. */
export function sniffImageType(bytes: Uint8Array): QuotePhoto['contentType'] | null {
  if (bytes.length >= 12) {
    const riff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
    const webp = bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    if (riff && webp) return 'image/webp';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}

export const photoExtension = (contentType: QuotePhoto['contentType']): string => (contentType === 'image/webp' ? 'webp' : 'jpg');

const QUOTE_REQUEST_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** Llave de idempotencia del formulario /cotiza: exige entropía mínima (16–64 chars URL-safe) para evitar colisiones. */
export function normalizeQuoteRequestId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return QUOTE_REQUEST_ID_RE.test(trimmed) ? trimmed : null;
}

/** La IP del cliente sale de una sola fuente para todo el sitio (Corte 14): src/lib/client-ip.ts. */
export { clientIpFromForwardedFor } from '@/lib/client-ip';

export interface QuoteQuotaState {
  dayKey: string;
  total: number;
  perIp: Record<string, number>;
}

export type QuotaDecision =
  | { ok: true; next: QuoteQuotaState }
  | { ok: false; reason: 'ip' | 'global' };

/**
 * Cuenta una solicitud aceptada contra el tope por IP y el global del día (CDMX). Un día nuevo arranca en cero. Solo se
 * cuentan las aceptadas: un rechazo no escribe nada.
 */
export function applyQuoteQuota(
  current: QuoteQuotaState | null | undefined,
  dayKey: string,
  ipKey: string,
  limits: { perIpPerDay: number; globalPerDay: number } = QUOTE_LIMITS,
): QuotaDecision {
  const state: QuoteQuotaState = current && current.dayKey === dayKey ? current : { dayKey, total: 0, perIp: {} };
  if (state.total >= limits.globalPerDay) return { ok: false, reason: 'global' };
  const used = state.perIp[ipKey] ?? 0;
  if (used >= limits.perIpPerDay) return { ok: false, reason: 'ip' };
  return { ok: true, next: { dayKey, total: state.total + 1, perIp: { ...state.perIp, [ipKey]: used + 1 } } };
}

/** Devuelve el cupo de un envío que se contó pero no se pudo guardar. `null` si no hay nada que devolver (otro día). */
export function refundQuoteQuota(current: QuoteQuotaState | null | undefined, dayKey: string, ipKey: string): QuoteQuotaState | null {
  if (!current || current.dayKey !== dayKey) return null;
  const used = current.perIp[ipKey] ?? 0;
  if (used <= 0 || current.total <= 0) return null;
  const perIp = { ...current.perIp };
  if (used === 1) delete perIp[ipKey];
  else perIp[ipKey] = used - 1;
  return { dayKey, total: current.total - 1, perIp };
}
