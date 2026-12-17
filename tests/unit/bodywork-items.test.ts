// Regresiones del Corte B: H36 (precio de la promoción al cambiar el tratamiento de una pieza).
import { describe, expect, it } from 'vitest';
import { newBodyworkItem, treatmentChangePatch } from '@/app/(app)/servicios/lib/bodywork-items';
import { PROMO } from '@/lib/constants/business';

describe('H36: precio de la promoción al cambiar tratamiento de una pieza', () => {
  it('al pasar una pieza en promo ($2,000) a reemplazo, pintura especial o estructural limpia promo y precio', () => {
    const promoItem = newBodyworkItem('it-1');
    for (const next of ['replacement', 'special_paint', 'structural'] as const) {
      const patch = treatmentChangePatch(promoItem, next);
      expect(patch.clearPromo).toBe(true);
      expect(patch.clearSellingPrice).toBe(true);
      expect(patch.treatment).toBe(next);
      expect(patch.name.length).toBeGreaterThan(0);
    }
  });

  it('si la pieza no estaba en promo o tenía un precio manual distinto al de promo, conserva su precio', () => {
    const manual = { promoApplied: false, sellingPrice: 3500 };
    expect(treatmentChangePatch(manual, 'replacement')).toMatchObject({
      clearPromo: false,
      clearSellingPrice: false,
    });

    const promoWithCustomPrice = { promoApplied: true, sellingPrice: PROMO.pricePerPanelMXN + 500 };
    expect(treatmentChangePatch(promoWithCustomPrice, 'replacement')).toMatchObject({
      clearPromo: true,
      clearSellingPrice: false,
    });
  });

  it('volver a reparación y pintura no limpia nada', () => {
    const patch = treatmentChangePatch(newBodyworkItem('it-1'), 'repair_paint');
    expect(patch.clearPromo).toBe(false);
    expect(patch.clearSellingPrice).toBe(false);
  });
});
