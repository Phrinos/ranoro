// Reglas puras de la facturación: plazo para facturar, normalización de datos fiscales con la Ñ, matriz régimen/uso
// del SAT, IP confiable y la ventana del límite compartido.
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { INVOICE_MESSAGES, invoicingDateOf, invoicingWindowError } from '@/lib/billing/policy';
import { billingCustomerSchema, normalizeFiscalText, normalizeRfc } from '@/lib/billing/customer-schema';
import { CFDI_USES, TAX_REGIMES, cfdiUsesForRegime, detectarTipoPersona, isCfdiUseAllowed, regimeAllowsPersona, taxRegimeLabels } from '@/lib/sat-catalogs';
import { TRUSTED_PROXY_HOPS, clientIpFromForwardedFor } from '@/lib/client-ip';
import { applyWindow } from '@/lib/server/shared-rate-limit';

const HOUR = 3_600_000;

describe('plazo para facturar (BILL-25)', () => {
  const now = new Date('2026-12-15T18:00:00.000Z'); // 12:00 CDMX

  it('48 h desde la entrega, dentro del mismo mes de CDMX', () => {
    expect(invoicingWindowError(new Date(now.getTime() - 47 * HOUR), now)).toBeNull();
    expect(invoicingWindowError(new Date(now.getTime() - 49 * HOUR), now)).toBe(INVOICE_MESSAGES.expired);
    const dec1 = new Date('2026-12-01T15:00:00.000Z'); // 09:00 CDMX del 1 de diciembre
    expect(invoicingWindowError(new Date('2026-11-30T20:00:00.000Z'), dec1)).toBe(INVOICE_MESSAGES.otherMonth);
  });

  it('el último día del mes cierra a las 20:00 de CDMX', () => {
    const delivered = new Date('2026-12-31T15:00:00.000Z');
    expect(invoicingWindowError(delivered, new Date('2027-01-01T01:59:00.000Z'))).toBeNull(); // 19:59 CDMX
    expect(invoicingWindowError(delivered, new Date('2027-01-01T02:00:00.000Z'))).toBe(INVOICE_MESSAGES.endOfMonthClosed);
  });

  it('sin fecha legible falla cerrado', () => {
    expect(invoicingWindowError(null, now)).toBe(INVOICE_MESSAGES.noDate);
    expect(invoicingDateOf({}, 'serviceRecords')).toBeNull();
    expect(invoicingDateOf({ deliveryDateTime: 'no-es-fecha' }, 'serviceRecords')).toBeNull();
  });

  it('la orden cuenta desde la entrega; la venta desde su fecha o su creación', () => {
    expect(invoicingDateOf({ deliveryDateTime: '2026-12-14T10:00:00.000Z', createdAt: '2026-12-01T00:00:00.000Z' }, 'serviceRecords')?.toISOString()).toBe('2026-12-14T10:00:00.000Z');
    expect(invoicingDateOf({ createdAt: '2026-12-14T10:00:00.000Z' }, 'sales')?.toISOString()).toBe('2026-12-14T10:00:00.000Z');
  });
});

describe('normalización fiscal (BILL-10)', () => {
  it('conserva la Ñ en NFC y quita acentos y diéresis', () => {
    const nfd = 'Peña'.normalize('NFD');
    expect(normalizeFiscalText(nfd)).toBe('PEÑA');
    expect(normalizeFiscalText(nfd)).toHaveLength(4);
    expect(normalizeFiscalText('  José   Güemes  Muñoz ')).toBe('JOSE GUEMES MUÑOZ');
    expect(normalizeRfc(' peña-800101 ab1 ')).toBe('PEÑA800101AB1');
  });

  it('el esquema devuelve los datos normalizados y valida persona, régimen y uso', () => {
    const ok = billingCustomerSchema.safeParse({
      rfc: 'peña800101ab1',
      name: 'juan peña',
      email: ' Juan@Ejemplo.MX ',
      address: { zip: ' 34000 ' },
      taxSystem: '612',
      cfdiUse: 'G03',
    });
    expect(ok.success && ok.data).toEqual({ rfc: 'PEÑA800101AB1', name: 'JUAN PEÑA', email: 'juan@ejemplo.mx', address: { zip: '34000' }, taxSystem: '612', cfdiUse: 'G03' });

    const moralWithFisica = billingCustomerSchema.safeParse({ rfc: 'ABC010101AB1', name: 'ACME', email: 'a@b.mx', address: { zip: '34000' }, taxSystem: '612', cfdiUse: 'G03' });
    expect(moralWithFisica.success).toBe(false);
    const useNotAllowed = billingCustomerSchema.safeParse({ rfc: 'PEÑA800101AB1', name: 'JUAN', email: 'a@b.mx', address: { zip: '34000' }, taxSystem: '605', cfdiUse: 'G03' });
    expect(useNotAllowed.success).toBe(false);
  });
});

describe('catálogos del SAT (catCFDI 4.0)', () => {
  it('19 regímenes vigentes, sin 628, 629 ni 630', () => {
    expect(TAX_REGIMES).toHaveLength(19);
    for (const code of ['628', '629', '630']) expect(taxRegimeLabels[code]).toBeUndefined();
    expect(regimeAllowsPersona('622', 'fisica')).toBe(false);
    expect(regimeAllowsPersona('622', 'moral')).toBe(true);
    expect(regimeAllowsPersona('626', 'fisica')).toBe(true);
    expect(regimeAllowsPersona('626', 'moral')).toBe(true);
  });

  it('el uso del CFDI depende del régimen', () => {
    expect(isCfdiUseAllowed('G03', '612')).toBe(true);
    expect(isCfdiUseAllowed('G03', '605')).toBe(false);
    expect(isCfdiUseAllowed('S01', '605')).toBe(true);
    expect(isCfdiUseAllowed('D01', '612')).toBe(false);
    expect(cfdiUsesForRegime('605').map((u) => u.code)).toEqual(['S01']);
    expect(CFDI_USES.every((u) => cfdiUsesForRegime('601').includes(u))).toBe(true);
  });

  it('el tipo de persona sale del RFC (12 moral, 13 física)', () => {
    expect(detectarTipoPersona('PEÑA800101AB1')).toBe('fisica');
    expect(detectarTipoPersona('ABC010101AB1')).toBe('moral');
    expect(detectarTipoPersona('X')).toBe('invalido');
  });
});

describe('IP confiable (C1V-SEC-RL-01)', () => {
  it('toma la entrada que agrega el balanceador antes de su propia IP', () => {
    expect(TRUSTED_PROXY_HOPS).toBe(1);
    expect(clientIpFromForwardedFor('1.1.1.1, 2.2.2.2, 35.191.0.1')).toBe('2.2.2.2');
    expect(clientIpFromForwardedFor('9.9.9.9, 35.191.0.1')).toBe('9.9.9.9');
    expect(clientIpFromForwardedFor('127.0.0.1')).toBe('127.0.0.1');
    expect(clientIpFromForwardedFor('')).toBeNull();
    expect(clientIpFromForwardedFor(null)).toBeNull();
  });
});

describe('ventana del límite compartido', () => {
  const limit = { windowMs: 60_000, max: 2 };
  it('cuenta hasta el máximo y reinicia al vencer la ventana', () => {
    const a = applyWindow(null, 1_000, limit);
    expect(a).toEqual({ allowed: true, next: { count: 1, windowStart: 1_000 } });
    const b = applyWindow(a.next, 2_000, limit);
    expect(b).toEqual({ allowed: true, next: { count: 2, windowStart: 1_000 } });
    expect(applyWindow(b.next, 3_000, limit).allowed).toBe(false);
    expect(applyWindow(b.next, 61_000, limit)).toEqual({ allowed: true, next: { count: 1, windowStart: 61_000 } });
  });

  it('un contador corrupto o del futuro se reinicia', () => {
    expect(applyWindow({ count: Number.NaN, windowStart: 0 }, 5_000, limit).allowed).toBe(true);
    expect(applyWindow({ count: 99, windowStart: 9_999_999 }, 5_000, limit).allowed).toBe(true);
  });
});

describe('costo del esquema del receptor (portal público)', () => {
  it('rechaza cadenas enormes sin normalizarlas', () => {
    const big = 'Ñ'.repeat(1_500_000);
    const t0 = performance.now();
    const r = billingCustomerSchema.safeParse({ rfc: big, name: big, email: big, address: { zip: big }, taxSystem: big, cfdiUse: big });
    expect(r.success).toBe(false);
    expect(performance.now() - t0).toBeLessThan(100);
  });
});
