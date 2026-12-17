import { describe, expect, it } from 'vitest';
import {
  buildMovementRows,
  cashCutExpectation,
  cashSourceLabel,
  cutDrift,
  isDepositCashTx,
  isDepositExcessCashTx,
  isDepositRefundCashTx,
  movementTotals,
  summarizeCashDay,
  summarizeDepositCash,
  summarizeMonth,
} from '@/lib/finance-reports';
import { retainedDepositOf } from '@/lib/finance-metrics';
import { buildReversalData } from '@/lib/finance-reversal';
import { mxDayKey, mxDayRange, mxMonthRange } from '@/lib/date-mx';

// Réplica EXACTA de lo que siembra scripts/dev/seed-emulador.ts para "hoy" (aquí fijo: 15-dic-2026, CDMX UTC-6).
const DAY = '2026-12-15';
const at = (hora: string) => `${DAY}T${hora}:00-06:00`;
const range = mxDayRange(DAY);
const monthRange = mxMonthRange('2026-12');

const aceite = {
  id: 'emu-item-aceite',
  quantity: 1,
  sellingPrice: 1160,
  suppliesUsed: [
    { supplyId: 'emu-inv-1', quantity: 4, unitPrice: 95 },
    { supplyId: 'emu-inv-2', quantity: 1, unitPrice: 60 },
  ],
};

const servicios = [
  { id: 'emu-svc-entregado', folio: 'EMU-0004', status: 'Entregado', vehicleIdentifier: 'EMU-004', totalAmount: 1160, totalCost: 1160, serviceItems: [aceite], deliveryDateTime: at('11:00'), payments: [{ method: 'Efectivo', amount: 1160 }], paymentMethod: 'Efectivo', cardCommission: 0 },
  { id: 'emu-svc-entregado-mixto', folio: 'EMU-0006', status: 'Entregado', vehicleIdentifier: 'EMU-006', totalAmount: 1160, totalCost: 1160, serviceItems: [aceite], deliveryDateTime: at('12:30'), payments: [{ method: 'Efectivo', amount: 580 }, { method: 'Tarjeta', amount: 580 }], paymentMethod: 'Efectivo', cardCommission: 23.55 },
  { id: 'emu-svc-cotizacion', folio: 'EMU-0001', status: 'Cotizacion', totalAmount: 1320, totalCost: 1320, serviceItems: [] },
  { id: 'emu-svc-en-taller', folio: 'EMU-0003', status: 'En Taller', totalAmount: 2480, totalCost: 2480, serviceItems: [] },
  { id: 'emu-svc-cancelado', folio: 'EMU-0005', status: 'Cancelado', totalAmount: 2090, totalCost: 2090, serviceItems: [] },
];

const ventas = [
  { id: 'emu-sale-1', saleDate: at('09:40'), totalAmount: 320, status: 'Completado', payments: [{ method: 'Efectivo', amount: 320 }], items: [{ itemId: 'emu-inv-1', inventoryItemId: 'emu-inv-1', quantity: 2, total: 320, isService: false }] },
  { id: 'emu-sale-2', saleDate: at('12:15'), totalAmount: 1890, status: 'Completado', payments: [{ method: 'Tarjeta', amount: 1890 }], items: [{ itemId: 'emu-inv-7', inventoryItemId: 'emu-inv-7', quantity: 1, total: 1890, isService: false }] },
  { id: 'emu-sale-3', saleDate: at('13:05'), totalAmount: 360, status: 'Completado', payments: [{ method: 'Transferencia', amount: 360 }], items: [{ itemId: 'emu-inv-3', inventoryItemId: 'emu-inv-3', quantity: 1, total: 170, isService: false }, { itemId: 'emu-inv-6', inventoryItemId: 'emu-inv-6', quantity: 2, total: 190, isService: false }] },
];

type Tx = Record<string, unknown> & { id: string };
const caja: Tx[] = [
  { id: 'emu-cash-sale-1', date: at('09:40'), type: 'Entrada', amount: 320, relatedType: 'Venta', relatedId: 'emu-sale-1', paymentMethod: 'Efectivo', concept: 'Venta POS #sale-1' },
  { id: 'emu-cash-sale-2', date: at('12:15'), type: 'Entrada', amount: 1890, relatedType: 'Venta', relatedId: 'emu-sale-2', paymentMethod: 'Tarjeta', concept: 'Venta POS #sale-2' },
  { id: 'emu-cash-sale-2-comision', date: at('12:15'), type: 'Salida', amount: 76.73, relatedType: 'Venta', relatedId: 'emu-sale-2', paymentMethod: 'Tarjeta', concept: 'Comisión Terminal (Tarjeta) - Venta POS #sale-2' },
  { id: 'emu-cash-sale-3', date: at('13:05'), type: 'Entrada', amount: 360, relatedType: 'Venta', relatedId: 'emu-sale-3', paymentMethod: 'Transferencia', concept: 'Venta POS #sale-3' },
  { id: 'emu-cash-svc-entregado', date: at('11:00'), type: 'Entrada', amount: 1160, relatedType: 'Servicio', relatedId: 'emu-svc-entregado', paymentMethod: 'Efectivo', concept: 'Pago de servicio #EMU-0004' },
  { id: 'emu-cash-svc-mixto-efectivo', date: at('12:30'), type: 'Entrada', amount: 580, relatedType: 'Servicio', relatedId: 'emu-svc-entregado-mixto', paymentMethod: 'Efectivo', concept: 'Pago de servicio #EMU-0006' },
  { id: 'emu-cash-svc-mixto-tarjeta', date: at('12:30'), type: 'Entrada', amount: 580, relatedType: 'Servicio', relatedId: 'emu-svc-entregado-mixto', paymentMethod: 'Tarjeta', concept: 'Pago de servicio #EMU-0006' },
  { id: 'emu-cash-svc-mixto-comision', date: at('12:30'), type: 'Salida', amount: 23.55, relatedType: 'Servicio', relatedId: 'emu-svc-entregado-mixto', paymentMethod: 'Tarjeta', concept: 'Comisión Terminal (Tarjeta) - Servicio #EMU-0006' },
  { id: 'emu-cash-gasto-1', date: at('14:00'), type: 'Salida', amount: 150, relatedType: 'Gasto', paymentMethod: 'Efectivo', concept: 'Compra de limpiadores (sintético)' },
];

const input = (over: Partial<{ services: unknown[]; sales: unknown[]; purchases: unknown[]; cash: unknown[]; fixedExpenses: unknown[]; users: unknown[] }> = {}) =>
  ({ services: servicios, sales: ventas, purchases: [], cash: caja, fixedExpenses: [], users: [], ...over }) as never;

describe('el seed del día: cada peso cuenta una sola vez', () => {
  it('Corte del día: la orden mixta suma efectivo y tarjeta (la mitad cada uno) y su comisión es egreso de tarjeta', () => {
    const only = summarizeCashDay(caja.filter((t) => String(t.relatedId) === 'emu-svc-entregado-mixto'));
    expect(only.cash).toEqual({ income: 580, expenses: 0, net: 580 });
    expect(only.card).toEqual({ income: 580, expenses: 23.55, net: 556.45 });
    expect(only.count).toBe(3);
    expect(only.bySource['Cobro de orden']).toEqual({ total: 1160, count: 2 });
    expect(only.bySource['Comisión de terminal']).toEqual({ total: -23.55, count: 1 });
  });

  it('Corte del día: totales por método de todo el seed', () => {
    const s = summarizeCashDay(caja);
    expect(s.cash).toEqual({ income: 2060, expenses: 150, net: 1910 }); // 320 + 1160 + 580, gasto 150
    expect(s.card).toEqual({ income: 2470, expenses: 100.28, net: 2369.72 }); // 1890 + 580; 76.73 + 23.55
    expect(s.transfer).toEqual({ income: 360, expenses: 0, net: 360 });
    expect(s.income).toBe(4890);
    expect(s.expenses).toBe(250.28);
    expect(s.net).toBe(4639.72);
    expect(s.count).toBe(9);
  });

  it('Movimientos: ingreso = Σ órdenes + ventas; el detalle de caja ligado a ellas NO suma', () => {
    const rows = buildMovementRows(input(), range);
    const t = movementTotals(rows);
    expect(t.income).toBe(4890); // 2 órdenes de 1160 + 320 + 1890 + 360, sin contar los 7 cobros de caja
    expect(t.expense).toBe(250.28); // 76.73 + 23.55 de comisión + 150 de gasto manual
    expect(t.net).toBe(4639.72);

    const linked = rows.filter((r) => r.kind === 'Entrada' || (r.origin && ['service', 'sale'].includes(r.origin)));
    expect(linked).toHaveLength(6);
    for (const r of linked) {
      expect(r.counts, r.id).toBe(false);
      expect(r.line, r.id).toBeNull();
    }
    const docs = rows.filter((r) => r.kind === 'Servicio' || r.kind === 'Venta');
    expect(docs).toHaveLength(5);
    for (const r of docs) expect(r.counts, r.id).toBe(true);
  });

  it('Movimientos: las comisiones y el gasto manual sí suman como egreso; los estados no entregados no aparecen', () => {
    const rows = buildMovementRows(input(), range);
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of ['emu-cash-sale-2-comision', 'emu-cash-svc-mixto-comision', 'emu-cash-gasto-1']) {
      expect(byId.get(id)?.counts, id).toBe(true);
      expect(byId.get(id)?.line, id).toBe('expense');
    }
    for (const id of ['emu-svc-cotizacion', 'emu-svc-en-taller', 'emu-svc-cancelado']) expect(byId.has(id), id).toBe(false);
  });

  it('Movimientos: utilidad sin IVA de órdenes y ventas, con la comisión de la orden mixta', () => {
    const rows = buildMovementRows(input(), range);
    const profit = (id: string) => rows.find((r) => r.id === id)?.profit;
    expect(profit('emu-svc-entregado')).toBe(560); // 1000 − 440
    expect(profit('emu-svc-entregado-mixto')).toBe(536.45); // 1000 − 440 − 23.55
    expect(profit('emu-sale-1')).toBe(275.86);
    expect(profit('emu-sale-2')).toBe(1552.58); // 1629.31 − 76.73
    expect(profit('emu-sale-3')).toBe(310.34);
    expect(movementTotals(rows).profit).toBe(3235.23);
  });

  it('Resumen: la orden mixta cuenta una vez, sin ingreso manual y con la utilidad sin IVA', () => {
    const m = summarizeMonth(input(), monthRange);
    expect(m.serviceRevenue).toBe(2320);
    expect(m.serviceCount).toBe(2);
    expect(m.saleRevenue).toBe(2570);
    expect(m.saleCount).toBe(3);
    expect(m.manualIncome).toBe(0);
    expect(m.totalRevenue).toBe(4890);
    expect(m.ivaTrasladado).toBe(674.48);
    expect(m.revenueNet).toBe(4215.52);
    expect(m.cardFees).toBe(100.28);
    expect(m.manualExpenses).toBe(150);
    expect(m.purchaseCost).toBe(0);
    expect(m.totalExpenses).toBe(250.28);
    expect(m.netProfit).toBe(3965.24);
  });

  it('el Resumen y los Movimientos coinciden en el ingreso', () => {
    const rows = buildMovementRows(input(), monthRange);
    expect(movementTotals(rows).income).toBe(summarizeMonth(input(), monthRange).totalRevenue);
  });
});

describe('entrada manual y su reversa', () => {
  const manual: Tx = { id: 'man1', date: at('15:00'), type: 'Entrada', amount: 500, paymentMethod: 'Efectivo', concept: 'Aportación', relatedType: 'Manual' };
  const rev = { id: 'man1__rev', ...buildReversalData(manual, { reason: 'Capturada dos veces', actor: { id: 'u', name: 'U' }, date: at('15:30') }) } as Tx;

  it('Resumen y Movimientos netean a 0', () => {
    const sin = summarizeMonth(input({ cash: [] }), monthRange);
    const con = summarizeMonth(input({ cash: [manual, rev] }), monthRange);
    expect(con.manualIncome).toBe(0);
    expect(con.manualExpenses).toBe(0);
    expect(con.totalRevenue).toBe(sin.totalRevenue);
    expect(con.netProfit).toBe(sin.netProfit);

    const t = movementTotals(buildMovementRows(input({ services: [], sales: [], cash: [manual, rev] }), range));
    expect(t).toMatchObject({ income: 0, expense: 0, net: 0 });
  });

  it('sin la reversa, la entrada manual sí es ingreso (control)', () => {
    expect(summarizeMonth(input({ cash: [manual] }), monthRange).manualIncome).toBe(500);
  });

  it('el corte del día muestra las dos: la entrada y la reversa como egreso', () => {
    const s = summarizeCashDay([manual, rev]);
    expect(s.count).toBe(2);
    expect(s.income).toBe(500);
    expect(s.expenses).toBe(500);
    expect(s.net).toBe(0);
    expect(s.bySource['Reversa'].count).toBe(1);
  });

  it('la reversa de un cobro de orden resta del corte pero no toca el Resumen', () => {
    const cobro = caja.find((t) => t.id === 'emu-cash-svc-mixto-efectivo')!;
    const r = { id: 'x__rev', ...buildReversalData(cobro, { reason: 'Cobro mal capturado', actor: { id: 'u', name: 'U' }, date: at('16:00') }) } as Tx;
    const cut = summarizeCashDay([cobro, r]);
    expect(cut.cash).toEqual({ income: 580, expenses: 580, net: 0 });
    const m = summarizeMonth(input({ cash: [...caja, r] }), monthRange);
    expect(m.totalRevenue).toBe(4890);
    expect(m.manualExpenses).toBe(150);
  });

  it('la reversa de una comisión resta de cardFees', () => {
    const com = caja.find((t) => t.id === 'emu-cash-svc-mixto-comision')!;
    const r = { id: 'c__rev', ...buildReversalData(com, { reason: 'Comisión duplicada', actor: { id: 'u', name: 'U' }, date: at('16:00') }) } as Tx;
    expect(summarizeMonth(input({ cash: [...caja, r] }), monthRange).cardFees).toBe(76.73);
  });
});

describe('flotilla histórica, proveedor y cierres', () => {
  it('flotilla histórica no entra a ningún reporte', () => {
    const fleet: Tx[] = [
      { id: 'f1', date: at('10:00'), type: 'Entrada', amount: 700, relatedType: 'Flotilla', paymentMethod: 'Efectivo', concept: 'Abono de renta' },
      { id: 'f2', date: at('10:05'), type: 'Salida', amount: 300, relatedType: 'GastoVehiculo', paymentMethod: 'Efectivo', concept: 'Refacción vehículo' },
    ];
    expect(summarizeCashDay(fleet)).toMatchObject({ income: 0, expenses: 0, net: 0, count: 0 });
    expect(buildMovementRows(input({ services: [], sales: [], cash: fleet }), range)).toHaveLength(0);
    const base = summarizeMonth(input(), monthRange);
    expect(summarizeMonth(input({ cash: [...caja, ...fleet] }), monthRange)).toEqual(base);
  });

  it('pago a proveedor entra al corte pero no al Resumen ni a los KPI de Movimientos', () => {
    const pago: Tx = { id: 'pp1', date: at('16:00'), type: 'Salida', amount: 900, relatedType: 'Manual', paymentMethod: 'Efectivo', concept: 'Pago a proveedor Refaccionaria X' };
    expect(summarizeCashDay([pago])).toMatchObject({ expenses: 900, count: 1 });
    expect(summarizeCashDay([pago]).bySource['Pago a proveedor']).toEqual({ total: -900, count: 1 });
    const base = summarizeMonth(input(), monthRange);
    const con = summarizeMonth(input({ cash: [...caja, pago] }), monthRange);
    expect(con).toEqual(base);
    const rows = buildMovementRows(input({ services: [], sales: [], cash: [pago] }), range);
    expect(rows).toHaveLength(1);
    expect(rows[0].counts).toBe(false);
    expect(movementTotals(rows).expense).toBe(0);
  });

  it('compra: la compra suma como egreso (neta de IVA en el Resumen) y su Salida de caja no se duplica', () => {
    const compra = { id: 'p1', status: 'Completado', invoiceDate: at('09:00'), invoiceTotal: 1160, taxes: 160, supplierName: 'Prov', items: [] };
    const pagoCaja: Tx = { id: 'pc1', date: at('09:00'), type: 'Salida', amount: 1160, relatedType: 'Compra', relatedId: 'p1', paymentMethod: 'Efectivo', concept: 'Compra' };
    const rows = buildMovementRows(input({ services: [], sales: [], purchases: [compra], cash: [pagoCaja] }), range);
    expect(movementTotals(rows).expense).toBe(1160);
    expect(summarizeMonth(input({ purchases: [compra], cash: [...caja, pagoCaja] }), monthRange).purchaseCost).toBe(1000);
    expect(summarizeCashDay([pagoCaja]).expenses).toBe(1160);
  });

  it('una compra cancelada no cuenta', () => {
    const compra = { id: 'p2', status: 'Cancelado', invoiceDate: at('09:00'), invoiceTotal: 500, items: [] };
    expect(buildMovementRows(input({ services: [], sales: [], purchases: [compra], cash: [] }), range)).toHaveLength(0);
  });

  it('una venta cancelada no cuenta', () => {
    const v = { ...ventas[0], id: 'cv', status: 'Cancelado' };
    const t = movementTotals(buildMovementRows(input({ services: [], sales: [v], cash: [] }), range));
    expect(t.income).toBe(0);
  });
});

describe('cutDrift', () => {
  const saved = { income: 4890, expenses: 250.28, transactionCount: 9 };

  it('sin cambios: no hay deriva', () => {
    expect(cutDrift(saved, summarizeCashDay(caja))).toMatchObject({ income: 0, expenses: 0, net: 0, count: 0, changed: false });
  });

  it('detecta un movimiento posterior al cierre', () => {
    const tarde: Tx = { id: 'late', date: at('22:00'), type: 'Entrada', amount: 200, relatedType: 'Manual', paymentMethod: 'Efectivo', concept: 'Tarde' };
    expect(cutDrift(saved, summarizeCashDay([...caja, tarde]))).toMatchObject({ income: 200, expenses: 0, net: 200, count: 1, changed: true });
  });

  it('detecta una reversa posterior al cierre aunque el neto sea 0', () => {
    const manual: Tx = { id: 'm', date: at('15:00'), type: 'Entrada', amount: 100, relatedType: 'Manual', paymentMethod: 'Efectivo' };
    const r = { id: 'm__rev', ...buildReversalData(manual, { reason: 'x', actor: { id: 'u', name: 'U' }, date: at('23:00') }) } as Tx;
    const d = cutDrift(saved, summarizeCashDay([...caja, manual, r]));
    expect(d.changed).toBe(true);
    expect(d.count).toBe(2);
  });

  it('un corte guardado sin datos numéricos se compara contra cero', () => {
    expect(cutDrift({}, summarizeCashDay(caja)).income).toBe(4890);
  });
});

describe('el día se decide en hora de CDMX', () => {
  it('un movimiento a las 23:30 de CDMX es del día 15 aunque en UTC ya sea el 16', () => {
    const noche: Tx = { id: 'n', date: '2026-12-16T05:30:00.000Z', type: 'Entrada', amount: 100, relatedType: 'Manual', paymentMethod: 'Efectivo' };
    expect(mxDayKey(new Date(noche.date as string))).toBe('2026-12-15');
    expect(buildMovementRows(input({ services: [], sales: [], cash: [noche] }), mxDayRange('2026-12-15'))).toHaveLength(1);
    expect(buildMovementRows(input({ services: [], sales: [], cash: [noche] }), mxDayRange('2026-12-16'))).toHaveLength(0);
  });

  it('una orden entregada a las 00:30 de CDMX es del día siguiente', () => {
    const s = { ...servicios[0], id: 'madrugada', deliveryDateTime: '2026-12-16T06:30:00.000Z' };
    expect(buildMovementRows(input({ services: [s], sales: [], cash: [] }), mxDayRange('2026-12-15'))).toHaveLength(0);
    expect(buildMovementRows(input({ services: [s], sales: [], cash: [] }), mxDayRange('2026-12-16'))).toHaveLength(1);
  });

  it('el último instante del mes entra y el primero del siguiente no', () => {
    const fin = { ...ventas[0], id: 'fin', saleDate: '2027-01-01T05:59:59.000Z' };
    const ini = { ...ventas[0], id: 'ini', saleDate: '2027-01-01T06:00:00.000Z' };
    const m = summarizeMonth(input({ services: [], sales: [fin, ini], cash: [] }), monthRange);
    expect(m.saleCount).toBe(1);
  });
});

describe('aviso de nómina contada dos veces', () => {
  const sueldo = [{ id: 'u1', monthlySalary: 10000, hireDate: '2026-01-01' }];
  const nominaCaja = { id: 'nom-1', date: at('15:00'), type: 'Salida', amount: 10000, relatedType: 'Manual', paymentMethod: 'Efectivo', concept: 'Pago de nómina' };

  it('avisa si hay sueldos y además una salida manual de «Pago de nómina»', () => {
    const m = summarizeMonth(input({ users: sueldo, cash: [...caja, nominaCaja] }), monthRange);
    expect(m.payroll).toBe(10000);
    expect(m.manualExpenses).toBe(10150);
    expect(m.payrollOverlap).toBe(true);
  });

  it('avisa si hay sueldos y además un gasto fijo activo de nómina', () => {
    const fijo = { id: 'f1', name: 'Quincena', category: 'Nómina', amount: 5000, frequency: 'quincenal', isActive: true };
    expect(summarizeMonth(input({ users: sueldo, fixedExpenses: [fijo] }), monthRange).payrollOverlap).toBe(true);
  });

  it('no avisa con solo sueldos, ni con una salida de nómina revertida', () => {
    expect(summarizeMonth(input({ users: sueldo }), monthRange).payrollOverlap).toBe(false);
    const rev = { ...buildReversalData({ ...nominaCaja }, { reason: 'error', actor: { id: 'a', name: 'A' } }), id: 'nom-1__rev' };
    expect(summarizeMonth(input({ users: sueldo, cash: [...caja, nominaCaja, rev] }), monthRange).payrollOverlap).toBe(false);
  });
});

// ── Corte 21: anticipo de carrocería (D30) y anticipo retenido (D31) ─────────
describe('anticipo: entra a caja el día que se cobra y la orden cuenta al entregarse (sin doble conteo)', () => {
  const DEP_DAY = '2026-12-10';
  const depAt = `${DEP_DAY}T13:00:00-06:00`;
  const deliveredAt = `${DAY}T17:00:00-06:00`;
  const orden = {
    id: 'emu-bw-ent', folio: 'RNR-00100', status: 'Entregado', serviceLine: 'bodywork', totalCost: 4000,
    deliveryDateTime: deliveredAt, serviceItems: [],
    payments: [{ kind: 'deposit', method: 'Tarjeta', amount: 2000, date: depAt }, { method: 'Efectivo', amount: 2000, date: deliveredAt }],
    cardCommission: 81.2,
  };
  const cajaOrden: Tx[] = [
    { id: 'emu-bw-ent__deposit', date: depAt, type: 'Entrada', amount: 2000, origin: 'service', relatedType: 'Servicio', relatedId: 'emu-bw-ent', paymentMethod: 'Tarjeta', concept: 'Anticipo de la orden #RNR-00100' },
    { id: 'emu-bw-ent__deposit_fee', date: depAt, type: 'Salida', amount: 81.2, origin: 'card_fee', relatedType: 'Servicio', relatedId: 'emu-bw-ent', paymentMethod: 'Tarjeta', concept: 'Comisión Terminal (Tarjeta) - Anticipo orden #RNR-00100' },
    { id: 'emu-bw-ent__pay_0', date: deliveredAt, type: 'Entrada', amount: 2000, origin: 'service', relatedType: 'Servicio', relatedId: 'emu-bw-ent', paymentMethod: 'Efectivo', concept: 'Pago de servicio #RNR-00100' },
  ];
  const input = { services: [orden], sales: [], purchases: [], cash: cajaOrden, fixedExpenses: [], users: [] };

  it('el corte del día del anticipo lo cuenta (tarjeta) con su comisión; el del día de entrega, solo el saldo', () => {
    const depDay = summarizeCashDay(cajaOrden.filter((t) => mxDayKey(new Date(String(t.date))) === DEP_DAY));
    expect(depDay.card).toEqual({ income: 2000, expenses: 81.2, net: 1918.8 });
    // Corte 17: el anticipo se rotula aparte en el corte (mismo importe; antes salía como «Cobro de orden»).
    expect(depDay.bySource['Anticipo de orden']).toEqual({ total: 2000, count: 1 });
    expect(depDay.bySource['Cobro de orden']).toBeUndefined();
    const delivery = summarizeCashDay(cajaOrden.filter((t) => mxDayKey(new Date(String(t.date))) === DAY));
    expect(delivery.income).toBe(2000);
    expect(delivery.cash.income).toBe(2000);
  });

  it('el Resumen del mes cuenta la orden una vez por su total y la comisión del anticipo una vez', () => {
    const m = summarizeMonth(input, monthRange);
    expect(m.serviceRevenue).toBe(4000);
    expect(m.serviceCount).toBe(1);
    expect(m.manualIncome).toBe(0);
    expect(m.cardFees).toBe(81.2);
    expect(m.totalRevenue).toBe(4000);
    expect(m.retainedDeposits).toBe(0);
  });

  it('en Movimientos el anticipo y el saldo son detalle de la orden: no suman otra vez', () => {
    const rows = buildMovementRows(input, monthRange);
    const totals = movementTotals(rows);
    expect(totals.income).toBe(4000);
    expect(totals.expense).toBe(81.2);
    expect(rows.filter((r) => r.counts && r.kind === 'Entrada')).toEqual([]);
  });

  it('el mes del anticipo, sin la entrega, no reconoce ingreso de la orden (solo caja)', () => {
    const nov = mxMonthRange('2026-11');
    const sinEntrega = { ...input, services: [{ ...orden, status: 'Autorizado', deliveryDateTime: undefined, payments: [orden.payments[0]] }] };
    const m = summarizeMonth(sinEntrega, mxMonthRange('2026-12'));
    expect(m.serviceRevenue).toBe(0);
    expect(m.cardFees).toBe(81.2);
    expect(summarizeMonth(sinEntrega, nov).totalRevenue).toBe(0);
  });
});

describe('anticipo retenido (D31): ingreso del día de la cancelación, sin IVA en la utilidad y con rótulo', () => {
  const cancelAt = `${DAY}T16:00:00-06:00`;
  const retenida = {
    id: 'emu-bw-ret', folio: 'RNR-00101', status: 'Cancelado', serviceLine: 'bodywork', totalCost: 4000,
    retainedDeposit: 2000, cancellationTimestamp: cancelAt, cancellationReason: 'El cliente ya no quiso',
    payments: [{ kind: 'deposit', method: 'Efectivo', amount: 2000, date: `2026-12-10T13:00:00-06:00` }],
    paint: { orderedAt: '2026-12-11T13:00:00-06:00' }, serviceItems: [],
  };
  const devuelta = { ...retenida, id: 'emu-bw-dev', retainedDeposit: undefined, depositRefunded: true, paint: {} };
  const input = { services: [retenida, devuelta], sales: [], purchases: [], cash: [], fixedExpenses: [], users: [] };

  it('el Resumen lo suma aparte, dentro de los ingresos y con el IVA separado', () => {
    const m = summarizeMonth(input, monthRange);
    expect(m.retainedDeposits).toBe(2000);
    expect(m.retainedDepositCount).toBe(1);
    expect(m.serviceRevenue).toBe(0);
    expect(m.serviceCount).toBe(0);
    expect(m.totalRevenue).toBe(2000);
    expect(m.ivaTrasladado).toBe(275.86);
    expect(m.revenueNet).toBe(1724.14);
  });

  it('Movimientos lo muestra como fila rotulada del día de la cancelación, con utilidad sin IVA', () => {
    const rows = buildMovementRows(input, range);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'Servicio', retainedDeposit: true, amount: 2000, profit: 1724.14, line: 'income' });
    expect(rows[0].description).toBe('Anticipo retenido — Orden #RNR-00101 (cancelada)');
    expect(buildMovementRows(input, mxDayRange('2026-12-14'))).toEqual([]);
  });

  it('una orden no cancelada con retainedDeposit no cuenta (solo Cancelado)', () => {
    const rara = { ...retenida, status: 'Autorizado' };
    expect(summarizeMonth({ ...input, services: [rara] }, monthRange).retainedDeposits).toBe(0);
  });
});

// ── Corte 17: el anticipo y su devolución se rotulan en caja sin cambiar ninguna cifra ─────────────────────────
describe('rótulo del anticipo en caja (D30–D31)', () => {
  const depAt = `${DAY}T10:00:00-06:00`;
  const anticipo = { id: 'emu-cr-x__deposit', date: depAt, type: 'Entrada', amount: 1000, origin: 'service', relatedType: 'Servicio', relatedId: 'emu-cr-x', paymentMethod: 'Efectivo', concept: 'Anticipo de la orden #EMU-0110' };
  const comision = { id: 'emu-cr-y__deposit_fee', date: depAt, type: 'Salida', amount: 40.6, origin: 'card_fee', relatedType: 'Servicio', relatedId: 'emu-cr-y', paymentMethod: 'Tarjeta', concept: 'Comisión Terminal (Tarjeta) - Anticipo orden #EMU-0111' };
  const devolucion = { ...buildReversalData(anticipo, { reason: 'Se retiró antes de pedir la pintura', actor: { id: 'a', name: 'A' }, date: `${DAY}T12:00:00-06:00` }), id: 'emu-cr-x__deposit__rev' };
  const devolucionComision = { ...buildReversalData(comision, { reason: 'x', actor: { id: 'a', name: 'A' } }), id: 'emu-cr-y__deposit_fee__rev' };
  const saldo = { id: 'emu-cr-x__pay_0', date: depAt, type: 'Entrada', amount: 1000, origin: 'service', relatedType: 'Servicio', relatedId: 'emu-cr-x', paymentMethod: 'Efectivo', concept: 'Pago de servicio #EMU-0110' };

  it('distingue el cobro del anticipo, su devolución, su comisión y el cobro del saldo', () => {
    expect(isDepositCashTx(anticipo)).toBe(true);
    expect(isDepositRefundCashTx(anticipo)).toBe(false);
    expect(isDepositCashTx(devolucion)).toBe(false);
    expect(isDepositRefundCashTx(devolucion)).toBe(true);
    expect(isDepositCashTx(comision)).toBe(false);
    expect(isDepositRefundCashTx(devolucionComision)).toBe(false);
    expect(isDepositCashTx(saldo)).toBe(false);
    expect(cashSourceLabel(anticipo)).toBe('Anticipo de orden');
    expect(cashSourceLabel(devolucion)).toBe('Devolución de anticipo');
    expect(cashSourceLabel(comision)).toBe('Comisión de terminal');
    expect(cashSourceLabel(devolucionComision)).toBe('Reversa');
    expect(cashSourceLabel(saldo)).toBe('Cobro de orden');
  });

  it('un movimiento manual con un id parecido no se rotula como anticipo (solo los de origen orden)', () => {
    const manual = { id: 'm1__deposit', date: depAt, type: 'Entrada', amount: 50, origin: 'manual', concept: 'Depósito' };
    expect(cashSourceLabel(manual)).toBe('Entrada manual');
    expect(summarizeDepositCash([manual]).collectedCount).toBe(0);
  });

  it('el corte del día no cambia sus totales: solo separa el anticipo y su devolución por rótulo', () => {
    const txs = [anticipo, comision, devolucion, devolucionComision, saldo];
    const s = summarizeCashDay(txs);
    expect(s.income).toBe(1000 + 1000 + 40.6);
    expect(s.expenses).toBe(40.6 + 1000);
    expect(s.bySource['Anticipo de orden']).toEqual({ total: 1000, count: 1 });
    expect(s.bySource['Devolución de anticipo']).toEqual({ total: -1000, count: 1 });
    expect(s.bySource['Cobro de orden']).toEqual({ total: 1000, count: 1 });
  });

  it('resume lo cobrado y lo devuelto de anticipos', () => {
    expect(summarizeDepositCash([anticipo, comision, devolucion, devolucionComision, saldo])).toEqual({
      collected: 1000, collectedCount: 1, refunded: 1000, refundedCount: 1,
    });
    expect(summarizeDepositCash([])).toEqual({ collected: 0, collectedCount: 0, refunded: 0, refundedCount: 0 });
  });

  it('devolución de excedente de anticipo (__deposit_excess) se rotula aparte y su reversa no cuenta como devolución', () => {
    const excess = {
      id: 'emu-cr-x__deposit_excess',
      date: depAt,
      type: 'Salida',
      amount: 300,
      origin: 'service',
      relatedType: 'Servicio',
      relatedId: 'emu-cr-x',
      paymentMethod: 'Efectivo',
      concept: 'Devolución de excedente de anticipo - Servicio #EMU-0110',
    };
    const excessRev = { ...buildReversalData(excess, { reason: 'Cancelada', actor: { id: 'a', name: 'A' } }), id: 'emu-cr-x__deposit_excess__rev' };
    expect(isDepositExcessCashTx(excess)).toBe(true);
    expect(isDepositExcessCashTx(excessRev)).toBe(false);
    expect(cashSourceLabel(excess)).toBe('Devolución de excedente');
    expect(cashSourceLabel(excessRev)).toBe('Reversa');
    expect(summarizeDepositCash([anticipo, excess, excessRev])).toEqual({
      collected: 1000, collectedCount: 1, refunded: 300, refundedCount: 1,
    });
  });

  it('cancelar una orden ya Entregada nunca retiene el anticipo en métricas (anula la venta completa)', () => {
    const cancelledDelivered = {
      status: 'Cancelado',
      previousStatus: 'Entregado',
      paint: { orderedAt: '2026-12-01T18:00:00.000Z' },
      payments: [{ kind: 'deposit', method: 'Efectivo', amount: 2000 }],
      retainedDeposit: 2000,
    };
    expect(retainedDepositOf(cancelledDelivered)).toBe(0);
  });
});

describe('H19: fondo de caja y efectivo esperado en el corte del día', () => {
  it('esperado = fondo inicial + neto de efectivo; calcula cuadrado, sobrante y faltante', () => {
    expect(cashCutExpectation({ openingFloat: 1500, cashNet: 1910, countedCash: 3410 })).toEqual({
      openingFloat: 1500,
      expectedCash: 3410,
      countedCash: 3410,
      cashDifference: 0,
    });
    expect(cashCutExpectation({ openingFloat: 1500, cashNet: 1910, countedCash: 3460.5 })).toEqual({
      openingFloat: 1500,
      expectedCash: 3410,
      countedCash: 3460.5,
      cashDifference: 50.5,
    });
    expect(cashCutExpectation({ openingFloat: 1500, cashNet: 1910, countedCash: 3300 })).toEqual({
      openingFloat: 1500,
      expectedCash: 3410,
      countedCash: 3300,
      cashDifference: -110,
    });
  });

  it('sin efectivo contado deja diferencia en null y sanea fondos negativos a 0', () => {
    expect(cashCutExpectation({ openingFloat: -200, cashNet: 500, countedCash: null })).toEqual({
      openingFloat: 0,
      expectedCash: 500,
      countedCash: null,
      cashDifference: null,
    });
  });
});
