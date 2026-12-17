// src/lib/public-service.ts
// Copia pública de una orden (`publicServices/{publicId}`): lo único que ve el cliente en /s/[id] sin iniciar sesión
// (Corte 12: PIVOT-17, SRV-15). Lista blanca: etapa, fecha compromiso, piezas, fotos, folio, lo que el cliente firma y,
// desde el Corte 21, el tipo de cita y el anticipo recibido (no los pagos).
// Nunca su teléfono, pagos, notas internas, datos del taller (`workshopInfo`) ni nada que no esté aquí.
// Pura (sin Firebase): la usan saveService en el cliente, las acciones del portal y el guardado del Técnico en el
// servidor, y scripts/limpiar-copias-publicas.ts con Node (por eso las extensiones .ts explícitas).
import { serviceLineOf } from './bodywork.ts';
import { isDayKey, parseAnyDate } from './date-mx.ts';
import { emulatorSettings } from './emulators.ts';
import { firebaseConfig } from './firebase.config.ts';
import type { WorkshopConfig } from './workshop/config';

type AnyRecord = Record<string, unknown>;

/** Campos que se copian de la orden. */
export const PUBLIC_ORDER_FIELDS = [
  'folio',
  'serviceLine',
  'status',
  'subStatus',
  'bodyworkStage',
  'promisedDeliveryDate',
  'promisedBusinessDays',
  'promiseStartedAt',
  'customerName',
  'serviceAdvisorName',
  'serviceAdvisorSignatureDataUrl',
  'vehicleIdentifier',
  'serviceDate',
  'receptionDateTime',
  'deliveryDateTime',
  'appointmentDateTime',
  'appointmentStatus',
  'appointmentKind',
  'serviceItems',
  'totalCost',
  'depositAmount',
  'depositPaidAt',
  'depositOutcome',
  'recommendations',
  'vehicleConditions',
  'customerItems',
  'fuelLevel',
  'photoReports',
  'customerSignatureReception',
  'customerSignatureDelivery',
] as const;

/** Solo en órdenes de mecánica (D13): kilometraje, próximo servicio y revisión de seguridad. */
export const PUBLIC_MECHANICAL_FIELDS = ['mileage', 'nextServiceInfo', 'safetyInspection'] as const;

/**
 * Del propio documento. Los campos del CFDI ya no van a la copia (BILL-05): el enlace de verificación del SAT lleva los
 * RFC y el monto, y la copia es de lectura pública. Los que quedaron de antes se borran como cualquier campo sobrante.
 */
export const PUBLIC_SYSTEM_FIELDS = ['serviceId', 'isPublic', 'createdAt', 'updatedAt'] as const;

const ALLOWED: ReadonlySet<string> = new Set<string>([...PUBLIC_ORDER_FIELDS, ...PUBLIC_MECHANICAL_FIELDS, ...PUBLIC_SYSTEM_FIELDS]);

/** Las firmas del cliente: si la orden no las trae, nunca se borran de la copia (pueden ser la única que quedó). */
export const PUBLIC_SIGNATURE_FIELDS = ['customerSignatureReception', 'customerSignatureDelivery'] as const;

const PHOTO_CATEGORIES: ReadonlySet<string> = new Set(['reception', 'service', 'before', 'after']);
const SAFETY_STATUSES: ReadonlySet<string> = new Set(['ok', 'atencion', 'inmediata', 'na']);
const DATE_FIELDS: ReadonlySet<string> = new Set([
  'promiseStartedAt',
  'serviceDate',
  'receptionDateTime',
  'deliveryDateTime',
  'appointmentDateTime',
  'depositPaidAt',
]);

const isRecord = (v: unknown): v is AnyRecord => typeof v === 'object' && v !== null && !Array.isArray(v);

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

const finite = (v: unknown): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
};

const isoDate = (v: unknown): string | undefined => parseAnyDate(v)?.toISOString();

// Las fotos salen de PhotoUploader (getDownloadURL del Storage del proyecto). Una URL de otro dominio haría que el
// navegador del cliente le entregara su IP a ese dominio, así que solo pasan las del bucket del proyecto (el actual y
// el `appspot.com` de los archivos viejos) o, en modo emulador, las del emulador de Storage.
const STORAGE_URL_PREFIXES: readonly string[] = [
  ...[firebaseConfig.storageBucket, `${firebaseConfig.projectId}.appspot.com`].map(
    (bucket) => `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/`,
  ),
  ...(emulatorSettings
    ? [`http://${emulatorSettings.host}:${emulatorSettings.storagePort}/v0/b/${emulatorSettings.projectId}.appspot.com/o/`]
    : []),
];

/** URL de un archivo del Storage del proyecto; nunca otro dominio ni un data: URL de varios MB. */
export const projectStorageUrl = (v: unknown): string | undefined => {
  const s = text(v);
  if (!s) return undefined;
  let href: string;
  try {
    href = new URL(s).href;
  } catch {
    return undefined;
  }
  return STORAGE_URL_PREFIXES.some((prefix) => href.startsWith(prefix)) ? href : undefined;
};

const photoUrl = projectStorageUrl;

const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
const RAW_BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
/** Cabeceras de PNG y JPEG en base64: una firma vieja sin prefijo se reconoce por su contenido, no por su forma. */
const RAW_IMAGE_TYPES = [
  { magic: 'iVBORw0KGgo', mime: 'image/png' },
  { magic: '/9j/', mime: 'image/jpeg' },
] as const;

/**
 * Firma: data URL de imagen (como la guarda el portal), base64 sin prefijo (firmas viejas: PNG o JPEG, como las
 * muestra `normalizeDataUrl`) o un archivo del Storage del proyecto.
 */
const signature = (v: unknown): string | undefined => {
  const s = text(v);
  if (!s) return undefined;
  if (DATA_URL_RE.test(s)) return s;
  const raw = RAW_IMAGE_TYPES.find((type) => s.startsWith(type.magic));
  if (raw && RAW_BASE64_RE.test(s)) return `data:${raw.mime};base64,${s}`;
  return projectStorageUrl(s);
};

function compact(obj: AnyRecord): AnyRecord {
  const out: AnyRecord = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (isRecord(v) && Object.keys(v).length === 0) continue;
    out[k] = v;
  }
  return out;
}

export interface PublicServiceItem {
  id?: string;
  name?: string;
  itemName?: string;
  sellingPrice?: number;
  panel?: string;
  treatment?: string;
  listPrice?: number;
  promoApplied?: boolean;
}

function publicItems(raw: unknown): PublicServiceItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): PublicServiceItem[] => {
    if (!isRecord(item)) return [];
    const out = compact({
      id: text(item.id),
      name: text(item.name),
      itemName: text(item.itemName),
      sellingPrice: finite(item.sellingPrice) ?? finite(item.price),
      panel: text(item.panel),
      treatment: text(item.treatment),
      listPrice: finite(item.listPrice),
      promoApplied: item.promoApplied === true ? true : undefined,
    }) as PublicServiceItem;
    return Object.keys(out).length > 0 ? [out] : [];
  });
}

export interface PublicPhotoReport {
  id?: string;
  title?: string;
  description?: string;
  category?: string;
  panel?: string;
  itemId?: string;
  photos: string[];
}

function publicPhotoReports(raw: unknown): PublicPhotoReport[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((report): PublicPhotoReport[] => {
    if (!isRecord(report)) return [];
    const category = text(report.category);
    if (category && !PHOTO_CATEGORIES.has(category)) return [];
    const photos = Array.isArray(report.photos) ? report.photos.map(photoUrl).filter((p): p is string => !!p) : [];
    if (photos.length === 0) return [];
    return [compact({
      id: text(report.id),
      title: text(report.title),
      description: text(report.description),
      category,
      panel: text(report.panel),
      itemId: text(report.itemId),
      photos,
    }) as unknown as PublicPhotoReport];
  });
}

export interface PublicNextServiceInfo {
  date?: string;
  mileage?: number;
}

function publicNextService(raw: unknown): PublicNextServiceInfo | undefined {
  if (!isRecord(raw)) return undefined;
  const out = compact({ date: isoDate(raw.date), mileage: finite(raw.mileage) });
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface PublicSafetyPoint {
  status?: string;
  notes?: string;
  photos?: string[];
}

export type PublicSafetyInspection = Record<string, PublicSafetyPoint | string>;

function publicSafety(raw: unknown): PublicSafetyInspection | undefined {
  if (!isRecord(raw)) return undefined;
  const out: AnyRecord = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'inspectionNotes') {
      const notes = text(value);
      if (notes) out[key] = notes;
    } else if (key === 'technicianSignature') {
      const sig = signature(value);
      if (sig) out[key] = sig;
    } else if (isRecord(value)) {
      const status = text(value.status);
      const point = compact({
        status: status && SAFETY_STATUSES.has(status) ? status : undefined,
        notes: text(value.notes),
        photos: Array.isArray(value.photos) ? value.photos.map(photoUrl).filter((p): p is string => !!p) : undefined,
      });
      if (Object.keys(point).length > 0) out[key] = point;
    }
  }
  return Object.keys(out).length > 0 ? (out as PublicSafetyInspection) : undefined;
}

function publicField(field: string, value: unknown): unknown {
  if (DATE_FIELDS.has(field)) return isoDate(value);
  switch (field) {
    case 'promisedDeliveryDate':
      return isDayKey(value) ? value : undefined;
    case 'promisedBusinessDays':
    case 'totalCost':
    case 'depositAmount':
    case 'mileage':
      return finite(value);
    case 'appointmentKind':
      return value === 'valuation' || value === 'intake' ? value : undefined;
    case 'depositOutcome':
      return value === 'refunded' || value === 'retained' ? value : undefined;
    case 'fuelLevel':
      return typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value);
    case 'serviceItems':
      return publicItems(value);
    case 'photoReports':
      return publicPhotoReports(value);
    case 'customerSignatureReception':
    case 'customerSignatureDelivery':
    case 'serviceAdvisorSignatureDataUrl':
      return signature(value);
    case 'nextServiceInfo':
      return publicNextService(value);
    case 'safetyInspection':
      return publicSafety(value);
    default:
      return text(value);
  }
}

/** H10: en una orden cancelada con anticipo, solo dice si el anticipo se devolvió o se retuvo (nunca fuera de Cancelado). */
function publicDepositOutcome(source: AnyRecord): 'refunded' | 'retained' | undefined {
  if (source.status !== 'Cancelado') return undefined;
  if (source.depositOutcome === 'refunded' || source.depositOutcome === 'retained') return source.depositOutcome;
  if (source.depositRefunded === true) return 'refunded';
  const retained = finite(source.retainedDeposit);
  if (retained !== undefined && retained > 0) return 'retained';
  return undefined;
}

function pickPublic(source: AnyRecord, fields: readonly string[]): AnyRecord {
  const out: AnyRecord = {};
  for (const field of fields) {
    out[field] = field === 'depositOutcome' ? publicDepositOutcome(source) : publicField(field, source[field]);
  }
  return compact(out);
}

const fieldsFor = (record: AnyRecord): readonly string[] =>
  serviceLineOf(record) === 'mechanical' ? [...PUBLIC_ORDER_FIELDS, ...PUBLIC_MECHANICAL_FIELDS] : PUBLIC_ORDER_FIELDS;

/**
 * Lo que se escribe en la copia pública a partir de la orden completa (documento + cambios). Sin null ni vacíos: se
 * escribe con merge y un campo ausente no borra lo que la copia ya tenía (p. ej. una firma que dejó el portal).
 * `serviceId` es el id de la orden; `isPublic`, `updatedAt` y `createdAt` los pone quien escribe, con su SDK.
 */
export function toPublicServiceData(order: AnyRecord & { id?: unknown }): AnyRecord {
  return compact({ serviceId: text(order.id), ...pickPublic(order, fieldsFor(order)) });
}

/**
 * Campos de una copia que ya no van y se borran al reescribirla: los que no están en la lista blanca (teléfono, pagos,
 * `workshopInfo`, la cotización original…) y, en una orden de carrocería, los de mecánica.
 */
export function stalePublicFields(existing: AnyRecord | null | undefined, order: AnyRecord): string[] {
  if (!existing) return [];
  const mechanical = serviceLineOf(order) === 'mechanical';
  return Object.keys(existing).filter(
    (key) => !ALLOWED.has(key) || (!mechanical && (PUBLIC_MECHANICAL_FIELDS as readonly string[]).includes(key)),
  );
}

export interface PublicServiceView {
  id: string;
  serviceId?: string;
  folio?: string;
  serviceLine?: string;
  status?: string;
  subStatus?: string;
  bodyworkStage?: string;
  promisedDeliveryDate?: string;
  promisedBusinessDays?: number;
  promiseStartedAt?: string;
  customerName?: string;
  serviceAdvisorName?: string;
  serviceAdvisorSignatureDataUrl?: string;
  vehicleIdentifier?: string;
  serviceDate?: string;
  receptionDateTime?: string;
  deliveryDateTime?: string;
  appointmentDateTime?: string;
  appointmentStatus?: string;
  appointmentKind?: 'valuation' | 'intake';
  serviceItems?: PublicServiceItem[];
  totalCost?: number;
  /** D30: anticipo recibido (IVA incluido); el saldo al entregar es el total menos este. */
  depositAmount?: number;
  depositPaidAt?: string;
  /** H10: solo en órdenes canceladas con anticipo: si se devolvió o quedó retenido por D31. */
  depositOutcome?: 'refunded' | 'retained';
  recommendations?: string;
  vehicleConditions?: string;
  customerItems?: string;
  fuelLevel?: string;
  photoReports?: PublicPhotoReport[];
  customerSignatureReception?: string;
  customerSignatureDelivery?: string;
  mileage?: number;
  nextServiceInfo?: PublicNextServiceInfo;
  safetyInspection?: PublicSafetyInspection;
}

/**
 * ¿El enlace `/s/{linkId}` es el vigente de la orden? Una orden con `publicId` solo se atiende por ese id: la copia vieja
 * guardada con el id de la orden no da acceso (ese id interno lo ve el personal y viajó en enlaces viejos). Las
 * órdenes viejas sin `publicId` siguen entrando por su propio id.
 */
export function isCurrentPublicLink(linkId: string, order: { publicId?: unknown } | null | undefined): boolean {
  if (!order) return false;
  const current = text(order.publicId);
  return !current || current === linkId;
}

/**
 * Lo que llega al navegador desde una copia pública (lectura en el servidor): la misma lista blanca, en JSON plano
 * (fechas ISO). Una copia vieja que aún traiga teléfono, pagos o datos del taller no los manda.
 */
const PROMISE_VIEW_FIELDS = ['promisedDeliveryDate', 'promisedBusinessDays', 'promiseStartedAt'] as const;

export function toPublicServiceView(id: string, raw: AnyRecord): PublicServiceView {
  const view = pickPublic(raw, fieldsFor(raw));
  // D8: la fecha compromiso cuenta desde el ingreso; una copia de antes del Corte 21 que la traiga antes no la muestra.
  if (raw.status !== 'En Taller' && raw.status !== 'Entregado') {
    for (const field of PROMISE_VIEW_FIELDS) delete view[field];
  }
  return { ...view, id, ...(text(raw.serviceId) ? { serviceId: text(raw.serviceId) } : {}) } as PublicServiceView;
}

/** Lo del taller que pinta la hoja del portal (y lo único que viaja al navegador): sin correo ni formato del ticket. */
export const PUBLIC_WORKSHOP_FIELDS = [
  'name',
  'logoUrl',
  'phone',
  'whatsapp',
  'addressLine1',
  'addressLine2',
  'cityState',
  'googleMapsUrl',
  'facebookUrl',
  'instagramUrl',
  'footerLine1',
  'footerLine2',
  'features',
  'closedDates',
] as const satisfies ReadonlyArray<keyof WorkshopConfig>;

export type PublicWorkshop = Pick<WorkshopConfig, (typeof PUBLIC_WORKSHOP_FIELDS)[number]>;

export function toPublicWorkshop(config: WorkshopConfig): PublicWorkshop {
  return Object.fromEntries(PUBLIC_WORKSHOP_FIELDS.map((field) => [field, config[field]])) as PublicWorkshop;
}
