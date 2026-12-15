// src/lib/services/cash.service.ts
// Libro de caja (cashDrawerTransactions). D25: un movimiento nunca se borra ni se edita; se corrige con un
// contra-asiento (`postReversal`): otro movimiento con el sentido contrario y `reversalOf` apuntando al original.
import { collection, doc, getDoc, runTransaction, serverTimestamp, setDoc, type DocumentReference } from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { InitialCashBalance, MonthlyBalances } from "@/types";
import { cleanObjectForFirestore } from '../forms';
import type { CashOrigin, CashTxLike } from '../finance-metrics';
import { buildReversalData, CashError, reversalDocId, type CashActor, type ReversalContext } from '../finance-reversal';
import { formatMXN, round2 } from '../money';
import { logAudit } from './admin.service';

function assertActor(actor: CashActor | null | undefined): asserts actor is CashActor {
  if (!actor?.id) throw new CashError('NO_ACTOR', 'No hay sesión activa.');
}

// ── Movimiento manual ────────────────────────────────────────────────────────
export const MANUAL_PAYMENT_METHODS = ['Efectivo', 'Tarjeta', 'Transferencia'] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

export interface ManualTransactionInput {
  type: 'Entrada' | 'Salida';
  amount: number;
  concept: string;
  paymentMethod: ManualPaymentMethod;
  notes?: string;
}

const addManualTransaction = async (input: ManualTransactionInput, actor: CashActor | null): Promise<string> => {
  assertActor(actor);
  const amount = round2(Number(input.amount));
  if (!(amount > 0)) throw new CashError('INVALID', 'El monto debe ser mayor a $0.');
  if (input.type !== 'Entrada' && input.type !== 'Salida') throw new CashError('INVALID', 'Tipo de movimiento inválido.');
  if (!MANUAL_PAYMENT_METHODS.includes(input.paymentMethod)) throw new CashError('INVALID', 'Método de pago inválido.');
  const concept = input.concept.trim();
  if (!concept) throw new CashError('INVALID', 'Falta el concepto.');

  const ref = doc(collection(db, 'cashDrawerTransactions'));
  await setDoc(ref, cleanObjectForFirestore({
    type: input.type,
    amount,
    concept,
    paymentMethod: input.paymentMethod,
    notes: input.notes?.trim() ?? '',
    date: new Date().toISOString(),
    createdAt: serverTimestamp(),
    userId: actor.id,
    userName: actor.name,
    origin: 'manual' satisfies CashOrigin,
    relatedType: 'Manual',
    relatedId: null,
    source: 'taller',
  }));
  await logAudit('Registrar', `Registró ${input.type === 'Entrada' ? 'una entrada' : 'una salida'} manual de caja: ${concept} por ${formatMXN(amount)} (${input.paymentMethod}).`, {
    entityType: 'Caja',
    entityId: ref.id,
    userId: actor.id,
    userName: actor.name,
  });
  return ref.id;
};

// ── Contra-asiento ───────────────────────────────────────────────────────────
const reversalRef = (originalId: string): DocumentReference => doc(db, 'cashDrawerTransactions', reversalDocId(originalId));

/** Revierte un movimiento con su contra-asiento, en transacción e idempotente, y lo deja en la bitácora. */
const postReversal = async (originalId: string, ctx: ReversalContext): Promise<string> => {
  assertActor(ctx.actor);
  const originalRef = doc(db, 'cashDrawerTransactions', originalId);
  const revRef = reversalRef(originalId);
  const data = await runTransaction(db, async (tx) => {
    const orig = await tx.get(originalRef);
    const rev = await tx.get(revRef);
    if (!orig.exists()) throw new CashError('NOT_FOUND', 'El movimiento ya no existe.');
    if (rev.exists()) throw new CashError('ALREADY_REVERSED', 'Este movimiento ya fue revertido.');
    const reversal = buildReversalData({ ...(orig.data() as CashTxLike), id: orig.id }, ctx);
    tx.set(revRef, cleanObjectForFirestore({ ...reversal, createdAt: serverTimestamp() }));
    return reversal;
  });
  await logAudit('Cancelar', `Revirtió con contra-asiento el movimiento de caja «${data.concept.replace(/^Reversa: /, '')}» por ${formatMXN(data.amount)}. Motivo: ${data.reason}`, {
    entityType: 'Caja',
    entityId: originalId,
    userId: ctx.actor.id,
    userName: ctx.actor.name,
  });
  return revRef.id;
};

// ── Saldo inicial y balances ─────────────────────────────────────────────────
const getInitialBalance = async (): Promise<InitialCashBalance | null> => {
  const docSnap = await getDoc(doc(db, 'cashDrawerState', 'initialBalance'));
  return docSnap.exists() ? docSnap.data() as InitialCashBalance : null;
};

const setInitialBalance = async (balance: number, userId: string, userName: string): Promise<void> => {
  await setDoc(doc(db, 'cashDrawerState', 'initialBalance'), {
    balance,
    date: new Date().toISOString(),
    setByUserId: userId,
    setByUserName: userName,
  }, { merge: true });
};

const getMonthlyBalances = async (monthId: string): Promise<MonthlyBalances | null> => {
  const docSnap = await getDoc(doc(db, 'monthlyBalances', monthId));
  return docSnap.exists() ? { id: docSnap.id, ...docSnap.data() } as MonthlyBalances : null;
};

const setMonthlyBalances = async (monthId: string, balances: Omit<MonthlyBalances, 'id' | 'lastUpdated'>): Promise<void> => {
  await setDoc(doc(db, 'monthlyBalances', monthId), cleanObjectForFirestore({
    ...balances,
    lastUpdated: new Date().toISOString(),
  }), { merge: true });
};

export const cashService = {
  addManualTransaction,
  postReversal,
  reversalRef,
  getInitialBalance,
  setInitialBalance,
  getMonthlyBalances,
  setMonthlyBalances,
};
