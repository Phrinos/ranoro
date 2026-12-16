import { describe, it, expect } from 'vitest';
import { formatInTimeZone } from 'date-fns-tz';
import { mergeById, serviceRevenueEntries, type Row } from '../../functions/src/dashboard-finance';
import { summarizeMonth } from '@/lib/finance-reports';
import { mxMonthRange, parseAnyDate } from '@/lib/date-mx';

const monthOf = (v: unknown): string | null => {
  const d = parseAnyDate(v);
  return d ? formatInTimeZone(d, 'America/Mexico_City', 'yyyy-MM') : null;
};
const NO_COSTS = new Map<string, number>();

const entregada: Row = {
  id: 'ent', status: 'Entregado', serviceLine: 'bodywork', totalCost: 5800,
  deliveryDateTime: '2026-12-05T18:00:00.000Z', serviceItems: [],
  payments: [{ method: 'Efectivo', amount: 5800 }],
};
// Entregada a las 00:30 del 1-dic en CDMX (06:30 UTC): es de diciembre aunque en UTC parezca de noviembre a medianoche.
const madrugada: Row = { ...entregada, id: 'mad', deliveryDateTime: '2026-12-01T06:30:00.000Z', serviceLine: 'mechanical', totalCost: 1160 };
const retenida: Row = {
  id: 'ret', status: 'Cancelado', serviceLine: 'bodywork', totalCost: 4000, retainedDeposit: 2000,
  cancellationTimestamp: '2026-12-12T22:00:00.000Z',
  payments: [{ kind: 'deposit', method: 'Efectivo', amount: 2000 }],
  paint: { orderedAt: '2026-12-11T19:00:00.000Z' }, serviceItems: [],
};
// Canceló con la pintura sin pedir: el anticipo se devolvió y no es ingreso.
const devuelta: Row = { ...retenida, id: 'dev', retainedDeposit: undefined, depositRefunded: true, paint: {} };
// Estaba entregada y se canceló después: ni orden entregada ni anticipo retenido.
const entregadaCancelada: Row = { ...entregada, id: 'ent-can', status: 'Cancelado', cancellationTimestamp: '2026-12-13T18:00:00.000Z' };

describe('cron del tablero: órdenes que suman (D31, pendiente de los cortes 17 y 21)', () => {
  it('mergeById une las dos consultas sin repetir la orden', () => {
    expect(mergeById([entregada, retenida], [retenida, devuelta]).map((r) => r.id)).toEqual(['ent', 'ret', 'dev']);
  });

  it('cuenta la entregada por su entrega y el anticipo retenido por su cancelación, una vez cada orden', () => {
    const entries = serviceRevenueEntries([entregada, retenida, devuelta, entregadaCancelada, retenida, entregada], NO_COSTS, monthOf);
    expect(entries.map((e) => [e.service.id, e.monthKey, e.line, e.retainedDeposit, e.metrics.revenue])).toEqual([
      ['ent', '2026-12', 'bodywork', false, 5800],
      ['ret', '2026-12', 'bodywork', true, 2000],
    ]);
    const ret = entries[1].metrics;
    expect(ret.cost).toBe(0);
    expect(ret.iva).toBeCloseTo(275.86, 2);
  });

  it('el mes sale de CDMX y una orden sin fecha válida no cuenta', () => {
    const sinFecha: Row = { ...entregada, id: 'sin', deliveryDateTime: null };
    const entries = serviceRevenueEntries([madrugada, sinFecha], NO_COSTS, monthOf);
    expect(entries.map((e) => [e.service.id, e.monthKey, e.line])).toEqual([['mad', '2026-12', 'mechanical']]);
  });

  it('suma lo mismo que el Resumen del mes del cliente (buildMovementRows) para las mismas órdenes', () => {
    const services = [entregada, madrugada, retenida, devuelta, entregadaCancelada];
    const dec = mxMonthRange('2026-12');
    const client = summarizeMonth({ services, sales: [], purchases: [], cash: [], fixedExpenses: [], users: [] }, dec);
    const cron = serviceRevenueEntries(services, NO_COSTS, monthOf).filter((e) => e.monthKey === '2026-12');
    const sum = (list: typeof cron) => Math.round(list.reduce((s, e) => s + e.metrics.revenue, 0) * 100) / 100;
    expect(sum(cron.filter((e) => !e.retainedDeposit))).toBe(client.serviceRevenue);
    expect(sum(cron.filter((e) => e.retainedDeposit))).toBe(client.retainedDeposits);
    expect(cron.filter((e) => e.retainedDeposit)).toHaveLength(client.retainedDepositCount);
  });
});
