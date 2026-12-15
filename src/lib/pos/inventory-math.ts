// src/lib/pos/inventory-math.ts
// Existencias: qué es «sin stock» y «stock bajo», y cómo se suman cantidades repetidas de un mismo artículo.
import { toNumber } from '../money';

interface StockFields {
  stock?: unknown;
  quantity?: unknown;
  isService?: unknown;
  isArchived?: unknown;
  lowStockThreshold?: unknown;
}

/** Un artículo como documento crudo o ya normalizado (InventoryItem, PosInventoryItem): lo mínimo para su stock. */
export type StockLike = StockFields | Record<string, unknown>;

/** Cantidades de inventario con hasta 3 decimales (litros, metros). */
export const roundQty = (v: number): number => Math.round((v + Number.EPSILON) * 1000) / 1000;

export const itemStock = (item: StockLike): number => roundQty(toNumber(item.stock ?? item.quantity));

export const isArchivedItem = (item: StockLike): boolean => item.isArchived === true;

/** Un servicio no tiene existencias; un producto con 0 o menos está agotado. */
export const isOutOfStock = (item: StockLike): boolean => !item.isService && itemStock(item) <= 0;

/** Umbral por defecto cuando el artículo no trae uno (el mismo que usaba la pantalla). */
export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export const isLowStock = (item: StockLike): boolean => {
  if (item.isService || isOutOfStock(item)) return false;
  return itemStock(item) <= toNumber(item.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD);
};

/** Suma por artículo (un artículo repetido en dos renglones se cuenta una vez con la cantidad total). */
export function aggregateQuantities(lines: ReadonlyArray<{ id?: unknown; quantity?: unknown }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of lines) {
    const id = typeof line.id === 'string' ? line.id : '';
    const qty = toNumber(line.quantity);
    if (!id || !(qty > 0)) continue;
    out[id] = roundQty((out[id] ?? 0) + qty);
  }
  return out;
}
