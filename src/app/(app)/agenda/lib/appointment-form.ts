// Lo que guarda el diálogo de cita. Al editar, lo que el usuario vació se BORRA del documento (`clear`, que el diálogo
// convierte en deleteField()); al crear simplemente no se escribe. Las citas de vehículo temporal guardan marca,
// modelo y año en sus propios campos para no perderlos al editar.
import type { AppointmentKind, AppointmentStatus } from '@/types';
import { appointmentInstant, isAppointmentDay, isAppointmentSlot } from '@/lib/appointment-slots';
import { isDayKey } from '@/lib/date-mx';
import { normalizePlate } from '@/lib/vehicles/plate';
import { TEMPORAL_VEHICLE_ID } from './agenda-entries';
import { buildVehicleIdentifier } from './vehicle-identifier';

export const CLEARABLE_APPOINTMENT_FIELDS = [
  'ownerName',
  'ownerPhone',
  'notes',
  'serviceTypeLabels',
  'relatedQuoteId',
  'vehicleMake',
  'vehicleModel',
  'vehicleYear',
] as const;

export type ClearableAppointmentField = (typeof CLEARABLE_APPOINTMENT_FIELDS)[number];

export interface AppointmentFormVehicle {
  id: string;
  licensePlate: string;
  make?: string | null;
  model?: string | null;
  year?: string | number | null;
  ownerName?: string | null;
  ownerPhone?: string | null;
}

export interface AppointmentFormInput {
  isEdit: boolean;
  /** Vehículo registrado elegido; null = temporal. */
  vehicle: AppointmentFormVehicle | null;
  plate: string;
  temp: { make: string; model: string; year: string; ownerName: string; ownerPhone: string };
  dayKey: string;
  time: string;
  status: AppointmentStatus;
  /** Valoración o ingreso (Corte 21); sin él no se escribe. */
  appointmentKind?: AppointmentKind;
  serviceType: string;
  notes: string;
  /** null = ninguna cotización vinculada. */
  quoteId: string | null;
  /** Cierres del taller capturados en Opciones (D8). */
  closures?: readonly string[];
  /** Al editar: el día y la hora que ya tenía la cita; conservarlos no se rechaza aunque estén fuera de D4. */
  originalDayKey?: string;
  originalTime?: string;
}

export type AppointmentWrite =
  | { ok: true; data: Record<string, unknown>; clear: ClearableAppointmentField[] }
  | { ok: false; error: string };

const clean = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

export function buildAppointmentWrite(input: AppointmentFormInput): AppointmentWrite {
  const { vehicle } = input;
  const plate = vehicle ? clean(vehicle.licensePlate) : normalizePlate(input.plate);
  if (plate.length < 3) return { ok: false, error: 'Ingresa la placa del vehículo (al menos 3 letras o números).' };

  if (!isDayKey(input.dayKey) || !input.time) return { ok: false, error: 'Selecciona fecha y hora.' };
  const keepsDay = input.isEdit && input.dayKey === input.originalDayKey;
  if (!keepsDay && !isAppointmentDay(input.dayKey, { closures: input.closures })) {
    return { ok: false, error: 'El taller no recibe citas ese día (domingo, festivo o cierre del taller).' };
  }
  const keepsTime = input.isEdit && input.time === input.originalTime;
  if (!keepsTime && !isAppointmentSlot(input.time)) {
    return { ok: false, error: 'Elige una de las rondas del horario.' };
  }
  let instant: Date;
  try {
    instant = appointmentInstant(input.dayKey, input.time);
  } catch {
    return { ok: false, error: 'Selecciona fecha y hora.' };
  }

  const car = vehicle
    ? { make: clean(vehicle.make), model: clean(vehicle.model), year: clean(vehicle.year) }
    : { make: clean(input.temp.make), model: clean(input.temp.model), year: clean(input.temp.year) };

  const optional: Record<ClearableAppointmentField, unknown> = {
    ownerName: clean(vehicle?.ownerName) || clean(input.temp.ownerName),
    ownerPhone: clean(vehicle?.ownerPhone) || clean(input.temp.ownerPhone),
    notes: clean(input.notes),
    serviceTypeLabels: clean(input.serviceType) ? [clean(input.serviceType)] : '',
    relatedQuoteId: clean(input.quoteId),
    vehicleMake: vehicle ? '' : car.make,
    vehicleModel: vehicle ? '' : car.model,
    vehicleYear: vehicle ? '' : car.year,
  };

  const data: Record<string, unknown> = {
    vehicleId: vehicle?.id || TEMPORAL_VEHICLE_ID,
    licensePlate: plate,
    vehicleIdentifier: buildVehicleIdentifier(car, plate),
    appointmentDateTime: instant.toISOString(),
    status: input.status,
  };
  if (input.appointmentKind) data.appointmentKind = input.appointmentKind;
  const clear: ClearableAppointmentField[] = [];
  for (const field of CLEARABLE_APPOINTMENT_FIELDS) {
    const value = optional[field];
    if (value) data[field] = value;
    else if (input.isEdit) clear.push(field);
  }
  return { ok: true, data, clear };
}
