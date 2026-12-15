import { describe, it, expect } from 'vitest';
import { BODYWORK_PANEL_REQUIRED, BODYWORK_TREATMENT_REQUIRED, serviceFormSchema } from '@/schemas/service-form';

type Item = Record<string, unknown>;

function form(serviceLine: 'bodywork' | 'mechanical' | undefined, items: Item[]) {
  return {
    status: 'Cotizacion',
    serviceDate: new Date('2026-12-15T16:00:00.000Z'),
    customerName: 'Cliente',
    vehicleId: 'veh-1',
    ...(serviceLine ? { serviceLine } : {}),
    serviceItems: items,
  };
}

const panelItem = (extra: Item = {}): Item => ({
  name: 'Reparación y pintura',
  itemName: 'Cofre',
  sellingPrice: 2000,
  panel: 'hood',
  treatment: 'repair_paint',
  ...extra,
});

function issues(values: unknown): Array<{ path: string; message: string }> {
  const result = serviceFormSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

describe('esquema de la orden: partidas de carrocería (Corte 9)', () => {
  it('una partida completa con la promoción de $2,000 en reparación y pintura pasa', () => {
    expect(issues(form('bodywork', [panelItem({ promoApplied: true, listPrice: 3200 })]))).toEqual([]);
  });

  it('sin pieza ni tratamiento falla en esa partida, con su mensaje', () => {
    const found = issues(form('bodywork', [panelItem(), panelItem({ panel: null, treatment: undefined })]));
    expect(found).toEqual([
      { path: 'serviceItems.1.panel', message: BODYWORK_PANEL_REQUIRED },
      { path: 'serviceItems.1.treatment', message: BODYWORK_TREATMENT_REQUIRED },
    ]);
  });

  it('la promoción con un tratamiento que no la admite falla', () => {
    for (const treatment of ['replacement', 'special_paint', 'structural']) {
      const found = issues(form('bodywork', [panelItem({ treatment, promoApplied: true })]));
      expect(found).toEqual([{ path: 'serviceItems.0.promoApplied', message: 'La promoción solo aplica a reparación y pintura.' }]);
    }
  });

  it('la promoción a un precio distinto de $2,000 falla', () => {
    for (const sellingPrice of [1800, 2000.01, 2500]) {
      const found = issues(form('bodywork', [panelItem({ sellingPrice, promoApplied: true })]));
      expect(found.map((i) => i.path)).toEqual(['serviceItems.0.sellingPrice']);
      expect(found[0].message).toContain('2,000');
    }
  });

  it('sin promoción el precio es libre y el tratamiento no elegible es válido', () => {
    expect(issues(form('bodywork', [panelItem({ treatment: 'replacement', sellingPrice: 5400, promoApplied: false })]))).toEqual([]);
  });

  it('una pieza o un tratamiento fuera del catálogo no pasan', () => {
    expect(issues(form('bodywork', [panelItem({ panel: 'motor' })])).map((i) => i.path)).toEqual(['serviceItems.0.panel']);
    expect(issues(form('bodywork', [panelItem({ treatment: 'cromado' })])).map((i) => i.path)).toEqual(['serviceItems.0.treatment']);
  });

  it('una orden de mecánica, o sin línea (antes del pivote), no exige pieza ni tratamiento', () => {
    const mechanical = [{ name: 'Afinación', itemName: 'Afinación mayor', sellingPrice: 1800 }];
    expect(issues(form('mechanical', mechanical))).toEqual([]);
    expect(issues(form(undefined, mechanical))).toEqual([]);
  });
});
