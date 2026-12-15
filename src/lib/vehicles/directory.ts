import { differenceInDays, isValid } from 'date-fns';
import type { Vehicle } from '@/types';
import { parseDate } from '@/lib/forms';
import { normalizePlate } from './plate';

export const RECENT_SERVICE_DAYS = 60;
export const OVERDUE_SERVICE_DAYS = 180;

type DirectoryVehicle = Pick<Vehicle, 'id' | 'licensePlate'> & Partial<Vehicle>;

export function daysSinceService(vehicle: Pick<Partial<Vehicle>, 'lastServiceDate'>, now: Date): number | null {
  if (!vehicle.lastServiceDate) return null;
  const date = parseDate(vehicle.lastServiceDate);
  if (!date || !isValid(date)) return null;
  return differenceInDays(now, date);
}

export function isRecentlyServiced(vehicle: Partial<Vehicle>, now: Date): boolean {
  const days = daysSinceService(vehicle, now);
  return days !== null && days <= RECENT_SERVICE_DAYS;
}

export function isOverdue(vehicle: Partial<Vehicle>, now: Date): boolean {
  const days = daysSinceService(vehicle, now);
  return days === null || days > OVERDUE_SERVICE_DAYS;
}

export function hasMissingContact(vehicle: Partial<Vehicle>): boolean {
  return !vehicle.ownerName?.trim() || !vehicle.ownerPhone?.trim();
}

export function hasMissingMakeOrModel(vehicle: Partial<Vehicle>): boolean {
  return !vehicle.make?.trim() || !vehicle.model?.trim();
}

export interface PlateGroup<T> {
  plate: string;
  vehicles: T[];
}

// Agrupa por placa normalizada: «ABC-123» y «abc 123» son la misma placa.
export function groupDuplicatePlates<T extends DirectoryVehicle>(vehicles: readonly T[]): PlateGroup<T>[] {
  const byPlate = new Map<string, T[]>();
  for (const vehicle of vehicles) {
    const plate = normalizePlate(vehicle.licensePlate);
    if (!plate) continue;
    const list = byPlate.get(plate);
    if (list) list.push(vehicle);
    else byPlate.set(plate, [vehicle]);
  }
  const groups: PlateGroup<T>[] = [];
  byPlate.forEach((list, plate) => {
    if (list.length > 1) groups.push({ plate, vehicles: list });
  });
  return groups;
}

export function duplicatePlateIds(vehicles: readonly DirectoryVehicle[]): Set<string> {
  const ids = new Set<string>();
  for (const group of groupDuplicatePlates(vehicles)) {
    for (const vehicle of group.vehicles) ids.add(vehicle.id);
  }
  return ids;
}

export interface VehicleKpis {
  total: number;
  recientes: number;
  vencidos: number;
  sinContacto: number;
}

export function computeVehicleKpis(vehicles: readonly Partial<Vehicle>[], now: Date): VehicleKpis {
  let recientes = 0;
  let vencidos = 0;
  let sinContacto = 0;
  for (const vehicle of vehicles) {
    if (isRecentlyServiced(vehicle, now)) recientes += 1;
    if (isOverdue(vehicle, now)) vencidos += 1;
    if (hasMissingContact(vehicle)) sinContacto += 1;
  }
  return { total: vehicles.length, recientes, vencidos, sinContacto };
}

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function matchesVehicleSearch(vehicle: Partial<Vehicle>, rawTerm: string): boolean {
  const term = fold(rawTerm.trim());
  if (!term) return true;

  const plateTerm = normalizePlate(rawTerm);
  if (plateTerm && normalizePlate(vehicle.licensePlate).includes(plateTerm)) return true;

  const digits = rawTerm.replace(/\D/g, '');
  if (digits.length >= 3 && digits.length === rawTerm.replace(/[\s()-]/g, '').length) {
    if ((vehicle.ownerPhone ?? '').replace(/\D/g, '').includes(digits)) return true;
  }

  const fields = [vehicle.make, vehicle.model, vehicle.year == null ? '' : String(vehicle.year), vehicle.ownerName, vehicle.id];
  return fields.some((field) => fold(field ?? '').includes(term));
}
