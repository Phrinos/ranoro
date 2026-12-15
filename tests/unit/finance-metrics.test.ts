import { describe, expect, it } from 'vitest';
import {
  classifyCashTx,
  commissionRate,
  expenseFrequency,
  monthlyEquivalent,
  monthlyPayroll,
  moneyChannel,
  paymentsCommission,
  purchaseAmounts,
  retainedDepositMetrics,
  retainedDepositOf,
  saleCost,
  saleMetrics,
  serviceMetrics,
  serviceRevenue,
} from '@/lib/finance-metrics';
import { round2, splitIva } from '@/lib/money';

describe('comisiones de terminal', () => {
  it.each([
    ['Tarjeta', 0.0406],
    ['Tarjeta 3 MSI', 0.09512],
    ['Tarjeta MSI', 0.09512],
    ['Tarjeta 6 MSI', 0.12992],
    ['Efectivo', 0],
    ['Transferencia', 0],
    [undefined, 0],
    // D25: ya no hay plazos de 9 a 24 MSI, no cobran comisión en el sistema
    ['Tarjeta 9 MSI', 0],
    ['Tarjeta 12 MSI', 0],
    ['Tarjeta 18 MSI', 0],
    ['Tarjeta 24 MSI', 0],
  ])('commissionRate(%s) = %s', (m, rate) => {
    expect(commissionRate(m)).toBe(rate);
  });

  it('se redondea la comisión de CADA pago y luego se suma (igual que los escritores de caja)', () => {
    // 33.33 × 4.06 % = 1.3532 -> 1.35 por pago; dos pagos = 2.70 (y no round2(66.66 × 4.06 %) = 2.71)
    expect(paymentsCommission([{ method: 'Tarjeta', amount: 33.33 }, { method: 'Tarjeta', amount: 33.33 }])).toBe(2.7);
  });

  it('solo cobra comisión en los pagos con tarjeta de un pago mixto', () => {
    expect(paymentsCommission([{ method: 'Efectivo', amount: 580 }, { method: 'Tarjeta', amount: 580 }])).toBe(23.55);
  });

  it.each([[undefined], [null], [[]], ['x']])('paymentsCommission(%j) = 0', (v) => {
    expect(paymentsCommission(v as never)).toBe(0);
  });
});

describe('moneyChannel', () => {
  it.each([
    ['Efectivo', 'cash'],
    ['Tarjeta', 'card'],
    ['Tarjeta 6 MSI', 'card'],
    ['TARJETA', 'card'],
    ['Transferencia', 'transfer'],
    [undefined, 'cash'],
    ['Crédito', 'cash'],
  ])('%s -> %s', (m, ch) => {
    expect(moneyChannel(m)).toBe(ch);
  });
});

describe('classifyCashTx — formas nuevas (con origin) y viejas (inferidas)', () => {
  const cases: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
    ['cobro de orden', { type: 'Entrada', relatedType: 'Servicio', amount: 100 }, { direction: 'in', origin: 'service', inProfitAndLoss: false, inCashCut: true }],
    ['comisión de orden', { type: 'Salida', relatedType: 'Servicio', amount: 4 }, { direction: 'out', origin: 'card_fee', inProfitAndLoss: true }],
    ['cobro de venta', { type: 'Entrada', relatedType: 'Venta', amount: 100 }, { direction: 'in', origin: 'sale', inProfitAndLoss: false }],
    ['comisión de venta', { type: 'Salida', relatedType: 'Venta', amount: 4 }, { direction: 'out', origin: 'card_fee', inProfitAndLoss: true }],
    ['compra en efectivo', { type: 'Salida', relatedType: 'Compra', amount: 100 }, { direction: 'out', origin: 'purchase', inProfitAndLoss: false }],
    ['compra en inglés', { type: 'Salida', relatedType: 'Purchase', amount: 100 }, { origin: 'purchase' }],
    ['pago a proveedor', { type: 'Salida', relatedType: 'Manual', concept: 'Pago a proveedor Refaccionaria X', amount: 100 }, { direction: 'out', origin: 'supplier_payment', inProfitAndLoss: false }],
    ['entrada manual', { type: 'Entrada', relatedType: 'Manual', concept: 'Aportación', amount: 100 }, { direction: 'in', origin: 'manual', inProfitAndLoss: true }],
    ['gasto manual', { type: 'Salida', relatedType: 'Gasto', amount: 100 }, { direction: 'out', origin: 'manual', inProfitAndLoss: true }],
    ['sin relatedType', { type: 'Salida', amount: 100 }, { direction: 'out', origin: 'manual' }],
    ['forma vieja: type Venta', { type: 'Venta', amount: 100 }, { direction: 'in', origin: 'sale' }],
    ['forma vieja: type Servicio', { type: 'Servicio', amount: 100 }, { direction: 'in', origin: 'service' }],
    ['forma vieja: sin type, relatedType Compra', { relatedType: 'Compra', amount: 100 }, { direction: 'out', origin: 'purchase' }],
    ['forma vieja: sin type ni relación', { amount: 100 }, { direction: 'in', origin: 'manual' }],
    ['tipo en inglés out', { type: 'out', amount: 5 }, { direction: 'out' }],
    ['flotilla por relatedType', { type: 'Entrada', relatedType: 'Flotilla', amount: 100 }, { origin: 'legacy_fleet', inCashCut: false, inProfitAndLoss: false }],
    ['gasto de vehículo', { type: 'Salida', relatedType: 'GastoVehiculo', amount: 100 }, { origin: 'legacy_fleet', inCashCut: false }],
    ['flotilla por type', { type: 'Flotilla', amount: 100 }, { origin: 'legacy_fleet', inCashCut: false }],
    ['retiro de socio', { type: 'Salida', relatedType: 'RetiroSocio', amount: 100 }, { origin: 'legacy_fleet', inCashCut: false }],
    ['origin explícito manda sobre la inferencia', { type: 'Entrada', relatedType: 'Servicio', origin: 'manual', amount: 100 }, { origin: 'manual', inProfitAndLoss: true }],
    ['origin desconocido se ignora y se infiere', { type: 'Entrada', relatedType: 'Venta', origin: 'inventado', amount: 100 }, { origin: 'sale' }],
    ['origin card_fee explícito', { type: 'Salida', origin: 'card_fee', amount: 4 }, { origin: 'card_fee', inProfitAndLoss: true }],
  ];
  it.each(cases)('%s', (_n, tx, expected) => {
    expect(classifyCashTx(tx)).toMatchObject(expected);
  });

  it('una reversa: sentido contrario, línea del original y signo negativo', () => {
    const rev = classifyCashTx({ type: 'Salida', origin: 'manual', reversalOf: 'tx1', amount: 500 });
    expect(rev).toMatchObject({ isReversal: true, direction: 'out', lineDirection: 'in', lineAmount: -500, amount: 500, inProfitAndLoss: true });
    const revOut = classifyCashTx({ type: 'Entrada', origin: 'manual', reversalOf: 'tx2', amount: 150 });
    expect(revOut).toMatchObject({ isReversal: true, direction: 'in', lineDirection: 'out', lineAmount: -150 });
  });

  it('un movimiento normal tiene lineAmount positivo y lineDirection = direction', () => {
    expect(classifyCashTx({ type: 'Salida', amount: 150 })).toMatchObject({ isReversal: false, lineDirection: 'out', lineAmount: 150 });
  });

  it('reversalOf vacío o no-string no es reversa', () => {
    expect(classifyCashTx({ type: 'Entrada', amount: 1, reversalOf: '' }).isReversal).toBe(false);
    expect(classifyCashTx({ type: 'Entrada', amount: 1, reversalOf: 5 }).isReversal).toBe(false);
  });

  it('el importe se normaliza (absoluto, 2 decimales, basura = 0) y el canal sale del método', () => {
    expect(classifyCashTx({ type: 'Entrada', amount: '-12.345', paymentMethod: 'Tarjeta' })).toMatchObject({ amount: 12.35, channel: 'card' });
    expect(classifyCashTx({ type: 'Entrada', amount: 'abc' }).amount).toBe(0);
    expect(classifyCashTx({ type: 'Entrada', amount: 1, method: 'Transferencia' }).channel).toBe('transfer');
  });
});

describe('serviceMetrics', () => {
  const costs = new Map([['inv-1', 10]]);
  const svc = (su: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    totalCost: 1160,
    serviceItems: [{ suppliesUsed: [su] }],
    ...extra,
  });

  it('el costo congelado unitCost gana sobre unitPrice y sobre el inventario', () => {
    expect(serviceMetrics(svc({ supplyId: 'inv-1', quantity: 2, unitCost: 50, unitPrice: 90 }), costs).cost).toBe(100);
  });
  it('sin unitCost, unitPrice congelado gana sobre el inventario', () => {
    expect(serviceMetrics(svc({ supplyId: 'inv-1', quantity: 2, unitPrice: 90 }), costs).cost).toBe(180);
  });
  it('sin costo congelado se usa el costo actual del inventario', () => {
    expect(serviceMetrics(svc({ supplyId: 'inv-1', quantity: 3 }), costs).cost).toBe(30);
  });
  it('sin ninguno, el costo es 0 y no truena', () => {
    expect(serviceMetrics(svc({ supplyId: 'x', quantity: 3 })).cost).toBe(0);
    expect(serviceMetrics({ totalCost: 100 }).cost).toBe(0);
  });

  it('IVA desglosado y utilidad SIN IVA: neto − costo − comisión', () => {
    const m = serviceMetrics(svc({ quantity: 4, unitPrice: 95 }, { payments: [{ method: 'Efectivo', amount: 580 }, { method: 'Tarjeta', amount: 580 }] }));
    expect(splitIva(1160)).toEqual({ net: 1000, iva: 160 });
    expect(m).toMatchObject({ revenue: 1160, revenueNet: 1000, iva: 160, cost: 380, commission: 23.55 });
    expect(m.profit).toBe(596.45); // 1000 − 380 − 23.55 (con IVA incluido sería 756.45)
  });

  it('net + iva siempre suma el total aunque haya redondeo', () => {
    const m = serviceMetrics({ totalCost: 333.33 });
    expect(Math.round((m.revenueNet + m.iva) * 100)).toBe(33333);
  });

  it('total: totalCost, luego total, luego totalAmount, luego la suma de pagos', () => {
    expect(serviceRevenue({ totalCost: 100, totalAmount: 200 })).toBe(100);
    expect(serviceRevenue({ totalCost: 0, totalAmount: 200 })).toBe(200);
    expect(serviceRevenue({ totalAmount: 0, payments: [{ amount: 30 }, { amount: 70 }] })).toBe(100);
    expect(serviceRevenue({})).toBe(0);
  });

  it('comisión: pagos > cardCommission persistida > método único', () => {
    expect(serviceMetrics({ totalCost: 1000, payments: [{ method: 'Tarjeta', amount: 1000 }], cardCommission: 1 }).commission).toBe(40.6);
    expect(serviceMetrics({ totalCost: 1000, cardCommission: 12.5 }).commission).toBe(12.5);
    expect(serviceMetrics({ totalCost: 1000, paymentMethod: 'Tarjeta' }).commission).toBe(40.6);
    expect(serviceMetrics({ totalCost: 1000, paymentMethod: 'Efectivo' }).commission).toBe(0);
  });

  it('9 a 24 MSI históricos: sin tasa vigente, la comisión es la cardCommission guardada (no 0)', () => {
    // Ejemplo del verificador del coordinador: venta a 12 MSI con 228.75 guardados; antes salía comisión 0 y utilidad inflada.
    const sale = { totalAmount: 2500, totalCost: 1000, payments: [{ method: 'Tarjeta 12 MSI', amount: 2500 }], cardCommission: 228.75 };
    const m = saleMetrics(sale);
    expect(m.commission).toBe(228.75);
    expect(m.profit).toBe(round2(splitIva(2500).net - 1000 - 228.75));
    // Orden mixta (efectivo + 9 MSI): también la guardada.
    expect(serviceMetrics({ totalCost: 2000, payments: [{ method: 'Efectivo', amount: 1000 }, { method: 'Tarjeta 9 MSI', amount: 1000 }], cardCommission: 120 }).commission).toBe(120);
    // Sin comisión guardada no se inventa una.
    expect(saleMetrics({ totalAmount: 2500, payments: [{ method: 'Tarjeta 18 MSI', amount: 2500 }] }).commission).toBe(0);
    // Mixta con una parte con tasa: nunca menos que esa parte (3 MSI de 1000 = 95.12 aunque se guardaran 50).
    expect(saleMetrics({ totalAmount: 2000, payments: [{ method: 'Tarjeta 3 MSI', amount: 1000 }, { method: 'Tarjeta 12 MSI', amount: 1000 }], cardCommission: 50 }).commission).toBe(95.12);
    // Plazos con tasa vigente: se recalcula por pago aunque haya una guardada distinta.
    expect(saleMetrics({ totalAmount: 1000, payments: [{ method: 'Tarjeta 3 MSI', amount: 1000 }], cardCommission: 5 }).commission).toBe(95.12);
  });
});

describe('saleMetrics', () => {
  const costs = new Map([['inv-1', 10]]);

  it('totalCost congelado gana sobre unitCost e inventario', () => {
    const sale = { totalAmount: 1160, totalCost: 100, items: [{ inventoryItemId: 'inv-1', quantity: 2, unitCost: 40 }] };
    expect(saleCost(sale, costs)).toBe(100);
  });
  it('sin totalCost: unitCost × cantidad por renglón', () => {
    expect(saleCost({ items: [{ inventoryItemId: 'inv-1', quantity: 2, unitCost: 40 }] }, costs)).toBe(80);
  });
  it('sin unitCost: costo actual del inventario (por inventoryItemId o itemId)', () => {
    expect(saleCost({ items: [{ inventoryItemId: 'inv-1', quantity: 3 }] }, costs)).toBe(30);
    expect(saleCost({ items: [{ itemId: 'inv-1', quantity: 1 }] }, costs)).toBe(10);
  });
  it('los renglones de servicio no llevan costo y la cantidad ausente cuenta 1', () => {
    expect(saleCost({ items: [{ inventoryItemId: 'inv-1', isService: true, quantity: 5 }, { inventoryItemId: 'inv-1' }] }, costs)).toBe(10);
  });
  it('unitPrice del renglón NO es costo', () => {
    expect(saleCost({ items: [{ itemId: 'zz', quantity: 1, unitPrice: 999 }] })).toBe(0);
  });

  it('FIN-17: la comisión sale de los pagos aunque los renglones traigan unitPrice', () => {
    const m = saleMetrics({ totalAmount: 1000, payments: [{ method: 'Tarjeta', amount: 1000 }], items: [{ itemId: 'a', quantity: 1, unitPrice: 5 }] });
    expect(m.commission).toBe(40.6);
    expect(m.cost).toBe(0);
  });

  it('utilidad sin IVA y total desde pagos si falta totalAmount', () => {
    const m = saleMetrics({ payments: [{ method: 'Efectivo', amount: 1160 }], totalCost: 300 });
    expect(m).toMatchObject({ revenue: 1160, revenueNet: 1000, iva: 160, cost: 300, commission: 0, profit: 700 });
  });
});

describe('purchaseAmounts', () => {
  it('desglosa el IVA acreditable cuando la compra lo registró', () => {
    expect(purchaseAmounts({ invoiceTotal: 1160, taxes: 160 })).toEqual({ total: 1160, taxes: 160, net: 1000 });
  });
  it('sin impuestos, neto = total', () => {
    expect(purchaseAmounts({ total: 500 })).toEqual({ total: 500, taxes: 0, net: 500 });
  });
  it('impuestos mayores o iguales al total se ignoran (dato corrupto)', () => {
    expect(purchaseAmounts({ invoiceTotal: 100, taxes: 100 })).toEqual({ total: 100, taxes: 0, net: 100 });
    expect(purchaseAmounts({ invoiceTotal: 100, taxes: 150 })).toEqual({ total: 100, taxes: 0, net: 100 });
  });
  it('sin total explícito suma los renglones', () => {
    expect(purchaseAmounts({ items: [{ purchasePrice: 10, quantity: 3 }, { purchasePrice: 5 }] }).total).toBe(35);
  });
  it('invoiceTotal manda sobre total', () => {
    expect(purchaseAmounts({ invoiceTotal: 90, total: 80 }).total).toBe(90);
  });
});

describe('monthlyEquivalent', () => {
  it.each([
    [{ amount: 1000, frequency: 'mensual' }, 1000],
    [{ amount: 1000 }, 1000],
    [{ amount: 500, frequency: 'quincenal' }, 1000],
    [{ amount: 100, frequency: 'semanal' }, 433.33], // ×52/12, no ×4
    [{ monto: 100, frecuencia: 'semanal' }, 433.33],
    [{ amount: 1000, frequency: 'desconocida' }, 1000],
    [{ amount: 1000, isActive: false }, 0],
    [{ amount: 1000, active: false }, 0],
    [{ amount: 'x' }, 0],
  ])('%j -> %s', (e, out) => {
    expect(monthlyEquivalent(e)).toBe(out);
  });
  it('expenseFrequency cae a mensual', () => {
    expect(expenseFrequency({})).toBe('mensual');
    expect(expenseFrequency({ frequency: 'semanal' })).toBe('semanal');
  });
});

describe('monthlyPayroll', () => {
  const end = new Date('2027-01-01T06:00:00Z');
  it('suma sueldos de no archivados', () => {
    expect(monthlyPayroll([{ monthlySalary: 9000 }, { monthlySalary: 8000 }], end)).toBe(17000);
  });
  it('excluye archivados', () => {
    expect(monthlyPayroll([{ monthlySalary: 9000, isArchived: true }, { monthlySalary: 8000 }], end)).toBe(8000);
  });
  it('excluye a quien se contrató después (o justo al terminar) el periodo', () => {
    const users = [
      { monthlySalary: 100, hireDate: '2026-12-31T00:00:00Z' },
      { monthlySalary: 200, hireDate: '2027-01-01T06:00:00Z' }, // justo en el final exclusivo: fuera
      { monthlySalary: 400, hireDate: '2027-02-01T00:00:00Z' },
    ];
    expect(monthlyPayroll(users, end)).toBe(100);
  });
  it('sin hireDate se cuenta siempre; hireDate Timestamp y Date funcionan', () => {
    expect(monthlyPayroll([{ monthlySalary: 50 }], end)).toBe(50);
    expect(monthlyPayroll([{ monthlySalary: 50, hireDate: { seconds: Date.parse('2028-01-01T00:00:00Z') / 1000 } }], end)).toBe(0);
    expect(monthlyPayroll([{ monthlySalary: 50, hireDate: new Date('2020-01-01') }], end)).toBe(50);
  });
  it('un sueldo negativo no resta', () => {
    expect(monthlyPayroll([{ monthlySalary: -500 }, { monthlySalary: 100 }], end)).toBe(100);
  });
  it('sin usuarios = 0', () => {
    expect(monthlyPayroll([], end)).toBe(0);
  });
});

describe('anticipo retenido (D31): acotado a lo que de verdad se cobró como anticipo', () => {
  const retenida = {
    status: 'Cancelado',
    retainedDeposit: 2000,
    paint: { orderedAt: '2026-12-11T13:00:00-06:00' },
    payments: [
      { kind: 'deposit', method: 'Tarjeta', amount: 2000 },
      { method: 'Efectivo', amount: 7000 },
    ],
  };

  it('cuenta el anticipo retenido de una cancelada con la pintura pedida', () => {
    expect(retainedDepositOf(retenida)).toBe(2000);
    expect(retainedDepositOf({ ...retenida, retainedDeposit: 1500 })).toBe(1500);
  });

  it('un retainedDeposit escrito a mano no pasa del anticipo pagado ni existe sin pago de anticipo', () => {
    expect(retainedDepositOf({ ...retenida, retainedDeposit: 999999 })).toBe(2000);
    expect(retainedDepositOf({ ...retenida, payments: [{ method: 'Efectivo', amount: 7000 }] })).toBe(0);
    expect(retainedDepositOf({ ...retenida, payments: undefined })).toBe(0);
    expect(retainedDepositOf({ ...retenida, retainedDeposit: -50 })).toBe(0);
  });

  it('sin pintura pedida, con el anticipo devuelto o sin cancelar, no hay retenido', () => {
    expect(retainedDepositOf({ ...retenida, paint: {} })).toBe(0);
    expect(retainedDepositOf({ ...retenida, paint: { orderedAt: '  ' } })).toBe(0);
    expect(retainedDepositOf({ ...retenida, paint: undefined })).toBe(0);
    expect(retainedDepositOf({ ...retenida, depositRefunded: true })).toBe(0);
    expect(retainedDepositOf({ ...retenida, status: 'Autorizado' })).toBe(0);
    expect(retainedDepositOf({ ...retenida, status: 'Entregado' })).toBe(0);
  });

  it('las métricas usan el retenido acotado y solo la comisión del anticipo', () => {
    const forged = retainedDepositMetrics({ ...retenida, retainedDeposit: 999999 });
    expect(forged.revenue).toBe(2000);
    expect(forged.commission).toBe(81.2);
    expect(retainedDepositMetrics({ ...retenida, paint: {} })).toMatchObject({ revenue: 0, commission: 0 });
  });
});
