import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebaseAdmin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({ testSecretKey: 'clave-simulada' }) }) }) }),
  }),
}));
const sentInvoices: Array<{ items: Array<{ quantity: number; product: { price: number } }> }> = [];
vi.mock('facturapi', () => ({
  default: class {
    customers = { create: async () => ({ id: 'cus_prueba' }) };
    invoices = {
      create: async (payload: (typeof sentInvoices)[number]) => {
        sentInvoices.push(payload);
        return { id: 'inv_prueba', status: 'valid' };
      },
    };
  },
}));

import { createSatInvoice, mapPaymentFormToSat } from '@/lib/server/facturapi';

describe('mapPaymentFormToSat', () => {
  it('mapea correctamente métodos de pago a claves c_FormaPago del SAT', () => {
    expect(mapPaymentFormToSat({ payments: [{ method: 'Efectivo' }] })).toBe('01');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Transferencia' }] })).toBe('03');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Transferencia/Contadora' }] })).toBe('03');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Tarjeta' }] })).toBe('04');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Tarjeta 6 MSI' }] })).toBe('04');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Tarjeta de Débito' }] })).toBe('28');
    expect(mapPaymentFormToSat({})).toBe('01');
  });
});

describe('createSatInvoice: el CFDI de una venta suma lo mismo que la venta', () => {
  const customer = { rfc: 'XAXX010101000', name: 'Público en general', email: 'cliente@ejemplo.mx', address: { zip: '34000' }, taxSystem: '616', cfdiUse: 'S01' };

  it('una cantidad menor a 1 no se factura como 1, con precio unitario guardado o sin él', async () => {
    const conPrecio = { itemName: 'Thinner (L)', quantity: 0.5, unitPrice: 100, totalPrice: 50, total: 50 };
    const soloTotal = { itemName: 'Thinner (L)', quantity: 0.5, total: 50 };
    sentInvoices.length = 0;
    for (const item of [conPrecio, soloTotal]) {
      const r = await createSatInvoice({ customer, ticket: { id: 'RNR-PRUEBA', items: [item], payments: [{ method: 'Efectivo', amount: 50 }], totalAmount: 50 } });
      expect(r.success).toBe(true);
    }
    const importes = sentInvoices.map((inv) => inv.items.reduce((s, l) => s + l.quantity * l.product.price, 0));
    expect(importes).toEqual([50, 50]);
  });
});
