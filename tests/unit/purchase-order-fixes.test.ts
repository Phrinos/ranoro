// Regresiones del Corte A en compras, inventario y POS:
// - C18-STOCK-DUP: dar de alta un artículo desde una compra nace en stock 0 con actor real para no duplicarlo al comprar.
// - C18-VENCE-MIN: en compras a crédito el vencimiento no puede ser anterior a la fecha de compra.
// - C19-SALE-CANCEL-TIPO: SaleReceipt tipa cancellationReason y cancellationTimestamp.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaleReceipt, Supplier } from '@/types';
import { pickerDateFromDayKey } from '@/lib/date-mx';
import { registerPurchaseSchema } from '@/schemas/register-purchase-schema';

const mocks = vi.hoisted(() => ({
  saveItem: vi.fn(),
}));

vi.mock('@/lib/services', () => ({
  inventoryService: { saveItem: mocks.saveItem },
}));

import { createInventoryItemFromForm } from '@/app/(app)/servicios/components/new-inventory-item';

const ITEM_VALUES = {
  name: '  Primer automotriz 1L  ',
  sku: 'PRM-01',
  description: 'Base gris',
  category: 'Pintura',
  brand: 'PPG',
  isService: false,
  unitType: 'litro',
  costPrice: 320,
  salePrice: 480,
  stock: 5,
  lowStockThreshold: 2,
  supplierId: 'sup-1',
  supplierName: '',
};

const SUPPLIERS: Supplier[] = [{ id: 'sup-1', name: 'Pinturas del Norte' }];
const ACTOR = { id: 'usr-1', name: 'Alberto' };

beforeEach(() => {
  mocks.saveItem.mockReset().mockResolvedValue('inv-99');
});

describe('C18-STOCK-DUP: alta de insumo desde orden y compra', () => {
  it('desde una compra (initialStockZero) guarda stock 0 con actor real para que la compra sume una sola vez', async () => {
    const created = await createInventoryItemFromForm(ITEM_VALUES, ACTOR, {
      initialStockZero: true,
      suppliers: SUPPLIERS,
    });

    expect(mocks.saveItem).toHaveBeenCalledTimes(1);
    expect(mocks.saveItem).toHaveBeenCalledWith(
      expect.objectContaining({
        name: ITEM_VALUES.name,
        stock: 0,
        supplierId: 'sup-1',
        supplierName: 'Pinturas del Norte',
      }),
      undefined,
      ACTOR,
    );
    expect(created).toMatchObject({
      id: 'inv-99',
      name: 'Primer automotriz 1L',
      stock: 0,
      quantity: 0,
      supplier: 'Pinturas del Norte',
      costPrice: 320,
      unitPrice: 320,
      salePrice: 480,
      sellingPrice: 480,
    });
  });

  it('desde una partida directa (sin compra) conserva la existencia inicial y pasa el actor', async () => {
    const created = await createInventoryItemFromForm(ITEM_VALUES, ACTOR, { suppliers: SUPPLIERS });
    expect(mocks.saveItem).toHaveBeenCalledWith(expect.objectContaining({ stock: 5 }), undefined, ACTOR);
    expect(created.stock).toBe(5);
    expect(created.quantity).toBe(5);
  });

  it('un servicio siempre se crea con stock 0 aunque traiga stock capturado', async () => {
    const created = await createInventoryItemFromForm({ ...ITEM_VALUES, isService: true, stock: 9 }, ACTOR);
    expect(mocks.saveItem).toHaveBeenCalledWith(expect.objectContaining({ stock: 0, isService: true }), undefined, ACTOR);
    expect(created.stock).toBe(0);
  });
});

describe('C18-VENCE-MIN: fecha mínima de vencimiento en compras a crédito', () => {
  const basePurchase = {
    supplierId: 'sup-1',
    purchaseDate: pickerDateFromDayKey('2026-12-16'),
    items: [{ inventoryItemId: 'inv-1', itemName: 'Primer', quantity: 2, purchasePrice: 300 }],
    paymentMethod: 'Crédito' as const,
  };

  it('rechaza un vencimiento anterior a la fecha de compra', () => {
    const res = registerPurchaseSchema.safeParse({
      ...basePurchase,
      dueDate: pickerDateFromDayKey('2026-12-15'),
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues).toContainEqual(
        expect.objectContaining({
          path: ['dueDate'],
          message: expect.stringMatching(/anterior a la fecha de compra/i),
        }),
      );
    }
  });

  it('acepta un vencimiento igual o posterior a la fecha de compra', () => {
    expect(
      registerPurchaseSchema.safeParse({ ...basePurchase, dueDate: pickerDateFromDayKey('2026-12-16') }).success,
    ).toBe(true);
    expect(
      registerPurchaseSchema.safeParse({ ...basePurchase, dueDate: pickerDateFromDayKey('2026-12-30') }).success,
    ).toBe(true);
  });

  it('una compra en efectivo no exige vencimiento', () => {
    expect(
      registerPurchaseSchema.safeParse({ ...basePurchase, paymentMethod: 'Efectivo', dueDate: undefined }).success,
    ).toBe(true);
  });
});

describe('C19-SALE-CANCEL-TIPO: campos de cancelación en SaleReceipt', () => {
  it('acepta cancellationReason y cancellationTimestamp con tipos estrictos', () => {
    const cancelled: SaleReceipt = {
      id: 'sale-1',
      totalAmount: 500,
      items: [],
      status: 'Cancelado',
      cancellationReason: 'Error de captura',
      cancellationTimestamp: '2026-12-16T20:00:00.000Z',
      cancelledByUid: 'usr-1',
      cancelledByName: 'Alberto',
    };
    expect(cancelled.cancellationReason).toBe('Error de captura');
    expect(cancelled.cancellationTimestamp).toBe('2026-12-16T20:00:00.000Z');
  });
});
