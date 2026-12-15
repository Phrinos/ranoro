// src/lib/appointment-slots.ts
// Horarios de cita del taller (D4: lunes a sábado de 12:00 a 20:00, domingo cerrado), siempre en hora de CDMX. Los días
// con cita son los hábiles del taller (D8: sin domingos, festivos de la LFT art. 74 ni cierres capturados en Opciones).
// Puro: lo usan el selector del portal /s/[id], la Server Action que agenda y la Agenda interna.
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';
import { BUSINESS } from './constants/business';
import { isBusinessDayMX, type BusinessDayOptions } from './business-days';
import { MX_TZ, isDayKey, mxDayKey, shiftDayKey } from './date-mx';

/** Duración de cada ronda de recepción. */
export const APPOINTMENT_SLOT_MINUTES = 60;

/** Hasta cuántos días adelante se acepta una cita desde el portal. */
export const MAX_APPOINTMENT_DAYS_AHEAD = 180;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const toMinutes = (time: string): number => {
  const m = TIME_RE.exec(time);
  if (!m) throw new Error(`Hora inválida: "${time}" (se espera HH:mm).`);
  return Number(m[1]) * 60 + Number(m[2]);
};

const toTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Inicio de cada ronda ('HH:mm'): de la apertura a la última que termina antes del cierre. */
export function buildAppointmentSlots(opens: string, closes: string, stepMinutes: number = APPOINTMENT_SLOT_MINUTES): string[] {
  const start = toMinutes(opens);
  const end = toMinutes(closes);
  const out: string[] = [];
  for (let t = start; t + stepMinutes <= end; t += stepMinutes) out.push(toTime(t));
  return out;
}

export const APPOINTMENT_SLOTS: readonly string[] = buildAppointmentSlots(BUSINESS.hours.opens, BUSINESS.hours.closes);

export const isAppointmentSlot = (time: unknown): time is string =>
  typeof time === 'string' && APPOINTMENT_SLOTS.includes(time);

/** «12:00 hrs». */
export const slotLabel = (time: string): string => `${time} hrs`;

/** Instante de una cita: el día y la hora se leen en CDMX, sin importar la zona del navegador o del servidor. */
export function appointmentInstant(dayKey: string, time: string): Date {
  if (!isDayKey(dayKey)) throw new Error(`Día inválido: "${dayKey}" (se espera yyyy-MM-dd).`);
  toMinutes(time);
  return fromZonedTime(`${dayKey}T${time}:00`, MX_TZ);
}

/** Día ('yyyy-MM-dd') y hora ('HH:mm') de un instante en CDMX. */
export function appointmentParts(date: Date): { dayKey: string; time: string } {
  return { dayKey: mxDayKey(date), time: formatInTimeZone(date, MX_TZ, 'HH:mm') };
}

/**
 * Ronda a la que pertenece un instante: la última que empieza a esa hora o antes. Antes de la primera (citas viejas a
 * las 8:30, por ejemplo) devuelve null.
 */
export function slotForInstant(date: Date, slots: readonly string[] = APPOINTMENT_SLOTS): string | null {
  const minutes = toMinutes(appointmentParts(date).time);
  let found: string | null = null;
  for (const slot of slots) {
    if (toMinutes(slot) <= minutes) found = slot;
  }
  return found;
}

/** ¿El taller recibe citas ese día? Los días hábiles de D8 (los mismos que cuentan para la fecha compromiso). */
export function isAppointmentDay(dayKey: string, options: BusinessDayOptions = {}): boolean {
  return isDayKey(dayKey) && isBusinessDayMX(dayKey, options);
}

export interface SlotAvailabilityOptions extends BusinessDayOptions {
  now?: Date;
}

/** Rondas que todavía se pueden pedir ese día: ninguna en un día sin servicio; hoy, solo las que no han empezado. */
export function availableSlots(dayKey: string, options: SlotAvailabilityOptions = {}): string[] {
  if (!isAppointmentDay(dayKey, options)) return [];
  const now = options.now ?? new Date();
  return APPOINTMENT_SLOTS.filter((slot) => appointmentInstant(dayKey, slot).getTime() > now.getTime());
}

/** El primer día (desde hoy, en CDMX) que todavía tiene rondas libres; null si no hay ninguno en el plazo. */
export function firstAvailableDay(options: SlotAvailabilityOptions = {}): string | null {
  const now = options.now ?? new Date();
  let key = mxDayKey(now);
  for (let i = 0; i <= MAX_APPOINTMENT_DAYS_AHEAD; i += 1) {
    if (availableSlots(key, { ...options, now }).length > 0) return key;
    key = shiftDayKey(key, 1);
  }
  return null;
}

export type AppointmentCheck = { ok: true; dayKey: string; time: string } | { ok: false; reason: string };

/**
 * Valida una cita pedida desde el portal: instante válido, futuro, en un día hábil, a la hora exacta de una ronda y a
 * no más de MAX_APPOINTMENT_DAYS_AHEAD días. La Server Action la usa antes de escribir nada.
 */
export function checkAppointmentInstant(raw: unknown, options: SlotAvailabilityOptions = {}): AppointmentCheck {
  const date = typeof raw === 'string' && raw.trim() ? new Date(raw) : raw instanceof Date ? raw : null;
  if (!date || !Number.isFinite(date.getTime())) return { ok: false, reason: 'Fecha de cita inválida.' };
  const now = options.now ?? new Date();
  const { dayKey, time } = appointmentParts(date);
  if (date.getTime() <= now.getTime()) return { ok: false, reason: 'Elige una fecha y hora que aún no hayan pasado.' };
  if (dayKey > shiftDayKey(mxDayKey(now), MAX_APPOINTMENT_DAYS_AHEAD)) {
    return { ok: false, reason: `Solo se agendan citas dentro de los próximos ${MAX_APPOINTMENT_DAYS_AHEAD} días.` };
  }
  if (!isAppointmentDay(dayKey, options)) return { ok: false, reason: 'El taller no recibe citas ese día.' };
  if (!isAppointmentSlot(time) || date.getUTCSeconds() !== 0 || date.getUTCMilliseconds() !== 0) {
    return { ok: false, reason: `Elige una de las rondas del horario (${BUSINESS.hours.text}).` };
  }
  return { ok: true, dayKey, time };
}
