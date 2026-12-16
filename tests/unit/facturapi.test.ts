// Del ticket al CFDI (src/lib/server/facturapi.ts): forma de pago, crédito, conceptos que suman el total, clave de
// idempotencia, recuperación tras un 409 y cliente de Facturapi sin modo simulado. Facturapi y Firestore van simulados.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const sat = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
  sendByEmail: vi.fn(),
  cancel: vi.fn(),
  retrieve: vi.fn(),
  keys: [] as string[],
  billing: null as Record<string, unknown> | null,
}));

vi.mock('facturapi', () => {
  class FacturapiError extends Error {
    status: number;
    code?: string;
    constructor(options: { message: string; status: number; code?: string }) {
      super(options.message);
      this.status = options.status;
      this.code = options.code;
    }
  }
  class Facturapi {
    invoices = { create: sat.create, list: sat.list, sendByEmail: sat.sendByEmail, cancel: sat.cancel, retrieve: sat.retrieve };
    constructor(key: string) {
      sat.keys.push(key);
    }
  }
  return { default: Facturapi, FacturapiError };
});

vi.mock('@/lib/firebaseAdmin', () => ({
  getAdminDb: () => ({
    doc: () => ({
      get: async () => ({ exists: sat.billing !== null, get: (k: string) => sat.billing?.[k] }),
    }),
  }),
}));

import Facturapi, { FacturapiError } from 'facturapi';
import {
  buildInvoiceLines,
  getFacturapiClient,
  idempotencyKeyFor,
  keyModeOf,
  paymentFormForTicket,
  planInvoice,
  stampInvoice,
  ticketHasStoreCredit,
} from '@/lib/server/facturapi';
import type { BillingCustomer } from '@/lib/billing/customer-schema';

const customer: BillingCustomer = {
  rfc: 'PEÑA800101AB1',
  name: 'JUAN PEÑA',
  email: 'cliente@ejemplo.mx',
  address: { zip: '34000' },
  taxSystem: '612',
  cfdiUse: 'G03',
};

describe('forma de pago del CFDI (SEC-V02)', () => {
  it('usa el método con mayor importe, contando el anticipo como un pago más', () => {
    expect(paymentFormForTicket({ payments: [{ method: 'Efectivo', amount: 1000 }, { method: 'Transferencia', amount: 3000 }] })).toBe('03');
    expect(paymentFormForTicket({ payments: [{ method: 'Tarjeta 6 MSI', amount: 600 }, { method: 'Efectivo', amount: 400 }] })).toBe('04');
    expect(paymentFormForTicket({ payments: [{ method: 'Tarjeta de Débito', amount: 500 }] })).toBe('28');
    expect(paymentFormForTicket({ payments: [{ paymentMethod: 'Cheque', amount: 10 }] })).toBe('02');
  });

  it('suma varios pagos del mismo método antes de comparar', () => {
    const ticket = { payments: [{ method: 'Efectivo', amount: 300 }, { method: 'Efectivo', amount: 300 }, { method: 'Tarjeta', amount: 500 }] };
    expect(paymentFormForTicket(ticket)).toBe('01');
  });

  it('sin pagos usa el método del ticket y, si no hay, efectivo', () => {
    expect(paymentFormForTicket({ paymentMethod: 'Transferencia' })).toBe('03');
    expect(paymentFormForTicket({})).toBe('01');
  });
});

describe('crédito del taller (D19, BILL-09)', () => {
  it('detecta crédito en cualquier pago, no solo en el primero', () => {
    expect(ticketHasStoreCredit({ payments: [{ method: 'Efectivo', amount: 50 }, { method: 'Crédito', amount: 50 }] }, 'serviceRecords')).toBe(true);
    expect(ticketHasStoreCredit({ paymentMethod: 'credito' }, 'serviceRecords')).toBe(true);
    expect(ticketHasStoreCredit({ creditAmount: 70, payments: [{ method: 'Efectivo', amount: 30 }] }, 'sales')).toBe(true);
  });

  it('la tarjeta de crédito no es crédito del taller', () => {
    expect(ticketHasStoreCredit({ payments: [{ method: 'Tarjeta de crédito', amount: 100 }] }, 'sales')).toBe(false);
  });

  it('un ticket con crédito no se planea', () => {
    const plan = planInvoice({ payments: [{ method: 'Crédito', amount: 100 }], totalCost: 100, serviceItems: [{ name: 'Pintura', sellingPrice: 100 }] }, 'serviceRecords');
    expect(plan).toMatchObject({ ok: false, code: 'CREDIT' });
  });
});

describe('conceptos del CFDI (BILL-08, PIVOT-36)', () => {
  it('orden de carrocería: trabajo y pieza en la descripción, clave 78181501 y E48', () => {
    const lines = buildInvoiceLines(
      { serviceLine: 'bodywork', serviceItems: [{ name: 'Reparación y pintura', itemName: 'Cofre', sellingPrice: 2000 }, { name: 'Pulido', itemName: 'pulido', sellingPrice: 500 }] },
      'serviceRecords'
    );
    expect(lines).toEqual([
      { description: 'Reparación y pintura — Cofre', quantity: 1, price: 2000, productKey: '78181501', unitKey: 'E48' },
      { description: 'Pulido', quantity: 1, price: 500, productKey: '78181501', unitKey: 'E48' },
    ]);
  });

  it('orden de mecánica (legado): clave 78181500 y precio legacy en `price`', () => {
    const lines = buildInvoiceLines({ serviceItems: [{ name: 'Afinación', price: 1200 }, { name: 'Cortesía', sellingPrice: 0 }] }, 'serviceRecords');
    expect(lines).toEqual([{ description: 'Afinación', quantity: 1, price: 1200, productKey: '78181500', unitKey: 'E48' }]);
  });

  it('venta: cantidad real si el precio cabe en centavos; si no, un concepto con el importe de la línea', () => {
    const lines = buildInvoiceLines(
      { items: [{ itemName: 'Lija 320', quantity: 3, unitPrice: 10, total: 30 }, { itemName: 'Thinner (L)', quantity: 0.5, total: 50 }, { itemName: 'Masilla', quantity: 3, total: 100 }] },
      'sales'
    );
    expect(lines.map((l) => [l.description, l.quantity, l.price, l.productKey, l.unitKey])).toEqual([
      ['Lija 320', 3, 10, '01010101', 'H87'],
      ['Thinner (L) (0.5)', 1, 50, '01010101', 'H87'],
      ['Masilla (3)', 1, 100, '01010101', 'H87'],
    ]);
  });

  it('el plan exige que los conceptos sumen el total del ticket', () => {
    const ok = planInvoice({ totalAmount: 130, items: [{ itemName: 'Lija', quantity: 3, unitPrice: 10, total: 30 }, { itemName: 'Masilla', quantity: 3, total: 100 }], payments: [{ method: 'Efectivo', amount: 130 }] }, 'sales');
    expect(ok).toMatchObject({ ok: true, total: 130, paymentForm: '01' });
    const mismatch = planInvoice({ totalCost: 2600, serviceItems: [{ name: 'Pintura', sellingPrice: 2500 }] }, 'serviceRecords');
    expect(mismatch).toMatchObject({ ok: false, code: 'TOTAL_MISMATCH' });
    expect(planInvoice({ totalCost: 0, serviceItems: [] }, 'serviceRecords')).toMatchObject({ ok: false, code: 'NO_LINES' });
  });
});

describe('clave de idempotencia (BILL-13, SEC-02)', () => {
  it('es fija por ticket y solo cambia tras un CFDI cancelado', () => {
    expect(idempotencyKeyFor('serviceRecords', 'abc', 0)).toBe('ranoro-orden-abc-0');
    expect(idempotencyKeyFor('sales', 'abc', 2)).toBe('ranoro-venta-abc-2');
    expect(idempotencyKeyFor('sales', 'x'.repeat(40), 0).length).toBeLessThanOrEqual(100);
  });
});

describe('cliente de Facturapi sin modo simulado (SEC-01, WEB-V05, BILL-V01)', () => {
  beforeEach(() => {
    sat.keys.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sin llave no hay cliente', async () => {
    sat.billing = null;
    expect(await getFacturapiClient()).toEqual({ ok: false, reason: 'not_configured' });
    sat.billing = { liveSecretKey: 'no-es-llave', testSecretKey: 'sk_test_abcdefghij' };
    expect(await getFacturapiClient()).toEqual({ ok: false, reason: 'not_configured' });
    expect(sat.keys).toEqual([]);
  });

  it('una llave de pruebas no sirve en producción y la vieja testSecretKey nunca es respaldo', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '');
    sat.billing = { liveSecretKey: 'sk_test_abcdefghij' };
    expect(await getFacturapiClient()).toEqual({ ok: false, reason: 'test_key_blocked' });
    sat.billing = { liveSecretKey: 'sk_live_abcdefghij' };
    expect(await getFacturapiClient()).toMatchObject({ ok: true, mode: 'live' });
    expect(sat.keys).toEqual(['sk_live_abcdefghij']);
  });

  it('fuera de producción acepta la llave de pruebas', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    sat.billing = { liveSecretKey: 'sk_test_abcdefghij' };
    expect(await getFacturapiClient()).toMatchObject({ ok: true, mode: 'test' });
  });

  it('reconoce el modo por el prefijo', () => {
    expect(keyModeOf(' sk_live_12345678 ')).toBe('live');
    expect(keyModeOf('sk_test_12345678')).toBe('test');
    expect(keyModeOf('sk_live_')).toBeNull();
    expect(keyModeOf(undefined)).toBeNull();
  });
});

describe('stampInvoice', () => {
  const lines = [{ description: 'Reparación y pintura — Cofre', quantity: 1, price: 2000, productKey: '78181501', unitKey: 'E48' }];
  const params = () => ({
    client: new Facturapi('sk_live_abcdefghij'),
    customer,
    lines,
    paymentForm: '03',
    externalId: 'serviceRecords/abc',
    idempotencyKey: 'ranoro-orden-abc-0',
  });
  const created = { id: 'inv_1', uuid: 'UUID-1', status: 'valid', cancellation_status: 'none', total: 2000, livemode: true, idempotency_key: 'ranoro-orden-abc-0', external_id: 'serviceRecords/abc' };

  beforeEach(() => {
    sat.create.mockReset();
    sat.list.mockReset();
  });

  it('manda receptor en línea, PUE, IVA incluido, external_id e idempotency_key', async () => {
    sat.create.mockResolvedValue(created);
    const r = await stampInvoice(params());
    expect(r).toMatchObject({ ok: true, recovered: false, invoice: { id: 'inv_1', livemode: true, total: 2000 } });
    const body = sat.create.mock.calls[0][0];
    expect(body).toMatchObject({
      type: 'I',
      customer: { legal_name: 'JUAN PEÑA', tax_id: 'PEÑA800101AB1', tax_system: '612', email: 'cliente@ejemplo.mx', address: { zip: '34000' } },
      use: 'G03',
      payment_form: '03',
      payment_method: 'PUE',
      external_id: 'serviceRecords/abc',
      idempotency_key: 'ranoro-orden-abc-0',
    });
    expect(body.items[0]).toEqual({
      quantity: 1,
      product: { description: 'Reparación y pintura — Cofre', product_key: '78181501', unit_key: 'E48', price: 2000, tax_included: true, taxes: [{ type: 'IVA', rate: 0.16 }] },
    });
  });

  it('un 409 recupera la factura que ya existe con esa clave, sin emitir otra', async () => {
    sat.create.mockRejectedValue(new FacturapiError({ message: 'in use', status: 409, code: 'idempotency_key_in_use' } as never));
    sat.list.mockResolvedValue({
      data: [
        { ...created, id: 'inv_cancelada', status: 'canceled' },
        { ...created, id: 'inv_otra_clave', idempotency_key: 'otra' },
        { ...created, id: 'inv_1' },
      ],
    });
    const r = await stampInvoice(params());
    expect(r).toMatchObject({ ok: true, recovered: true, invoice: { id: 'inv_1' } });
    expect(sat.list).toHaveBeenCalledWith({ external_id: 'serviceRecords/abc', limit: 20 });
    expect(sat.create).toHaveBeenCalledTimes(1);
  });

  it('un 409 sin factura visible responde «en proceso»', async () => {
    sat.create.mockRejectedValue(new FacturapiError({ message: 'in use', status: 409 } as never));
    sat.list.mockResolvedValue({ data: [] });
    expect(await stampInvoice(params())).toMatchObject({ ok: false, code: 'IN_PROGRESS' });
  });

  it('un 400 devuelve el mensaje de validación; un 500 uno genérico; sin respuesta, timeout', async () => {
    sat.create.mockRejectedValueOnce(new FacturapiError({ message: 'El RFC no está en la lista del SAT', status: 400 } as never));
    expect(await stampInvoice(params())).toEqual({ ok: false, code: 'REJECTED', message: 'El RFC no está en la lista del SAT' });
    sat.create.mockRejectedValueOnce(new FacturapiError({ message: 'boom', status: 502 } as never));
    expect(await stampInvoice(params())).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
    for (const status of [401, 402, 403, 429]) {
      sat.create.mockRejectedValueOnce(new FacturapiError({ message: 'cuenta del taller', status } as never));
      const r = await stampInvoice(params());
      expect(r).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
      expect(JSON.stringify(r)).not.toContain('cuenta del taller');
    }
    sat.create.mockReturnValueOnce(new Promise(() => {}));
    expect(await stampInvoice({ ...params(), timeoutMs: 10 })).toMatchObject({ ok: false, code: 'TIMEOUT' });
  });

  it('un 400 del emisor (su configuración fiscal) no llega textual al público; el de un dato del receptor sí', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sat.create.mockRejectedValueOnce(new FacturapiError({ message: 'La organización RANORO SA no tiene certificado CSD vigente', status: 400 } as never));
    const issuer = await stampInvoice(params());
    expect(issuer).toMatchObject({ ok: false, code: 'REJECTED' });
    expect(JSON.stringify(issuer)).not.toMatch(/organizaci|CSD|RANORO/);
    expect(log).toHaveBeenCalledWith('[facturapi] rechazo que no es del receptor:', 400, expect.stringContaining('CSD'));
    // Citan un campo del receptor (RFC, legal_name) pero hablan del emisor: tampoco llegan textuales.
    for (const message of ['El RFC del emisor no se encuentra en la LCO del SAT', 'The organization legal_name is required']) {
      sat.create.mockRejectedValueOnce(new FacturapiError({ message, status: 400 } as never));
      const leaked = await stampInvoice(params());
      expect(leaked).toMatchObject({ ok: false, code: 'REJECTED' });
      expect(JSON.stringify(leaked)).not.toMatch(/emisor|organization|LCO/);
    }
    for (const message of ['El código postal 99999 no existe', 'tax_system 601 no es válido para el RFC', 'El régimen fiscal no corresponde']) {
      sat.create.mockRejectedValueOnce(new FacturapiError({ message, status: 422 } as never));
      expect(await stampInvoice(params())).toEqual({ ok: false, code: 'REJECTED', message });
    }
    log.mockRestore();
  });
});
