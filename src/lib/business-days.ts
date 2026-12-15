// src/lib/business-days.ts
// Días hábiles del taller (D8): lunes a sábado, sin los días de descanso obligatorio de la Ley Federal del Trabajo
// (art. 74) ni los cierres que el dueño capture en workshopConfig (p. ej. la jornada electoral, fracción IX). Todo
// sobre llaves de día de CDMX ('yyyy-MM-dd'), nunca sobre la hora local de la máquina.
import { isDayKey, mxDayKey, shiftDayKey } from './date-mx';

export interface BusinessDayOptions {
  /** Días en que el taller no abre además de domingos y festivos de ley ('yyyy-MM-dd'). */
  closures?: readonly string[];
}

const pad = (n: number) => String(n).padStart(2, '0');

function dayOfWeek(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** El n-ésimo lunes (o el día de la semana que se pida) de un mes, como llave de día. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const day = 1 + ((weekday - firstDow + 7) % 7) + (n - 1) * 7;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const MONDAY = 1;

/**
 * Días de descanso obligatorio de la LFT art. 74 en un año: 1 de enero; primer lunes de febrero; tercer lunes de marzo;
 * 1 de mayo; 16 de septiembre; tercer lunes de noviembre; 1 de octubre cada seis años, cuando hay transmisión del
 * Poder Ejecutivo Federal (2024, 2030, …), y 25 de diciembre. La jornada electoral (fracción IX) cambia cada elección:
 * va en los cierres configurables.
 */
export function lftHolidays(year: number): string[] {
  const days = [
    `${year}-01-01`,
    nthWeekday(year, 2, MONDAY, 1),
    nthWeekday(year, 3, MONDAY, 3),
    `${year}-05-01`,
    `${year}-09-16`,
    nthWeekday(year, 11, MONDAY, 3),
    `${year}-12-25`,
  ];
  if (year >= 2024 && (year - 2024) % 6 === 0) days.push(`${year}-10-01`);
  return days.sort();
}

const holidayCache = new Map<number, ReadonlySet<string>>();

function holidaysOf(year: number): ReadonlySet<string> {
  let set = holidayCache.get(year);
  if (!set) {
    set = new Set(lftHolidays(year));
    holidayCache.set(year, set);
  }
  return set;
}

/** ¿El taller trabaja ese día? Lunes a sábado, sin festivos de ley ni cierres. */
export function isBusinessDayMX(dayKey: string, options: BusinessDayOptions = {}): boolean {
  if (!isDayKey(dayKey)) throw new Error(`Día inválido: "${dayKey}" (se espera yyyy-MM-dd).`);
  if (dayOfWeek(dayKey) === 0) return false;
  if (holidaysOf(Number(dayKey.slice(0, 4))).has(dayKey)) return false;
  return !(options.closures ?? []).includes(dayKey);
}

function toDayKey(start: Date | string): string {
  if (typeof start === 'string') {
    if (!isDayKey(start)) throw new Error(`Día inválido: "${start}" (se espera yyyy-MM-dd).`);
    return start;
  }
  if (!Number.isFinite(start.getTime())) throw new Error('Fecha inválida.');
  return mxDayKey(start);
}

// Un año entero sin un solo día hábil es un error de captura de los cierres, no un plazo real.
const MAX_SCAN_DAYS = 366 * 2;

/**
 * Suma `days` días hábiles a un instante (se toma su día en CDMX) o a una llave de día. El día de partida no cuenta:
 * lo que ingresa el viernes con 7 días hábiles se entrega el sábado de la semana siguiente. Devuelve la llave del día.
 */
export function addBusinessDaysMX(start: Date | string, days: number, options: BusinessDayOptions = {}): string {
  if (!Number.isInteger(days) || days < 0) throw new Error(`Días hábiles inválidos: ${days}.`);
  let key = toDayKey(start);
  let added = 0;
  let scanned = 0;
  while (added < days) {
    key = shiftDayKey(key, 1);
    if (++scanned > MAX_SCAN_DAYS) throw new Error('Los cierres del taller no dejan ningún día hábil.');
    if (isBusinessDayMX(key, options)) added += 1;
  }
  return key;
}

/**
 * Días hábiles de `from` a `to` (llaves de día): positivo si `to` es posterior (los que faltan, sin contar `from`),
 * negativo si ya pasó (los hábiles de atraso, contando `from`), 0 si es el mismo día o si entre los dos no hay
 * ninguno hábil (quien muestra un atraso compara las llaves, no solo este número).
 */
export function businessDaysBetweenMX(from: string, to: string, options: BusinessDayOptions = {}): number {
  if (!isDayKey(from) || !isDayKey(to)) throw new Error('Se esperan días yyyy-MM-dd.');
  if (from === to) return 0;
  const forward = from < to;
  const [a, b] = forward ? [from, to] : [to, from];
  let count = 0;
  let key = a;
  let scanned = 0;
  while (key < b) {
    key = shiftDayKey(key, 1);
    if (++scanned > MAX_SCAN_DAYS * 5) break;
    if (isBusinessDayMX(key, options)) count += 1;
  }
  return forward || count === 0 ? count : -count;
}
