// Errores de regla de negocio del directorio de vehículos: su mensaje ya está en español y se le muestra tal cual al
// usuario. Cualquier otro error (red, Firestore) se traduce a un mensaje genérico.
export class VehicleRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VehicleRuleError';
  }
}

export function isVehicleRuleError(error: unknown): error is VehicleRuleError {
  return error instanceof VehicleRuleError || (error instanceof Error && error.name === 'VehicleRuleError');
}

function errorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('code' in error)) return '';
  const { code } = error as { code: unknown };
  return typeof code === 'string' ? code : '';
}

export function vehicleErrorMessage(error: unknown, fallback: string): string {
  if (isVehicleRuleError(error)) return error.message;
  const code = errorCode(error);
  if (code === 'permission-denied') return 'No tienes permiso para hacer este cambio.';
  if (code === 'unavailable') return 'Sin conexión con el servidor. Revisa tu internet e intenta de nuevo.';
  return fallback;
}

// Una regla de negocio rechazada es un caso esperado: aviso, no error (en dev, console.error abre el overlay de Next).
export function logVehicleError(context: string, error: unknown): void {
  if (isVehicleRuleError(error)) console.warn(context, error.message);
  else console.error(context, error);
}
