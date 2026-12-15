import { describe, it, expect } from 'vitest';
import {
  getCardCommissionRate,
  calcCardCommission,
  calculateSaleProfit,
  CARD_RATE,
  CARD_MSI_3_RATE,
  CARD_MSI_6_RATE,
} from '@/lib/money-helpers';
import type { InventoryItem } from '@/types';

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
    const profit = calculateSaleProfit(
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
    const profit = calculateSaleProfit(
      {
        items: [{ inventoryItemId: 'item-1', itemId: 'item-1', itemName: 'Aceite', unitPrice: 250, quantity: 2, total: 500 }],
        totalAmount: 500,
        payments: [{ method: 'Tarjeta', amount: 500 }],
      },
      inventory
    );
    expect(profit).toBeCloseTo(239.7, 2);
  });
});
