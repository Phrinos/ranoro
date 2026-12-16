import { describe, expect, it } from 'vitest';
import type { OilType, PricingGroup, ServiceTemplate } from '@/types';
import { calcServicePrice } from '@/app/(app)/listadeprecios/lib/pricing-calc';
import { applyOilChanges, diffOils, hasOilChanges, oilUsage, planPartTypeSeed } from '@/lib/pricing/catalog';

const oil = (id: string, extra: Partial<OilType> = {}): OilType => ({ id, name: `Aceite ${id}`, brand: 'Mobil', costPerLiter: 100, pricePerLiter: 150, ...extra });

const group = (services: ServiceTemplate[]): PricingGroup => ({
  id: 'g1',
  name: 'NISSAN VERSA',
  vehicles: [],
  oilCapacityLiters: 4,
  parts: [{ id: 'p1', typeName: 'Filtro', brand: 'Fram', cost: 33.333, price: 66.666, unit: 'pieza' }],
  services,
});

const service = (components: ServiceTemplate['components']): ServiceTemplate => ({ id: 's1', name: 'Afinación', laborCost: 100, laborPrice: 200, components });

describe('calcServicePrice (CAT-16)', () => {
  it('un insumo o aceite que ya no existe sale como línea faltante y marca el trabajo', () => {
    const result = calcServicePrice(
      group([]),
      service([
        { type: 'part', partId: 'p1', quantity: 1 },
        { type: 'part', partId: 'borrado', partName: 'Bujía', quantity: 1 },
        { type: 'oil', oilId: 'viejo', oilName: 'Sintético', useOilCapacity: true },
      ]),
      [oil('o1')],
    );
    expect(result.hasMissing).toBe(true);
    expect(result.lines).toHaveLength(3);
    expect(result.lines.filter((l) => l.missing).map((l) => l.description)).toEqual(['Insumo faltante: Bujía', 'Aceite faltante: Sintético']);
    expect(result.totalPrice).toBe(266.67);
  });

  it('sin faltantes no marca nada y redondea cada línea y el total a 2 decimales', () => {
    const result = calcServicePrice(
      group([]),
      service([
        { type: 'part', partId: 'p1', quantity: 3 },
        { type: 'oil', oilId: 'o1', useOilCapacity: true },
      ]),
      [oil('o1', { pricePerLiter: 33.333, costPerLiter: 10.005 })],
    );
    expect(result.hasMissing).toBe(false);
    expect(result.lines.map((l) => l.total)).toEqual([200, 133.33]);
    expect(result.totalPrice).toBe(533.33);
    expect(result.totalCost).toBe(240.02);
    expect(result.margin).toBe(293.31);
  });

  it('un grupo sin arreglo de insumos no revienta', () => {
    const g = { ...group([]), parts: undefined } as unknown as PricingGroup;
    expect(calcServicePrice(g, service([{ type: 'part', partId: 'p1' }]), []).hasMissing).toBe(true);
  });
});

describe('aceites: borrador contra base y fusión por id (CAT-31)', () => {
  const base = [oil('a'), oil('b')];

  it('diffOils detecta altas, ediciones y bajas contra la base', () => {
    const draft = [oil('a', { pricePerLiter: 999 }), oil('c')];
    const changes = diffOils(base, draft);
    expect(changes.upserts.map((o) => o.id)).toEqual(['a', 'c']);
    expect(changes.removedIds).toEqual(['b']);
    expect(hasOilChanges(diffOils(base, [...base]))).toBe(false);
  });

  it('applyOilChanges conserva lo que otro usuario agregó mientras tanto', () => {
    const stored = [oil('a'), oil('b'), oil('z-ajeno')];
    const merged = applyOilChanges(stored, diffOils(base, [oil('a', { pricePerLiter: 999 }), oil('c')]));
    expect(merged.map((o) => o.id)).toEqual(['a', 'z-ajeno', 'c']);
    expect(merged[0].pricePerLiter).toBe(999);
  });

  it('un aceite borrado y editado a la vez no reaparece', () => {
    expect(applyOilChanges([oil('a')], { upserts: [oil('a')], removedIds: ['a'] })).toEqual([]);
  });
});

describe('oilUsage (CAT-16)', () => {
  it('nombra los trabajos que usan el aceite', () => {
    const g = group([service([{ type: 'oil', oilId: 'o1' }])]);
    expect(oilUsage([g], 'o1')).toEqual(['Afinación (NISSAN VERSA)']);
    expect(oilUsage([g], 'otro')).toEqual([]);
  });
});

describe('planPartTypeSeed (CAT-32)', () => {
  it('numera consecutivo desde los existentes y omite los que ya están', () => {
    const plan = planPartTypeSeed([{ name: 'Bujía Cobre' }, { name: 'X' }], [
      { name: 'Bujía Cobre', unit: 'pieza' },
      { name: 'A', unit: 'par' },
      { name: 'B', unit: 'juego' },
    ]);
    expect(plan).toEqual([
      { name: 'A', unit: 'par', order: 2 },
      { name: 'B', unit: 'juego', order: 3 },
    ]);
  });

  it('con todo ya cargado no agrega nada (el doble clic no duplica)', () => {
    expect(planPartTypeSeed([{ name: 'Bujía Cobre' }], [{ name: 'Bujía Cobre', unit: 'pieza' }])).toEqual([]);
  });
});
