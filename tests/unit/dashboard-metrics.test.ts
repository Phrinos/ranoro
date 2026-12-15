import { describe, expect, it } from 'vitest';
import { bodyPanelCount, currentStage, incomeFromRows, onTimeDeliveries, workshopKpis } from '@/lib/dashboard-metrics';
import { buildMovementRows, movementTotals } from '@/lib/finance-reports';
import { mxDayRange } from '@/lib/date-mx';

const DAY = '2026-12-15';
const at = (hora: string, day = DAY) => `${day}T${hora}:00-06:00`;
const NOW = new Date(at('12:00'));

const pieza = (panel: string, treatment = 'repair_paint', sellingPrice = 2000) => ({ panel, treatment, sellingPrice });

const enTaller = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  folio: id.toUpperCase(),
  serviceLine: 'bodywork',
  status: 'En Taller',
  vehicle: { make: 'Kia', model: 'Rio', year: 2021, licensePlate: 'ABC-123' },
  serviceItems: [pieza('hood'), pieza('front_bumper'), { name: 'Mano de obra extra', sellingPrice: 300 }],
  ...extra,
});

describe('piezas y etapas del taller', () => {
  it('cuenta como pieza solo las partidas con una pieza del catálogo', () => {
    expect(bodyPanelCount(enTaller('a'))).toBe(2);
    expect(bodyPanelCount({ serviceItems: [{ panel: 'no-existe' }, { panel: 'roof', treatment: 'replacement' }] })).toBe(1);
    expect(bodyPanelCount({})).toBe(0);
  });

  it('una orden sin etapa guardada está en Recepción', () => {
    expect(currentStage({})).toBe('reception');
    expect(currentStage({ bodyworkStage: 'paint' })).toBe('paint');
    expect(currentStage({ bodyworkStage: 'algo-viejo' })).toBe('reception');
  });

  it('suma piezas y vehículos de carrocería En Taller, por etapa; lo demás no cuenta', () => {
    const active = [
      enTaller('a', { bodyworkStage: 'paint' }),
      enTaller('b', { bodyworkStage: 'paint', serviceItems: [pieza('roof')] }),
      enTaller('c'),
      { id: 'mec', status: 'En Taller', serviceItems: [pieza('hood')] },
      { id: 'aut', serviceLine: 'bodywork', status: 'Autorizado', serviceItems: [pieza('hood')], payments: [{ kind: 'deposit', amount: 1000 }] },
      { id: 'ing', serviceLine: 'bodywork', status: 'Agendado', serviceItems: [], payments: [{ kind: 'deposit', amount: 1000 }] },
      { id: 'val', serviceLine: 'bodywork', status: 'Agendado', serviceItems: [] },
      { id: 'cot', serviceLine: 'bodywork', status: 'Cotizacion', serviceItems: [pieza('hood')] },
    ];
    const k = workshopKpis(active, NOW);
    expect(k.piecesInProcess).toBe(5);
    expect(k.vehiclesInShop).toBe(3);
    expect(k.awaitingIntake).toBe(2);
    expect(k.byStage).toHaveLength(10);
    expect(k.byStage.find((s) => s.id === 'paint')).toMatchObject({ vehicles: 2, pieces: 3 });
    expect(k.byStage.find((s) => s.id === 'reception')).toMatchObject({ vehicles: 1, pieces: 2 });
    expect(k.byStage.reduce((sum, s) => sum + s.vehicles, 0)).toBe(k.vehiclesInShop);
  });

  it('ordena las fechas compromiso de la más urgente a la más lejana y cuenta las vencidas', () => {
    const active = [
      enTaller('lejos', { promisedDeliveryDate: '2026-12-22' }),
      enTaller('vencida', { promisedDeliveryDate: '2026-12-12' }),
      enTaller('hoy', { promisedDeliveryDate: DAY }),
      enTaller('sin-promesa'),
    ];
    const k = workshopKpis(active, NOW);
    expect(k.promises.map((p) => [p.id, p.tone])).toEqual([
      ['vencida', 'late'],
      ['hoy', 'today'],
      ['lejos', 'on-track'],
    ]);
    expect(k.latePromises).toBe(1);
    expect(k.promises[0].vehicle).toBe('Kia Rio 2021 · ABC-123');
  });
});

describe('entregas a tiempo frente a la fecha compromiso', () => {
  const entregada = (id: string, promise: string | undefined, delivered: string, extra: Record<string, unknown> = {}) => ({
    id, serviceLine: 'bodywork', status: 'Entregado', promisedDeliveryDate: promise, deliveryDateTime: delivered, ...extra,
  });

  it('a tiempo si el día de entrega en CDMX no pasa del comprometido', () => {
    const k = onTimeDeliveries([
      entregada('a', '2026-12-15', at('19:30')),
      entregada('b', '2026-12-15', at('10:00', '2026-12-14')),
      entregada('c', '2026-12-12', at('10:00')),
      entregada('sin-promesa', undefined, at('10:00')),
      entregada('mecanica', '2026-12-20', at('10:00'), { serviceLine: 'mechanical' }),
      { id: 'cancelada', serviceLine: 'bodywork', status: 'Cancelado', promisedDeliveryDate: '2026-12-20' },
    ]);
    expect(k).toEqual({ delivered: 3, onTime: 2, late: 1, rate: 67 });
  });

  it('sin entregas que medir no inventa porcentaje', () => {
    expect(onTimeDeliveries([])).toEqual({ delivered: 0, onTime: 0, late: 0, rate: null });
  });
});

describe('ingresos del tablero = las mismas filas que Caja › Movimientos', () => {
  const range = mxDayRange(DAY);
  const input = {
    services: [
      { id: 's1', folio: 'A', status: 'Entregado', totalCost: 1160, deliveryDateTime: at('11:00'), payments: [{ method: 'Efectivo', amount: 1160 }], serviceItems: [] },
      {
        id: 'ret', folio: 'B', status: 'Cancelado', serviceLine: 'bodywork', totalCost: 4000, retainedDeposit: 2000,
        cancellationTimestamp: at('16:00'), paint: { orderedAt: at('10:00', '2026-12-11') },
        payments: [{ kind: 'deposit', method: 'Efectivo', amount: 2000, date: at('10:00', '2026-12-10') }], serviceItems: [],
      },
    ],
    sales: [{ id: 'v1', saleDate: at('12:00'), totalAmount: 320, status: 'Completado', totalCost: 100, costBasis: 'frozen', payments: [{ method: 'Efectivo', amount: 320 }] }],
    purchases: [{ id: 'c1', invoiceDate: at('09:00'), invoiceTotal: 500 }],
    cash: [{ id: 'm1', date: at('14:00'), type: 'Entrada', amount: 75, origin: 'manual', concept: 'Venta de chatarra' }],
  };

  it('suma órdenes entregadas, anticipos retenidos y ventas; deja fuera compras y caja manual', () => {
    const rows = buildMovementRows(input, range);
    const k = incomeFromRows(rows);
    expect(k).toEqual({
      revenue: 1160 + 2000 + 320,
      profit: 2900, // 1000 + 1724.14 + 175.86
      services: 1160,
      serviceCount: 1,
      retainedDeposits: 2000,
      retainedCount: 1,
      sales: 320,
      saleCount: 1,
    });
    // Movimientos incluye además la entrada manual; la utilidad de documentos es la misma.
    const totals = movementTotals(rows);
    expect(totals.income).toBe(k.revenue + 75);
    expect(totals.profit).toBe(k.profit);
  });
});
