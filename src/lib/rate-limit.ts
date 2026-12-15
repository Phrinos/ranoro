// Límite ligero en memoria por instancia (App Hosting corre hasta 2): frena el abuso de un enlace público sin una
// colección extra. No es una cuota exacta; un reinicio de la instancia la vacía.

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  /** Tope de llaves en memoria; al llenarse se descartan las vencidas y, si no alcanza, la más vieja. */
  maxKeys?: number;
}

export function createRateLimiter({ windowMs, max, maxKeys = 5_000 }: RateLimiterOptions) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return function allow(key: string, now: number = Date.now()): boolean {
    const bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      if (buckets.size >= maxKeys) {
        for (const [k, b] of buckets) if (now >= b.resetAt) buckets.delete(k);
        // Llenar la memoria con llaves inventadas no debe dejar fuera a un cliente real: sale la más vieja.
        if (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value as string);
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (bucket.count >= max) return false;
    bucket.count += 1;
    return true;
  };
}
