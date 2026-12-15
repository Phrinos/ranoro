// Guarda D19 del portal /facturar: una venta con parte a crédito no se busca ni se timbra en línea, y nunca llega a
// Facturapi. Firestore de Admin y Facturapi van simulados en memoria.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

const satCalls: unknown[] = [];
vi.mock('@/lib/server/facturapi', () => ({
  createSatInvoice: async (payload: unknown) => {
    satCalls.push(payload);
    return { success: true, invoiceId: 'inv_prueba', status: 'valid' };
  },
}));

type Doc = Record<string, unknown>;
let store: Record<string, Record<string, Doc>> = {};
const snapOf = (coll: string, id: string) => {
  const data = store[coll]?.[id];
  return { exists: !!data, id, data: () => data, get: (k: string) => data?.[k] };
};
const refOf = (coll: string, id: string) => ({
  id,
  get: async () => snapOf(coll, id),
  update: async (patch: Doc) => {
    Object.assign(store[coll][id], patch);
  },
});
vi.mock('@/lib/firebaseAdmin', () => ({
  getAdminDb: () => ({
    collection: (coll: string) => ({
      doc: (id: string) => refOf(coll, id),
      where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) }),
    }),
    runTransaction: async (fn: (tx: unknown) => unknown) =>
      fn({ get: async (ref: { get: () => Promise<unknown> }) => ref.get(), update: () => {} }),
  }),
}));

import { createInvoiceAction, findTicketAction } from '@/app/(public)/facturar/actions';
import type { BillingFormValues } from '@/app/(public)/facturar/components/billing-schema';

const CREDIT_SALE_ERROR = 'Las ventas a crédito no se facturan en línea. Solicita tu factura directamente en el taller.';
const NOW = new Date('2026-12-15T18:00:00.000Z'); // 12:00 en CDMX, lejos del cierre de mes
const customer = {
  rfc: 'XAXX010101000',
  name: 'Público en general',
  email: 'cliente@ejemplo.mx',
  address: { zip: '34000' },
  taxSystem: '616',
  cfdiUse: 'S01',
} as unknown as BillingFormValues;
const base = {
  saleDate: NOW.toISOString(),
  status: 'Completado',
  totalAmount: 100,
  items: [{ itemName: 'Lija 320', quantity: 1, unitPrice: 100, total: 100 }],
};

describe('portal /facturar: ventas a crédito (D19)', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  beforeEach(() => {
    satCalls.length = 0;
  });

  const creditSales: Array<[string, Doc]> = [
    ['nueva con parte a crédito', { ...base, payments: [{ method: 'Efectivo', amount: 30 }, { method: 'Crédito', amount: 70 }], creditAmount: 70, creditStatus: 'Pendiente' }],
    ['vieja sin creditAmount', { ...base, payments: [{ method: 'Crédito', amount: 100 }] }],
    ['a crédito ya liquidada', { ...base, payments: [{ method: 'Crédito', amount: 100 }], creditAmount: 100, creditStatus: 'Pagado', creditPayments: [{ amount: 100 }] }],
  ];

  it.each(creditSales)('%s: ni se encuentra ni se timbra, y no llama a Facturapi', async (_label, sale) => {
    store = { serviceRecords: {}, sales: { 'RNR-CRED1': { ...sale } }, publicServices: {} };
    expect(await findTicketAction('RNR-CRED1', 100)).toEqual({ success: false, error: CREDIT_SALE_ERROR });
    expect(await createInvoiceAction(customer, { id: 'RNR-CRED1' })).toEqual({ success: false, error: CREDIT_SALE_ERROR });
    expect(satCalls).toHaveLength(0);
    expect(store.sales['RNR-CRED1'].invoiceId).toBeUndefined();
  });

  it('control: una venta de contado sí se encuentra y se timbra una vez', async () => {
    store = { serviceRecords: {}, sales: { 'RNR-CONT1': { ...base, payments: [{ method: 'Efectivo', amount: 100 }] } }, publicServices: {} };
    expect(await findTicketAction('RNR-CONT1', 100)).toMatchObject({ success: true });
    expect(await createInvoiceAction(customer, { id: 'RNR-CONT1' })).toMatchObject({ success: true, invoiceId: 'inv_prueba' });
    expect(satCalls).toHaveLength(1);
    expect(store.sales['RNR-CONT1'].invoiceId).toBe('inv_prueba');
  });
});
