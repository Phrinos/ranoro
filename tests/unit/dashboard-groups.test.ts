import { describe, it, expect } from 'vitest';
import { panelStats, serviceLineStats, type RevenueEntry } from '../../functions/src/dashboard-groups';

const MONTHS = [
  { key: '2026-10', name: 'oct 26' },
  { key: '2026-11', name: 'nov 26' },
  { key: '2026-12', name: 'dic 26' },
];

describe('tablero: ingreso por línea de servicio (Corte 9)', () => {
  it('suma por línea y por mes, con «Ventas POS» aparte y las tres líneas siempre presentes', () => {
    const entries: RevenueEntry[] = [
      { monthKey: '2026-12', line: 'bodywork', revenue: 2000 },
      { monthKey: '2026-12', line: 'bodywork', revenue: 4000.005 },
      { monthKey: '2026-11', line: 'mechanical', revenue: 850 },
      { monthKey: '2026-12', line: 'pos', revenue: 120.5 },
      // Fuera de la ventana del tablero: no cuenta.
      { monthKey: '2026-09', line: 'bodywork', revenue: 9999 },
    ];
    const stats = serviceLineStats(entries, MONTHS);

    expect(stats.totals).toEqual([
      { line: 'bodywork', name: 'Enderezado y pintura', revenue: 6000.01, count: 2 },
      { line: 'mechanical', name: 'Mecánica', revenue: 850, count: 1 },
      { line: 'pos', name: 'Ventas POS', revenue: 120.5, count: 1 },
    ]);
    expect(stats.byMonth).toEqual([
      { month: '2026-10', name: 'oct 26', bodywork: 0, mechanical: 0, pos: 0 },
      { month: '2026-11', name: 'nov 26', bodywork: 0, mechanical: 850, pos: 0 },
      { month: '2026-12', name: 'dic 26', bodywork: 6000.01, mechanical: 0, pos: 120.5 },
    ]);
  });

  it('sin movimientos devuelve ceros, no un arreglo vacío', () => {
    const stats = serviceLineStats([], MONTHS);
    expect(stats.totals.map((t) => [t.line, t.revenue, t.count])).toEqual([
      ['bodywork', 0, 0],
      ['mechanical', 0, 0],
      ['pos', 0, 0],
    ]);
    expect(stats.byMonth).toHaveLength(3);
  });
});

describe('tablero: ingreso y conteo por pieza (Corte 9)', () => {
  it('agrupa las partidas con pieza, con la etiqueta del catálogo, de mayor a menor ingreso', () => {
    const services = [
      {
        serviceLine: 'bodywork',
        serviceItems: [
          { panel: 'hood', sellingPrice: 2000 },
          { panel: 'front_bumper', sellingPrice: 3500 },
          { name: 'Lavado', sellingPrice: 150 },
        ],
      },
      {
        serviceLine: 'bodywork',
        serviceItems: [
          { panel: 'hood', sellingPrice: '2000' },
          { panel: 'pieza_retirada', sellingPrice: 900 },
          { panel: 'front_door_left', sellingPrice: null, price: 1800 },
          { panel: '', sellingPrice: 700 },
          null,
        ],
      },
      { serviceItems: 'no es lista' },
    ];

    expect(panelStats(services)).toEqual([
      { panel: 'hood', name: 'Cofre', revenue: 4000, count: 2 },
      { panel: 'front_bumper', name: 'Defensa delantera', revenue: 3500, count: 1 },
      { panel: 'front_door_left', name: 'Puerta delantera izquierda', revenue: 1800, count: 1 },
      { panel: 'other', name: 'Otra pieza', revenue: 900, count: 1 },
    ]);
  });

  it('con el mismo ingreso ordena por conteo y luego por el orden del catálogo', () => {
    const services = [
      { serviceItems: [{ panel: 'roof', sellingPrice: 1000 }, { panel: 'hood', sellingPrice: 1000 }] },
      { serviceItems: [{ panel: 'pickup_bed', sellingPrice: 500 }, { panel: 'pickup_bed', sellingPrice: 500 }] },
    ];
    expect(panelStats(services).map((p) => p.panel)).toEqual(['pickup_bed', 'hood', 'roof']);
  });

  it('órdenes sin partidas de carrocería no aportan piezas', () => {
    expect(panelStats([{ serviceItems: [{ name: 'Afinación', sellingPrice: 1200 }] }])).toEqual([]);
  });
});
