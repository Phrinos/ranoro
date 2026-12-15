// src/lib/finance-reversal.ts
// Contra-asiento de caja (D25), puro para poder probarlo y reutilizarlo dentro de las transacciones de cancelación.
import { classifyCashTx, type CashTxLike } from './finance-metrics';

export class CashError extends Error {
  constructor(
    readonly code: 'INVALID' | 'NOT_FOUND' | 'ALREADY_REVERSED' | 'NOT_REVERSIBLE' | 'NO_ACTOR',
    message: string,
  ) {
    super(message);
    this.name = 'CashError';
  }
}

/** Quién hace el movimiento (el usuario de AuthContext, nunca localStorage). */
export interface CashActor {
  id: string;
  name: string;
}

/** El id de la reversa es fijo: un movimiento solo puede revertirse una vez y un reintento no duplica. */
export const reversalDocId = (originalId: string): string => `${originalId}__rev`;

export interface ReversalContext {
  reason: string;
  actor: CashActor;
  /** ISO; por defecto, ahora. */
  date?: string;
}

export type ReversibleCashTx = CashTxLike & { id: string; relatedId?: unknown };

/**
 * Datos del contra-asiento de `original`: mismo importe y método, sentido contrario, mismo `origin` (así resta de la
 * línea correcta en los reportes), mismo vínculo al documento y `reversalOf` con el id original.
 */
export function buildReversalData(original: ReversibleCashTx, ctx: ReversalContext) {
  const c = classifyCashTx(original);
  if (c.isReversal) throw new CashError('NOT_REVERSIBLE', 'Una reversa no se revierte; registra un movimiento nuevo.');
  if (!(c.amount > 0)) throw new CashError('NOT_REVERSIBLE', 'El movimiento no tiene importe.');
  if (c.origin === 'legacy_fleet') throw new CashError('NOT_REVERSIBLE', 'Los movimientos históricos de flotilla no se revierten desde el taller.');
  const reason = ctx.reason.trim();
  if (!reason) throw new CashError('INVALID', 'Escribe el motivo de la reversa.');
  if (!ctx.actor?.id) throw new CashError('NO_ACTOR', 'No hay sesión activa.');
  const concept = typeof original.concept === 'string' && original.concept.trim() ? original.concept.trim() : 'movimiento de caja';
  const method = original.paymentMethod ?? original.method;
  return {
    type: c.direction === 'in' ? ('Salida' as const) : ('Entrada' as const),
    amount: c.amount,
    paymentMethod: typeof method === 'string' && method ? method : 'Efectivo',
    concept: `Reversa: ${concept}`,
    notes: reason,
    reason,
    reversalOf: original.id,
    origin: c.origin,
    relatedType: typeof original.relatedType === 'string' && original.relatedType ? original.relatedType : 'Manual',
    relatedId: typeof original.relatedId === 'string' && original.relatedId ? original.relatedId : null,
    date: ctx.date ?? new Date().toISOString(),
    userId: ctx.actor.id,
    userName: ctx.actor.name,
    source: 'taller',
  };
}
