// Identificador de vehículo que guardan las citas: «{marca} {modelo} {año} – {PLACA}». Las citas de vehículo temporal
// anteriores a vehicleMake/vehicleModel/vehicleYear solo lo traen ahí; la marca por defecto «Automóvil» no es dato.

export const DEFAULT_VEHICLE_MAKE = 'Automóvil';

export interface VehicleIdentifierParts {
  make: string;
  model: string;
  year: string;
  plate: string;
}

function splitIdentifier(identifier: string): { car: string; plate: string } {
  for (const sep of [' – ', ' — ', ' - ']) {
    const at = identifier.lastIndexOf(sep);
    if (at >= 0) return { car: identifier.slice(0, at).trim(), plate: identifier.slice(at + sep.length).trim() };
  }
  return { car: identifier.trim(), plate: '' };
}

export function parseVehicleIdentifier(identifier: unknown): VehicleIdentifierParts {
  if (typeof identifier !== 'string' || !identifier.trim()) return { make: '', model: '', year: '', plate: '' };
  const { car, plate } = splitIdentifier(identifier.trim());
  const tokens = car.split(/\s+/).filter(Boolean);
  const year = tokens.length > 1 && /^\d{4}$/.test(tokens[tokens.length - 1]) ? (tokens.pop() as string) : '';
  const make = tokens[0] === DEFAULT_VEHICLE_MAKE && tokens.length === 1 ? '' : (tokens[0] ?? '');
  return { make, model: tokens.slice(1).join(' '), year, plate };
}

/** «Nissan Versa 2019 – ABC123D»; sin marca, modelo ni año queda «Automóvil – PLACA». */
export function buildVehicleIdentifier(parts: { make?: unknown; model?: unknown; year?: unknown }, plate: string): string {
  const car = [parts.make, parts.model, parts.year]
    .map((p) => (p === null || p === undefined ? '' : String(p).trim()))
    .filter(Boolean)
    .join(' ');
  return `${car || DEFAULT_VEHICLE_MAKE} – ${plate}`;
}

/** La parte del vehículo sin la placa, para mostrarla en una tarjeta. */
export function vehicleIdentifierCar(identifier: unknown): string {
  if (typeof identifier !== 'string') return '';
  return splitIdentifier(identifier.trim()).car;
}
