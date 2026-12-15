// src/lib/date-mx.ts
// Días y meses del taller en hora de la Ciudad de México, sin depender de la zona del navegador ni del servidor.
// Las llaves de día ('yyyy-MM-dd') y de mes ('yyyy-MM') son el calendario de CDMX; los rangos son instantes UTC con el
// final EXCLUSIVO (inicio del día o mes siguiente).
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { es } from 'date-fns/locale';

export const MX_TZ = 'America/Mexico_City';

export interface DateRange {
  start: Date;
  end: Date;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY = /^\d{4}-\d{2}$/;

export const isDayKey = (s: unknown): s is string => typeof s === 'string' && DAY_KEY.test(s);
export const isMonthKey = (s: unknown): s is string => typeof s === 'string' && MONTH_KEY.test(s);

function assertDayKey(dayKey: string): void {
  if (!isDayKey(dayKey)) throw new Error(`Día inválido: "${dayKey}" (se espera yyyy-MM-dd).`);
}

function assertMonthKey(monthKey: string): void {
  if (!isMonthKey(monthKey)) throw new Error(`Mes inválido: "${monthKey}" (se espera yyyy-MM).`);
}

export function mxDayKey(date: Date = new Date()): string {
  return formatInTimeZone(date, MX_TZ, 'yyyy-MM-dd');
}

export function mxMonthKey(date: Date = new Date()): string {
  return formatInTimeZone(date, MX_TZ, 'yyyy-MM');
}

/** Suma días de calendario a una llave de día (aritmética pura, sin zona). */
export function shiftDayKey(dayKey: string, delta: number): string {
  assertDayKey(dayKey);
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  assertMonthKey(monthKey);
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function mxYesterdayKey(now: Date = new Date()): string {
  return shiftDayKey(mxDayKey(now), -1);
}

export function mxDayStart(dayKey: string): Date {
  assertDayKey(dayKey);
  return fromZonedTime(`${dayKey}T00:00:00`, MX_TZ);
}

export function mxDayRange(dayKey: string): DateRange {
  return { start: mxDayStart(dayKey), end: mxDayStart(shiftDayKey(dayKey, 1)) };
}

/** Rango de varios días de CDMX: de `fromKey` a `toKey`, ambos incluidos. */
export function mxDayKeysRange(fromKey: string, toKey: string): DateRange {
  const [a, b] = fromKey <= toKey ? [fromKey, toKey] : [toKey, fromKey];
  return { start: mxDayStart(a), end: mxDayStart(shiftDayKey(b, 1)) };
}

export function mxMonthRange(monthKey: string): DateRange {
  assertMonthKey(monthKey);
  return {
    start: fromZonedTime(`${monthKey}-01T00:00:00`, MX_TZ),
    end: fromZonedTime(`${shiftMonthKey(monthKey, 1)}-01T00:00:00`, MX_TZ),
  };
}

export function isInRange(d: Date | null | undefined, range: DateRange): boolean {
  if (!d) return false;
  const t = d.getTime();
  return Number.isFinite(t) && t >= range.start.getTime() && t < range.end.getTime();
}

/**
 * Acepta Date, Timestamp de Firestore (cliente o Admin), `{ seconds }`, milisegundos e ISO. Un 'yyyy-MM-dd' suelto
 * se toma como el inicio de ese día en CDMX.
 */
export function parseAnyDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  let d: Date | null = null;
  if (v instanceof Date) d = v;
  else if (typeof v === 'object') {
    const o = v as { toDate?: () => Date; seconds?: number; _seconds?: number; nanoseconds?: number };
    if (typeof o.toDate === 'function') d = o.toDate();
    else {
      const secs = typeof o.seconds === 'number' ? o.seconds : o._seconds;
      if (typeof secs === 'number') d = new Date(secs * 1000 + Math.floor((o.nanoseconds ?? 0) / 1e6));
    }
  } else if (typeof v === 'number') d = new Date(v);
  else if (typeof v === 'string') {
    const s = v.trim();
    d = isDayKey(s) ? mxDayStart(s) : new Date(s);
  }
  return d && Number.isFinite(d.getTime()) ? d : null;
}

/** Formatea un instante en hora de CDMX y en español. */
export function formatMx(date: Date, pattern: string): string {
  return formatInTimeZone(date, MX_TZ, pattern, { locale: es });
}

/** Formatea una llave de día (se toma su mediodía en CDMX para no caer en el día vecino). */
export function formatDayKey(dayKey: string, pattern: string): string {
  assertDayKey(dayKey);
  return formatMx(fromZonedTime(`${dayKey}T12:00:00`, MX_TZ), pattern);
}

export function formatMonthKey(monthKey: string, pattern = 'MMMM yyyy'): string {
  assertMonthKey(monthKey);
  return formatDayKey(`${monthKey}-15`, pattern);
}

/** Llave del día de calendario que muestra un selector de fechas (su Y-M-D local), interpretado como día de CDMX. */
export function dayKeyFromPickerDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Fecha local (mediodía) que un selector de fechas pinta como ese día de calendario. */
export function pickerDateFromDayKey(dayKey: string): Date {
  assertDayKey(dayKey);
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function monthOptions(count = 12, now: Date = new Date()): { value: string; label: string }[] {
  const current = mxMonthKey(now);
  return Array.from({ length: count }, (_, i) => {
    const value = shiftMonthKey(current, -i);
    const label = formatMonthKey(value);
    return { value, label: label.charAt(0).toUpperCase() + label.slice(1) };
  });
}
