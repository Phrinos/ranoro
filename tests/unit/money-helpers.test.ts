import { describe, it, expect } from 'vitest';
import {
  getCardCommissionRate,
  calcCardCommission,
  inventoryCostsFrom,
  CARD_RATE,
  CARD_MSI_3_RATE,
  CARD_MSI_6_RATE,
} from '@/lib/money-helpers';
import { saleMetrics } from '@/lib/finance-metrics';
import { parseMoney, round2, toNumber } from '@/lib/money';
import type { InventoryItem } from '@/types';

const saleProfit = (sale: Parameters<typeof saleMetrics>[0], inventory: InventoryItem[]) => {
  const m = saleMetrics(sale, inventoryCostsFrom(inventory));
  return round2(m.revenue - m.cost - m.commission);
};

describe('money-helpers', () => {
  it('devuelve las tasas netas correctas de comisión para contado y MSI', () => {
    expect(getCardCommissionRate('Efectivo')).toBe(0);
    expect(getCardCommissionRate('Transferencia')).toBe(0);
    expect(getCardCommissionRate('Tarjeta')).toBe(CARD_RATE);
    expect(getCardCommissionRate('Tarjeta 3 MSI')).toBe(CARD_MSI_3_RATE);
    expect(getCardCommissionRate('Tarjeta MSI')).toBe(CARD_MSI_3_RATE);
    expect(getCardCommissionRate('Tarjeta 6 MSI')).toBe(CARD_MSI_6_RATE);
  });

  it('ya no tiene tasas de 9 a 24 MSI (D25)', () => {
    for (const plazo of ['Tarjeta 9 MSI', 'Tarjeta 12 MSI', 'Tarjeta 18 MSI', 'Tarjeta 24 MSI']) {
      expect(getCardCommissionRate(plazo)).toBe(0);
    }
  });

  it('calcula comisión redondeada a 2 decimales con pagos mixtos', () => {
    const commission = calcCardCommission(2000, [
      { method: 'Efectivo', amount: 1000 },
      { method: 'Tarjeta', amount: 1000 },
    ]);
    expect(commission).toBe(40.6);
  });

  it('descuenta costo de inventario y comisión de tarjeta en SimplifiedSale', () => {
    const inventory = [
      { id: 'item-1', name: 'Aceite 5W-30', unitPrice: 120, sellingPrice: 250 } as InventoryItem,
    ];
    const profit = saleProfit(
      {
        items: [{ itemId: 'item-1', itemName: 'Aceite 5W-30', quantity: 2, total: 500 }],
        totalAmount: 500,
        payments: [{ method: 'Tarjeta', amount: 500 }],
      },
      inventory
    );
    // 500 - (2 * 120) - (500 * 0.0406 = 20.3) = 239.7
    expect(profit).toBeCloseTo(239.7, 2);
  });

  it('descuenta la comisión de los pagos también en ventas con unitPrice (FIN-17)', () => {
    const inventory = [{ id: 'item-1', name: 'Aceite', unitPrice: 120 } as InventoryItem];
    const profit = saleProfit(
      {
        items: [{ inventoryItemId: 'item-1', itemId: 'item-1', itemName: 'Aceite', unitPrice: 250, quantity: 2, total: 500 }],
        totalAmount: 500,
        payments: [{ method: 'Tarjeta', amount: 500 }],
      },
      inventory
    );
    expect(profit).toBeCloseTo(239.7, 2);
  });

  it('inventoryCostsFrom toma costPrice, cae a unitPrice y tolera valores no numéricos', () => {
    const costs = inventoryCostsFrom([
      { id: 'a', costPrice: 50, unitPrice: 90 },
      { id: 'b', unitPrice: 70 },
      { id: 'c', costPrice: 'x' },
      { id: 'd' },
    ]);
    expect([...costs.entries()]).toEqual([['a', 50], ['b', 70], ['c', 0], ['d', 0]]);
  });
});

describe('parseMoney (SHARED-30)', () => {
  it('tolera texto con formato de moneda y datos viejos, y devuelve 0 con lo que no es número', () => {
    expect(parseMoney('$1,200.50')).toBe(1200.5);
    expect(parseMoney('1,200')).toBe(1200);
    expect(parseMoney(' 350 ')).toBe(350);
    expect(parseMoney(99.9)).toBe(99.9);
    for (const v of ['', 'abc', null, undefined, NaN, Infinity, {}, []]) expect(parseMoney(v)).toBe(0);
  });

  it('no es el toNumber estricto: ese devuelve el valor por defecto con texto con formato', () => {
    expect(toNumber('$1,200.50')).toBe(0);
    expect(toNumber('1200.50')).toBe(1200.5);
  });
});
