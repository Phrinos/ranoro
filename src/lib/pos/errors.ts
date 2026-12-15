// src/lib/pos/errors.ts
// Errores de negocio del punto de venta, compras e inventario. El mensaje ya va en español y se muestra tal cual.
export type PosErrorCode =
  | 'NO_ACTOR'
  | 'INVALID'
  | 'NOT_FOUND'
  | 'ITEM_NOT_FOUND'
  | 'INSUFFICIENT_STOCK'
  | 'PAYMENT_MISMATCH'
  | 'CANCELLED'
  | 'INVOICED'
  | 'NOT_ALLOWED'
  | 'OVERPAID'
  | 'IN_USE';

export class PosError extends Error {
  constructor(readonly code: PosErrorCode, message: string) {
    super(message);
    this.name = 'PosError';
  }
}

/** Mensaje para un toast: el de un error de negocio, o uno genérico para lo inesperado (que se loguea aparte). */
export function posErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PosError) return error.message;
  if (error instanceof Error && error.name === 'CashError') return error.message;
  const code = (error as { code?: unknown })?.code;
  if (code === 'permission-denied') return 'No tienes permiso para esta operación.';
  return fallback;
}
