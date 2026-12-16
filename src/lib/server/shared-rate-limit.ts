// src/lib/server/shared-rate-limit.ts
// Límite de intentos COMPARTIDO entre instancias de App Hosting (C1V-SEC-RL-01): un contador por llave y ventana en
// Firestore, escrito solo con Admin SDK (`rateLimits` no tiene regla: la cierra el deny-by-default). El límite en
// memoria de src/lib/rate-limit.ts sigue delante para no escribir en Firestore por cada martillazo.
// La IP nunca se guarda: el id del documento es el hash de la llave con una sal que cambia cada día (CDMX).
import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { mxDayKey } from '@/lib/date-mx';

export const RATE_LIMITS_COLLECTION = 'rateLimits';

export interface SharedLimit {
  /** Prefijo del documento: separa un límite de otro (p. ej. 'facturar-ip'). */
  scope: string;
  windowMs: number;
  max: number;
}

export interface WindowState {
  count: number;
  windowStart: number;
}

/** La ventana fija: cuenta el intento si cabe. Pura, para probarla sin Firestore. */
export function applyWindow(
  prev: WindowState | null | undefined,
  nowMs: number,
  limit: Pick<SharedLimit, 'windowMs' | 'max'>
): { allowed: boolean; next: WindowState } {
  const valid =
    prev && Number.isFinite(prev.count) && Number.isFinite(prev.windowStart) && prev.windowStart <= nowMs;
  if (!valid || nowMs - prev.windowStart >= limit.windowMs) {
    return { allowed: true, next: { count: 1, windowStart: nowMs } };
  }
  if (prev.count >= limit.max) return { allowed: false, next: prev };
  return { allowed: true, next: { count: prev.count + 1, windowStart: prev.windowStart } };
}

let saltCache: { dayKey: string; salt: string } | null = null;

/** Sal del día: se crea una vez (la primera instancia que la pida) y todas usan la misma. */
async function daySalt(db: Firestore, dayKey: string): Promise<string> {
  if (saltCache?.dayKey === dayKey) return saltCache.salt;
  const ref = db.collection(RATE_LIMITS_COLLECTION).doc(`salt-${dayKey}`);
  const salt = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.get('salt');
    if (typeof existing === 'string' && existing) return existing;
    const fresh = randomBytes(16).toString('hex');
    tx.set(ref, { salt: fresh, expireAt: Timestamp.fromMillis(Date.now() + 2 * 86_400_000) });
    return fresh;
  });
  saltCache = { dayKey, salt };
  return salt;
}

export function rateLimitDocId(scope: string, salt: string, key: string): string {
  return `${scope}-${createHash('sha256').update(`${salt}|${scope}|${key}`).digest('hex').slice(0, 32)}`;
}

/**
 * Cuenta un intento de `key` contra el límite compartido. true = puede seguir. Si Firestore falla, deja pasar y lo
 * registra: el límite en memoria de cada instancia sigue activo y una caída de Firestore no debe tumbar el portal.
 */
export async function consumeSharedLimit(
  db: Firestore,
  limit: SharedLimit,
  key: string,
  now: Date = new Date()
): Promise<boolean> {
  try {
    const salt = await daySalt(db, mxDayKey(now));
    const ref = db.collection(RATE_LIMITS_COLLECTION).doc(rateLimitDocId(limit.scope, salt, key));
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const prev = snap.exists ? { count: Number(snap.get('count')), windowStart: Number(snap.get('windowStart')) } : null;
      const { allowed, next } = applyWindow(prev, now.getTime(), limit);
      if (!allowed) return false;
      tx.set(ref, {
        scope: limit.scope,
        ...next,
        // Para la política TTL de Firestore sobre `rateLimits.expireAt` (runbook del Corte 20).
        expireAt: Timestamp.fromMillis(next.windowStart + limit.windowMs + 86_400_000),
      });
      return true;
    });
  } catch (error) {
    console.error(`[rate-limit] ${limit.scope}: no se pudo contar el intento:`, error instanceof Error ? error.message : String(error));
    return true;
  }
}
