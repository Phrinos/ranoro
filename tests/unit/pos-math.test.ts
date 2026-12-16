// Reglas puras del punto de venta (Corte 10): cobro con cambio, crédito del cliente, compras y existencias.
import { describe, expect, it } from 'vitest';
import { PosError } from '@/lib/pos/errors';
import { PAYMENT_METHODS } from '@/types';
import {
  customerKey,
  isWalkInCustomer,
  saleCreditState,
  saleTotals,
  salesKpis,
  settleSalePayments,
  summarizeCustomerCredit,
} from '@/lib/pos/sale-math';
import { dueDateKeyFromPicker, payableState, purchaseDateFromPicker, totalPayablePending } from '@/lib/pos/purchase-math';
import { aggregateQuantities, isLowStock, isOutOfStock } from '@/lib/pos/inventory-math';
import { saleCost, saleMetrics } from '@/lib/finance-metrics';
import { posFormSchema } from '@/schemas/pos-form-schema';
import { isOwnRetry } from '@/lib/pos/retry';

const code = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof PosError ? e.code : 'OTHER';
  }
};

describe('saleTotals: total = Σ cantidad × precio y el IVA se desglosa del total', () => {
  it('suma renglones redondeados y net + iva = total', () => {
    const t = saleTotals([{ quantity: 3, unitPrice: 33.33 }, { quantity: 1, unitPrice: 0.01 }]);
    expect(t.total).toBe(100);
    expect(t.subTotal + t.tax).toBeCloseTo(100, 10);
    expect(t.tax).toBe(13.79);
  });
});

describe('settleSalePayments (POS-10)', () => {
  it('el excedente del efectivo es cambio y se descuenta del efectivo', () => {
    const r = settleSalePayments([{ method: 'Efectivo', amount: 500 }], 320);
    expect(r.change).toBe(180);
    expect(r.cashReceived).toBe(500);
    expect(r.payments).toEqual([{ method: 'Efectivo', amount: 320 }]);
  });

  it('mixto: la tarjeta se aplica completa y el cambio sale del efectivo', () => {
    const r = settleSalePayments([{ method: 'Tarjeta', amount: 200, folio: 'A1' }, { method: 'Efectivo', amount: 200 }], 320);
    expect(r.change).toBe(80);
    expect(r.payments).toEqual([{ method: 'Tarjeta', amount: 200, folio: 'A1' }, { method: 'Efectivo', amount: 120 }]);
  });

  it('una tarjeta por encima del total no da cambio', () => {
    expect(code(() => settleSalePayments([{ method: 'Tarjeta', amount: 400, folio: 'A1' }], 320))).toBe('PAYMENT_MISMATCH');
  });

  it('faltante → PAYMENT_MISMATCH', () => {
    expect(code(() => settleSalePayments([{ method: 'Efectivo', amount: 300 }], 320))).toBe('PAYMENT_MISMATCH');
  });

  it('un centavo cuenta: ni falta ni sobra con tarjeta, y en efectivo es cambio', () => {
    expect(code(() => settleSalePayments([{ method: 'Efectivo', amount: 99.99 }], 100))).toBe('PAYMENT_MISMATCH');
    expect(code(() => settleSalePayments([{ method: 'Tarjeta', amount: 100.01, folio: 'A1' }], 100))).toBe('PAYMENT_MISMATCH');
    expect(code(() => settleSalePayments([{ method: 'Crédito', amount: 99.99 }], 100))).toBe('PAYMENT_MISMATCH');
    const r = settleSalePayments([{ method: 'Efectivo', amount: 100.01 }], 100);
    expect(r.change).toBe(0.01);
    expect(r.payments).toEqual([{ method: 'Efectivo', amount: 100 }]);
    expect(settleSalePayments([{ method: 'Tarjeta', amount: 100.1, folio: 'A1' }, { method: 'Efectivo', amount: 0.2 }], 100.3).change).toBe(0);
  });

  it('tarjeta sin folio, plazo retirado o importe negativo → INVALID', () => {
    expect(code(() => settleSalePayments([{ method: 'Tarjeta', amount: 320 }], 320))).toBe('INVALID');
    expect(code(() => settleSalePayments([{ method: 'Tarjeta 12 MSI', amount: 320, folio: 'X' }], 320))).toBe('INVALID');
    expect(code(() => settleSalePayments([{ method: 'Efectivo', amount: -1 }], 0))).toBe('INVALID');
  });

  it('lo que va a «Crédito» queda como creditAmount', () => {
    const r = settleSalePayments([{ method: 'Efectivo', amount: 100 }, { method: 'Crédito', amount: 520 }], 620);
    expect(r.creditAmount).toBe(520);
    expect(r.change).toBe(0);
  });

  it('PAYMENT_METHODS no ofrece 9 a 24 MSI (D25)', () => {
    expect(PAYMENT_METHODS.some((m) => /(9|12|18|24) MSI/.test(m))).toBe(false);
  });
});

describe('crédito del cliente (D19, POS-V04)', () => {
  const venta = { id: 'v1', status: 'Completado', customerName: 'Juan Pérez', customerPhone: '526181234567', saleDate: '2026-12-10T18:00:00.000Z', creditAmount: 620, creditPayments: [{ amount: 200 }, { amount: 100 }] };

  it('pendiente = crédito − abonos, con su estado', () => {
    expect(saleCreditState(venta)).toEqual({ credit: 620, paid: 300, pending: 320, status: 'Pagado Parcialmente' });
    expect(saleCreditState({ ...venta, creditPayments: [] }).status).toBe('Pendiente');
    expect(saleCreditState({ ...venta, creditPayments: [{ amount: 620 }] })).toMatchObject({ pending: 0, status: 'Pagado' });
    expect(saleCreditState({ ...venta, status: 'Cancelado' })).toMatchObject({ pending: 0, status: 'Cancelado' });
  });

  it('una venta vieja sin creditAmount toma sus pagos «Crédito»', () => {
    expect(saleCreditState({ payments: [{ method: 'Crédito', amount: 50 }, { method: 'Efectivo', amount: 10 }] }).credit).toBe(50);
    expect(saleCreditState({ payments: [{ method: 'Efectivo', amount: 10 }] }).status).toBeNull();
  });

  it('el saldo se agrupa por teléfono (10 dígitos) y si no, por nombre sin acentos', () => {
    expect(customerKey({ customerPhone: '+52 618 123 4567' })).toBe(customerKey({ customerPhone: '6181234567' }));
    expect(customerKey({ customerName: 'José  PÉREZ' })).toBe(customerKey({ customerName: 'jose perez' }));
    const resumen = summarizeCustomerCredit([
      venta,
      { ...venta, id: 'v2', saleDate: '2026-12-01T18:00:00.000Z', creditPayments: [] },
      { id: 'v3', customerName: 'Otro', creditAmount: 100, creditPayments: [{ amount: 100 }] },
    ]);
    expect(resumen).toHaveLength(1);
    expect(resumen[0].pending).toBe(940);
    expect(resumen[0].sales.map((s) => s.id)).toEqual(['v2', 'v1']);
  });

  it('«Cliente Mostrador» o vacío no es un cliente para crédito', () => {
    expect(isWalkInCustomer('  cliente   MOSTRADOR ')).toBe(true);
    expect(isWalkInCustomer('')).toBe(true);
    expect(isWalkInCustomer('Ana')).toBe(false);
  });
});

describe('posFormSchema aplica las mismas reglas que registerSale', () => {
  const base = { items: [{ inventoryItemId: 'i1', itemName: 'Pieza', quantity: 2, unitPrice: 50 }] };
  it('acepta efectivo con cambio y rechaza tarjeta de más', () => {
    expect(posFormSchema.safeParse({ ...base, payments: [{ method: 'Efectivo', amount: 150 }] }).success).toBe(true);
    expect(posFormSchema.safeParse({ ...base, payments: [{ method: 'Tarjeta', amount: 150, folio: 'X' }] }).success).toBe(false);
  });
  it('crédito sin nombre de cliente se rechaza', () => {
    const r = posFormSchema.safeParse({ ...base, customerName: 'Cliente Mostrador', payments: [{ method: 'Crédito', amount: 100 }] });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path.join('.'))).toContain('customerName');
  });
  it('el crédito sin nombre se avisa aunque también falte el folio de la tarjeta', () => {
    const r = posFormSchema.safeParse({ ...base, payments: [{ method: 'Tarjeta', amount: 40 }, { method: 'Crédito', amount: 60 }] });
    expect(r.error?.issues.map((i) => i.path.join('.'))).toEqual(expect.arrayContaining(['payments.0.folio', 'customerName']));
  });
  it('teléfono con lada y 10 dígitos', () => {
    expect(posFormSchema.safeParse({ ...base, customerPhone: '618 123 4567', payments: [{ method: 'Efectivo', amount: 100 }] }).success).toBe(true);
    expect(posFormSchema.safeParse({ ...base, customerPhone: '12345', payments: [{ method: 'Efectivo', amount: 100 }] }).success).toBe(false);
  });
});

describe('costo congelado de la venta (POS-20)', () => {
  it('con costBasis frozen no se recalcula con el costo de hoy, aunque sea 0', () => {
    const costs = new Map([['i1', 999]]);
    const venta = { totalAmount: 116, totalCost: 0, costBasis: 'frozen', items: [{ inventoryItemId: 'i1', quantity: 1, unitCost: 0 }] };
    expect(saleCost(venta, costs)).toBe(0);
    expect(saleMetrics(venta, costs).profit).toBe(100);
  });
  it('una venta vieja sin costo sigue usando el costo actual del inventario', () => {
    expect(saleCost({ items: [{ inventoryItemId: 'i1', quantity: 2 }] }, new Map([['i1', 30]]))).toBe(60);
  });

  it('KPIs de Ventas: la utilidad de una venta vieja usa el costo del inventario, también de un artículo archivado', () => {
    const vieja = { status: 'Completado', totalAmount: 232, payments: [{ method: 'Efectivo', amount: 232 }], items: [{ inventoryItemId: 'arch', quantity: 2, unitPrice: 116 }] };
    const nueva = { status: 'Completado', totalAmount: 116, totalCost: 40, costBasis: 'frozen', payments: [{ method: 'Efectivo', amount: 116 }], items: [{ inventoryItemId: 'i1', quantity: 1, unitCost: 40 }] };
    const cancelada = { status: 'Cancelado', totalAmount: 500, items: [] };
    const costs = new Map([['arch', 50], ['i1', 999]]);
    expect(salesKpis([vieja, nueva, cancelada], costs)).toEqual({ count: 2, total: 348, avg: 174, profit: 160 });
    expect(salesKpis([vieja], new Map()).profit).toBe(200);
  });
});

describe('compras y cuentas por pagar (POS-01, POS-06, FIN-V04)', () => {
  const now = new Date('2026-12-15T20:30:00.000Z'); // 14:30 en CDMX

  it('la fecha de compra es el día elegido con la hora actual; no futura', () => {
    expect(purchaseDateFromPicker('2026-12-15', now)).toBe('2026-12-15T20:30:00.000Z');
    expect(purchaseDateFromPicker('2026-12-10', now)).toBe('2026-12-10T20:30:00.000Z');
    expect(code(() => purchaseDateFromPicker('2026-12-16', now))).toBe('INVALID');
  });

  it('el vencimiento es obligatorio y no antes de la compra', () => {
    expect(dueDateKeyFromPicker('2027-01-14', '2026-12-15T20:30:00.000Z')).toBe('2027-01-14');
    expect(code(() => dueDateKeyFromPicker(null, '2026-12-15T20:30:00.000Z'))).toBe('INVALID');
    expect(code(() => dueDateKeyFromPicker('2026-12-14', '2026-12-15T20:30:00.000Z'))).toBe('INVALID');
  });

  it('pendiente = total − pagado; lee el esquema viejo (amount, pending) y marca vencidas', () => {
    expect(payableState({ totalAmount: 300, paidAmount: 100, dueDate: '2026-12-14' }, now)).toMatchObject({ pending: 200, status: 'Pagado Parcialmente', overdue: true });
    expect(payableState({ amount: 80, status: 'pending', dueDate: '2026-12-20' }, now)).toMatchObject({ pending: 80, status: 'Pendiente', overdue: false });
    expect(payableState({ totalAmount: 300, status: 'Cancelado' }, now).pending).toBe(0);
    expect(totalPayablePending([{ totalAmount: 300, paidAmount: 100 }, { amount: 80 }, { totalAmount: 50, paidAmount: 50 }], now)).toBe(280);
  });
});

describe('existencias (POS-11)', () => {
  it('sin stock es ≤ 0; un servicio nunca está sin stock', () => {
    expect(isOutOfStock({ stock: 0 })).toBe(true);
    expect(isOutOfStock({ stock: -2 })).toBe(true);
    expect(isOutOfStock({ stock: 0, isService: true })).toBe(false);
    expect(isLowStock({ stock: 3, lowStockThreshold: 5 })).toBe(true);
    expect(isLowStock({ stock: 0, lowStockThreshold: 5 })).toBe(false);
  });
  it('suma un artículo repetido en dos renglones', () => {
    expect(aggregateQuantities([{ id: 'a', quantity: 1 }, { id: 'a', quantity: 2.5 }, { id: 'b', quantity: 0 }])).toEqual({ a: 3.5 });
  });
});

describe('reintento de la misma petición (respuesta perdida)', () => {
  const now = new Date('2026-12-15T20:30:00.000Z');
  const closed = { byUid: 'u1', reason: 'Cliente se arrepintió', at: '2026-12-15T20:28:00.000Z' };

  it('mismo autor, mismo motivo y reciente: es propia', () => {
    expect(isOwnRetry(closed, 'u1', ' Cliente se arrepintió ', now)).toBe(true);
  });

  it('otro autor, otro motivo, sin fecha o de hace más de 10 minutos: no es propia', () => {
    expect(isOwnRetry(closed, 'u2', 'Cliente se arrepintió', now)).toBe(false);
    expect(isOwnRetry(closed, 'u1', 'Otro motivo', now)).toBe(false);
    expect(isOwnRetry({ ...closed, at: null }, 'u1', 'Cliente se arrepintió', now)).toBe(false);
    expect(isOwnRetry({ ...closed, at: '2026-12-15T20:15:00.000Z' }, 'u1', 'Cliente se arrepintió', now)).toBe(false);
  });
});
