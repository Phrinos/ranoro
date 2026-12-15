// src/lib/money.ts
// Sin imports a propósito: functions/src/shared/money.ts es una copia exacta (la vigila tests/unit/functions-shared.test.ts).
export const toNumber = (v: unknown, fallback = 0) => {
  if (v === null || v === undefined || v === '') return fallback;
  const n = typeof v === 'bigint' ? Number(v) : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export const IVA_RATE = 0.16; // fijo MXN 16%

export const round2 = (v: number): number => {
  if (!Number.isFinite(v)) return 0;
  return Math.round((v + Number.EPSILON) * 100) / 100;
};

/** Desglosa un importe con IVA incluido: `net + iva === gross` siempre (el IVA absorbe el redondeo). */
export const splitIva = (gross: number): { net: number; iva: number } => {
  const g = round2(gross);
  const net = round2(g / (1 + IVA_RATE));
  return { net, iva: round2(g - net) };
};

const MXN = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export const formatMXN = (v: unknown) => MXN.format(toNumber(v, 0));
