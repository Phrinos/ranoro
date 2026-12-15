// src/lib/services/service-search.service.ts
// Listas de órdenes (activos e historial): rangos de consulta en días de CDMX (SRV-30) y búsqueda por folio o placa en
// toda la historia, no solo en el rango cargado (SRV-36). Solo consultas que cubren los índices de un campo o el
// compuesto `vehicleId ASC, serviceDate DESC` que ya existe: nada aquí debe pedir un índice nuevo.
import { collection, getDocs, limit, orderBy, query, where, type QuerySnapshot } from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { ServiceRecord } from '@/types';
import {
  dayKeyFromPickerDate,
  mxDayKey,
  mxDayKeysRange,
  mxDayRange,
  mxMonthKey,
  parseAnyDate,
  pickerDateFromDayKey,
  shiftDayKey,
  shiftMonthKey,
  type DateRange,
} from '../date-mx';
import { formatServiceFolio } from '../service-folio';
import { normalizePlate } from '../vehicles/plate';
import { plateLookupCandidates } from '../vehicles/plate-lookup';

export interface IsoBounds {
  startIso: string;
  endIso: string;
}

export interface PickerRange {
  from?: Date;
  to?: Date;
}

export type HistoryPreset = 'today' | 'week' | 'month' | 'lastMonth';

/**
 * Los listeners comparan strings ISO con `>=` y `<=`: el final exclusivo del rango menos 1 ms deja fuera la medianoche
 * del día siguiente, que si no contaría en dos días.
 */
export function isoBounds(range: DateRange): IsoBounds {
  return { startIso: range.start.toISOString(), endIso: new Date(range.end.getTime() - 1).toISOString() };
}

export function dayQueryBounds(dayKey: string): IsoBounds {
  return isoBounds(mxDayRange(dayKey));
}

/** El selector entrega fechas locales: su día de calendario se toma como día de CDMX. */
export function historyQueryBounds(range: PickerRange | undefined): IsoBounds | null {
  if (!range?.from) return null;
  const fromKey = dayKeyFromPickerDate(range.from);
  const toKey = dayKeyFromPickerDate(range.to ?? range.from);
  return isoBounds(mxDayKeysRange(fromKey, toKey));
}

function mondayOf(dayKey: string): string {
  const weekday = new Date(`${dayKey}T00:00:00Z`).getUTCDay();
  return shiftDayKey(dayKey, -((weekday + 6) % 7));
}

function monthDayKeys(monthKey: string): [string, string] {
  return [`${monthKey}-01`, shiftDayKey(`${shiftMonthKey(monthKey, 1)}-01`, -1)];
}

/** Atajos del historial en días de CDMX; la semana del taller va de lunes a sábado. */
export function historyPresetRange(preset: HistoryPreset, now: Date = new Date()): { from: Date; to: Date } {
  const today = mxDayKey(now);
  let keys: [string, string];
  switch (preset) {
    case 'today':
      keys = [today, today];
      break;
    case 'week': {
      const monday = mondayOf(today);
      keys = [monday, shiftDayKey(monday, 5)];
      break;
    }
    case 'month':
      keys = monthDayKeys(mxMonthKey(now));
      break;
    case 'lastMonth':
      keys = monthDayKeys(shiftMonthKey(mxMonthKey(now), -1));
      break;
  }
  return { from: pickerDateFromDayKey(keys[0]), to: pickerDateFromDayKey(keys[1]) };
}

export function isOnMxDay(value: unknown, dayKey: string): boolean {
  const date = parseAnyDate(value);
  return date !== null && mxDayKey(date) === dayKey;
}

/**
 * Lista del día: en taller y autorizadas (anticipo pagado, esperando pintura y piezas; sin fecha) siempre; agendadas
 * para ese día y entregadas ese día, en días de CDMX.
 */
export function isActiveOnDay(service: ServiceRecord, dayKey: string): boolean {
  switch (service.status) {
    case 'En Taller':
    case 'Autorizado':
      return true;
    case 'Agendado':
      return isOnMxDay(service.appointmentDateTime, dayKey);
    case 'Entregado':
      return isOnMxDay(service.deliveryDateTime, dayKey);
    default:
      return false;
  }
}

// --- Búsqueda en toda la historia (SRV-36) ---

export const MIN_HISTORY_SEARCH_LENGTH = 2;
export const HISTORY_SEARCH_MAX_RESULTS = 30;
const VEHICLE_MATCH_LIMIT = 20;
const FIRESTORE_IN_LIMIT = 30;
/** Una placa normalizada no pasa de 10 caracteres: un término más largo es un nombre y no gasta lecturas en placas. */
const MAX_PLATE_LENGTH = 10;
const LEGACY_FOLIO = /^(?:RNR-?)?([A-HJ-NP-Z2-9]{8})$/;
const NUMERIC_FOLIO = /^(?:RNR-?)?#?(\d{1,8})$/;

/**
 * Folios que puede querer decir lo escrito: «RNR-00012», «rnr12», «#12» o «12» → «RNR-00012»; un folio viejo de la
 * herramienta anterior («RNR-AB23CD45», con o sin prefijo) tal cual. Vacío si no parece folio.
 */
export function folioSearchCandidates(term: string): string[] {
  const compact = term.trim().toUpperCase().replace(/\s+/g, '');
  if (compact.length < MIN_HISTORY_SEARCH_LENGTH) return [];
  const candidates = new Set<string>();
  const numeric = compact.match(NUMERIC_FOLIO);
  if (numeric) {
    const n = Number(numeric[1]);
    if (Number.isInteger(n) && n >= 1) candidates.add(formatServiceFolio(n));
  }
  const legacy = compact.match(LEGACY_FOLIO);
  if (legacy) candidates.add(`RNR-${legacy[1]}`);
  return [...candidates];
}

/** Rango de prefijo sobre la placa normalizada; null si el término no puede ser una placa. */
export function platePrefixBounds(term: string): { start: string; end: string } | null {
  const normalized = normalizePlate(term);
  if (normalized.length < MIN_HISTORY_SEARCH_LENGTH || normalized.length > MAX_PLATE_LENGTH) return null;
  return { start: normalized, end: `${normalized}` };
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const serviceTime = (s: ServiceRecord): number => parseAnyDate(s.serviceDate)?.getTime() ?? 0;

/** Une sin repetir por id y deja las más recientes por fecha de recepción. */
export function mergeServiceHits(lists: readonly ServiceRecord[][], max: number): { services: ServiceRecord[]; overflow: boolean } {
  const byId = new Map<string, ServiceRecord>();
  for (const list of lists) for (const s of list) if (!byId.has(s.id)) byId.set(s.id, s);
  const all = [...byId.values()].sort((a, b) => serviceTime(b) - serviceTime(a));
  return { services: all.slice(0, max), overflow: all.length > max };
}

export interface ServiceSearchResult {
  services: ServiceRecord[];
  /** Hubo más coincidencias que las que se trajeron: se muestran las más recientes. */
  truncated: boolean;
}

const toServices = (snap: QuerySnapshot): ServiceRecord[] =>
  snap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord));

async function findVehicleIds(term: string): Promise<{ ids: string[]; truncated: boolean }> {
  const prefix = platePrefixBounds(term);
  if (!db || !prefix) return { ids: [], truncated: false };
  const vehicles = collection(db, 'vehicles');
  // Las placas viejas siguen como se capturaron («ABC-123-D»): el prefijo normalizado no las alcanza, la igualdad sí.
  const exact = plateLookupCandidates(term).slice(0, FIRESTORE_IN_LIMIT);
  const snaps = await Promise.all([
    getDocs(query(vehicles, where('licensePlate', '>=', prefix.start), where('licensePlate', '<', prefix.end), limit(VEHICLE_MATCH_LIMIT))),
    ...(exact.length ? [getDocs(query(vehicles, where('licensePlate', 'in', exact), limit(VEHICLE_MATCH_LIMIT)))] : []),
  ]);
  const ids = new Set<string>();
  for (const snap of snaps) for (const d of snap.docs) ids.add(d.id);
  return { ids: [...ids], truncated: snaps[0].size >= VEHICLE_MATCH_LIMIT };
}

/**
 * Órdenes de cualquier fecha y estado cuyo folio o placa coinciden con lo escrito. Por nombre, vehículo, trabajos o
 * técnico no hay consulta posible sin índices nuevos: eso se sigue buscando en lo cargado.
 */
export async function searchServicesByFolioOrPlate(
  term: string,
  max: number = HISTORY_SEARCH_MAX_RESULTS
): Promise<ServiceSearchResult> {
  if (!db || term.trim().length < MIN_HISTORY_SEARCH_LENGTH) return { services: [], truncated: false };
  const records = collection(db, 'serviceRecords');

  const folios = folioSearchCandidates(term);
  const byFolio = folios.length
    ? getDocs(query(records, where('folio', 'in', folios), limit(max))).then(toServices)
    : Promise.resolve<ServiceRecord[]>([]);

  const byPlate = findVehicleIds(term).then(async ({ ids, truncated }) => {
    const snaps = await Promise.all(
      chunk(ids, FIRESTORE_IN_LIMIT).map((part) =>
        getDocs(query(records, where('vehicleId', 'in', part), orderBy('serviceDate', 'desc'), limit(max)))
      )
    );
    return { lists: snaps.map(toServices), truncated: truncated || snaps.some((s) => s.size >= max) };
  });

  const [folioHits, plate] = await Promise.all([byFolio, byPlate]);
  const merged = mergeServiceHits([folioHits, ...plate.lists], max);
  return { services: merged.services, truncated: plate.truncated || merged.overflow };
}
