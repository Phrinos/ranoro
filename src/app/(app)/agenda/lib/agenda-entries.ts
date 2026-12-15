// Agenda interna (D27): las citas de `appointments` y las órdenes en estado Agendado (así llegan las que el cliente pide
// desde el portal) en una sola lista por día y ronda de CDMX. El cupo se mide en vehículos distintos; una cita
// cancelada o en la que el cliente no se presentó no lo ocupa.
import type { Appointment, ServiceRecord } from '@/types';
import { APPOINTMENT_SLOTS, APPOINTMENT_SLOT_MINUTES, appointmentParts } from '@/lib/appointment-slots';
import { APPOINTMENT_KIND_LABELS, appointmentKindOf, type AppointmentKind } from '@/lib/bodywork-flow';
import { mxDayKeysRange, parseAnyDate, shiftDayKey, shiftMonthKey } from '@/lib/date-mx';
import { displayServiceFolio } from '@/lib/service-folio';
import { normalizePlate } from '@/lib/vehicles/plate';
import { parseVehicleIdentifier, vehicleIdentifierCar } from './vehicle-identifier';

export const TEMPORAL_VEHICLE_ID = 'temporal';

const INACTIVE_STATUSES: ReadonlySet<string> = new Set(['Cancelada', 'No se presentó']);

interface EntryBase {
  /** Único entre citas y órdenes (sirve de key). */
  key: string;
  instant: Date;
  dayKey: string;
  time: string;
  /** Ronda de D4 que contiene la hora; null si cae fuera del horario (citas viejas a las 8:30, p. ej.). */
  slot: string | null;
  vehicleKey: string;
  /** Ocupa cupo: ni cancelada ni «No se presentó». */
  occupies: boolean;
  unconfirmed: boolean;
  /** Valoración o ingreso (Corte 21); una cita o una orden sin tipo se lee como de ingreso. */
  appointmentKind: AppointmentKind;
  plate: string;
  vehicleLabel: string;
  ownerName: string;
  phone: string;
  notes: string;
}

export interface AppointmentEntry extends EntryBase {
  kind: 'appointment';
  appointment: Appointment;
}

export interface ServiceEntry extends EntryBase {
  kind: 'service';
  service: ServiceRecord;
  folio: string;
  appointmentStatus: string;
}

export type AgendaEntry = AppointmentEntry | ServiceEntry;

export interface AgendaData {
  entries: AgendaEntry[];
  /** Órdenes Agendadas sin una fecha de cita válida: no se pintan en ningún día. */
  undatedServices: ServiceRecord[];
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function occupiesSlot(status: unknown): boolean {
  return !INACTIVE_STATUSES.has(text(status));
}

/** Llave del vehículo para contar el cupo: el id del vehículo o, en uno temporal, su placa normalizada. */
export function vehicleKeyOf(vehicleId: unknown, plate: unknown, fallback: string): string {
  const id = text(vehicleId);
  if (id && id !== TEMPORAL_VEHICLE_ID) return `v:${id}`;
  const normalized = normalizePlate(plate);
  return normalized ? `p:${normalized}` : `x:${fallback}`;
}

const minutesOf = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** La ronda que contiene una hora 'HH:mm' (de su inicio a la hora siguiente); fuera del horario, null. */
export function slotOfTime(time: string, slots: readonly string[] = APPOINTMENT_SLOTS): string | null {
  const t = minutesOf(time);
  if (!Number.isFinite(t)) return null;
  for (const slot of slots) {
    const start = minutesOf(slot);
    if (t >= start && t < start + APPOINTMENT_SLOT_MINUTES) return slot;
  }
  return null;
}

function appointmentEntry(appointment: Appointment): AppointmentEntry | null {
  const instant = parseAnyDate(appointment.appointmentDateTime);
  if (!instant) return null;
  const { dayKey, time } = appointmentParts(instant);
  const plate = text(appointment.licensePlate);
  const car = [appointment.vehicleMake, appointment.vehicleModel, appointment.vehicleYear]
    .map((p) => (p === null || p === undefined ? '' : String(p).trim()))
    .filter(Boolean)
    .join(' ');
  return {
    kind: 'appointment',
    key: `apt:${appointment.id}`,
    instant,
    dayKey,
    time,
    slot: slotOfTime(time),
    vehicleKey: vehicleKeyOf(appointment.vehicleId, plate, `apt:${appointment.id}`),
    occupies: occupiesSlot(appointment.status),
    unconfirmed: text(appointment.status) === 'Pendiente',
    appointmentKind: appointmentKindOf(appointment),
    plate,
    vehicleLabel: car || vehicleIdentifierCar(appointment.vehicleIdentifier),
    ownerName: text(appointment.ownerName),
    phone: text(appointment.ownerPhone),
    notes: text(appointment.notes),
    appointment,
  };
}

function serviceEntry(service: ServiceRecord, instant: Date): ServiceEntry {
  const { dayKey, time } = appointmentParts(instant);
  const vehicle = isRecord(service.vehicle) ? service.vehicle : {};
  // Las órdenes no siempre guardan el vehículo embebido; su identificador trae la placa al final.
  const plate = text(vehicle.licensePlate) || text(service.licensePlate) || parseVehicleIdentifier(service.vehicleIdentifier).plate;
  const car = [vehicle.make, vehicle.model, vehicle.year]
    .map((p) => (typeof p === 'string' || typeof p === 'number' ? String(p).trim() : ''))
    .filter(Boolean)
    .join(' ');
  const appointmentStatus = text(service.appointmentStatus);
  return {
    kind: 'service',
    key: `svc:${service.id}`,
    instant,
    dayKey,
    time,
    slot: slotOfTime(time),
    vehicleKey: vehicleKeyOf(service.vehicleId, plate, `svc:${service.id}`),
    occupies: occupiesSlot(appointmentStatus),
    unconfirmed: appointmentStatus === 'Sin Confirmar',
    appointmentKind: appointmentKindOf(service),
    plate,
    vehicleLabel: car || vehicleIdentifierCar(service.vehicleIdentifier),
    ownerName: text(service.customerName),
    phone: text(service.customerPhone),
    notes: text(service.notes),
    service,
    folio: displayServiceFolio(service),
    appointmentStatus,
  };
}

const OPEN_APPOINTMENT_STATUSES: ReadonlySet<string> = new Set(['Pendiente', 'Confirmada']);

/**
 * Mezcla citas y órdenes Agendadas. Una orden no se repite solo si una cita abierta (Pendiente o Confirmada) apunta a
 * ella (`relatedServiceId` o `relatedQuoteId`) el mismo día de CDMX de su cita: es la misma visita. La cita de
 * valoración ya atendida, o la de otro día, no tapa la cita que el cliente agendó después desde el portal.
 */
export function buildAgendaEntries(
  appointments: readonly Appointment[],
  services: readonly ServiceRecord[]
): AgendaData {
  const openLinkedDays = new Map<string, Set<string>>();
  for (const a of appointments) {
    if (!OPEN_APPOINTMENT_STATUSES.has(text(a.status))) continue;
    const instant = parseAnyDate(a.appointmentDateTime);
    if (!instant) continue;
    const { dayKey } = appointmentParts(instant);
    for (const ref of [a.relatedServiceId, a.relatedQuoteId]) {
      const id = text(ref);
      if (!id) continue;
      let days = openLinkedDays.get(id);
      if (!days) openLinkedDays.set(id, (days = new Set()));
      days.add(dayKey);
    }
  }
  const representedByAppointment = (serviceId: string, instant: Date | null): boolean => {
    const days = openLinkedDays.get(serviceId);
    if (!days) return false;
    return instant ? days.has(appointmentParts(instant).dayKey) : true;
  };

  const entries: AgendaEntry[] = [];
  const seen = new Set<string>();
  for (const a of appointments) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const entry = appointmentEntry(a);
    if (entry) entries.push(entry);
  }

  const undatedServices: ServiceRecord[] = [];
  for (const s of services) {
    if (text(s.status) !== 'Agendado' || seen.has(`svc:${s.id}`)) continue;
    const instant = parseAnyDate(s.appointmentDateTime);
    if (representedByAppointment(s.id, instant)) continue;
    seen.add(`svc:${s.id}`);
    if (!instant) {
      undatedServices.push(s);
      continue;
    }
    entries.push(serviceEntry(s, instant));
  }

  entries.sort((a, b) => a.instant.getTime() - b.instant.getTime() || a.key.localeCompare(b.key));
  return { entries, undatedServices };
}

export function countVehicles(entries: readonly AgendaEntry[]): number {
  const keys = new Set<string>();
  for (const e of entries) if (e.occupies) keys.add(e.vehicleKey);
  return keys.size;
}

/** Vehículos distintos por día de CDMX ('yyyy-MM-dd'); los días sin ninguno no aparecen. */
export function vehiclesByDay(entries: readonly AgendaEntry[]): Map<string, number> {
  const byDay = new Map<string, Set<string>>();
  for (const e of entries) {
    if (!e.occupies) continue;
    let keys = byDay.get(e.dayKey);
    if (!keys) byDay.set(e.dayKey, (keys = new Set()));
    keys.add(e.vehicleKey);
  }
  return new Map([...byDay].map(([day, keys]) => [day, keys.size]));
}

/** Citas pendientes y órdenes «Sin Confirmar» desde un instante (el inicio de hoy en CDMX). */
export function countUnconfirmed(entries: readonly AgendaEntry[], from: Date): number {
  const t = from.getTime();
  return entries.filter((e) => e.occupies && e.unconfirmed && e.instant.getTime() >= t).length;
}

export interface EntryGroup {
  /** Ocupan cupo, por hora. */
  active: AgendaEntry[];
  /** Canceladas y «No se presentó», al final y atenuadas. */
  inactive: AgendaEntry[];
  vehicles: number;
}

export interface SlotGroup extends EntryGroup {
  slot: string;
}

export interface DayAgenda {
  slots: SlotGroup[];
  /** Fuera de las rondas de D4 (citas viejas a las 8:30, después del cierre…). */
  others: EntryGroup;
  vehicles: number;
  total: number;
}

function toGroup(list: AgendaEntry[]): EntryGroup {
  const active = list.filter((e) => e.occupies);
  return { active, inactive: list.filter((e) => !e.occupies), vehicles: countVehicles(active) };
}

/** Las rondas de un día, todas (también las vacías) y con todas sus citas, sin tope. */
export function groupDay(
  entries: readonly AgendaEntry[],
  dayKey: string,
  slots: readonly string[] = APPOINTMENT_SLOTS
): DayAgenda {
  const day = entries.filter((e) => e.dayKey === dayKey);
  const bySlot = new Map<string, AgendaEntry[]>(slots.map((s) => [s, []]));
  const others: AgendaEntry[] = [];
  for (const e of day) {
    const list = e.slot ? bySlot.get(e.slot) : undefined;
    if (list) list.push(e);
    else others.push(e);
  }
  return {
    slots: slots.map((slot) => ({ slot, ...toGroup(bySlot.get(slot) ?? []) })),
    others: toGroup(others),
    vehicles: countVehicles(day),
    total: day.length,
  };
}

export function entryMatches(entry: AgendaEntry, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const plateQ = normalizePlate(rawQuery);
  if (plateQ && normalizePlate(entry.plate).includes(plateQ)) return true;
  const haystack = [
    entry.plate,
    entry.vehicleLabel,
    entry.ownerName,
    entry.phone,
    entry.notes,
    entry.kind === 'service' ? entry.folio : '',
    APPOINTMENT_KIND_LABELS[entry.appointmentKind],
    entry.kind === 'appointment' ? text(entry.appointment.vehicleIdentifier) : text(entry.service.vehicleIdentifier),
  ];
  return haystack.some((s) => s.toLowerCase().includes(q));
}

/**
 * Ventana que se escucha para el calendario: el mes visible ('yyyy-MM') con 7 días antes y después (los días vecinos
 * que pinta el calendario), en instantes ISO con el final exclusivo.
 */
export function agendaWindow(monthKey: string, padDays = 7): { startISO: string; endISO: string } {
  const lastDay = shiftDayKey(`${shiftMonthKey(monthKey, 1)}-01`, -1);
  const { start, end } = mxDayKeysRange(shiftDayKey(`${monthKey}-01`, -padDays), shiftDayKey(lastDay, padDays));
  return { startISO: start.toISOString(), endISO: end.toISOString() };
}
