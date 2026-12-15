// src/lib/money-helpers.ts
// Fachada histórica: la definición vive en src/lib/finance-metrics.ts. Las ganancias de aquí son BRUTAS (con IVA);
// la utilidad que se muestra al usuario es la de finance-metrics (sin IVA, D25).
import type { ServiceRecord, Payment, InventoryItem } from "@/types";
import {
  CARD_RATE,
  CARD_MSI_3_RATE,
  CARD_MSI_6_RATE,
  commissionRate,
  paymentsCommission,
  saleMetrics,
  serviceMetrics,
} from './finance-metrics';
import { round2 } from './money';

export { CARD_RATE, CARD_MSI_3_RATE, CARD_MSI_6_RATE };

export function getCardCommissionRate(method: string | undefined): number {
  return commissionRate(method);
}

export function calcTotalFromItems(items: ServiceRecord["serviceItems"]): number {
  return (items ?? []).reduce((s, i) => s + (Number(i.sellingPrice) || 0), 0);
}

export function calcSuppliesCostFromItems(items: ServiceRecord["serviceItems"], allInventory: InventoryItem[] = []): number {
  if (!Array.isArray(items) || !Array.isArray(allInventory)) return 0;
  const inventoryMap = new Map(allInventory.map(i => [i.id, i.unitPrice]));

  return items
    .flatMap((i) => i.suppliesUsed ?? [])
    .reduce((s, su) => {
      const unitCost = inventoryMap.get(su.supplyId) ?? su.unitPrice ?? 0;
      return s + (Number(unitCost) || 0) * Number(su.quantity || 0);
    }, 0);
}

export function calcCardCommission(total: number, payments?: Payment[], fallbackPayment?: string): number {
  if (payments && payments.length > 0) return paymentsCommission(payments);
  return fallbackPayment ? round2(total * commissionRate(fallbackPayment)) : 0;
}

export function inventoryCostMap(allInventory: readonly InventoryItem[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const inv of allInventory) {
    const cost = Number(inv.costPrice ?? inv.unitPrice ?? 0);
    map.set(inv.id, Number.isFinite(cost) ? cost : 0);
  }
  return map;
}

/**
 * Ganancia BRUTA de una orden (con IVA): total − insumos − comisión.
 * @deprecated Para mostrar utilidad usa `serviceMetrics(...).profit` de finance-metrics (sin IVA, con rótulo).
 */
export function calcEffectiveProfit(s: ServiceRecord, allInventory: InventoryItem[] = []): number {
  const m = serviceMetrics(s, inventoryCostMap(allInventory));
  return round2(m.revenue - m.cost - m.commission);
}

/**
 * Ganancia BRUTA de una venta (con IVA): total − costo − comisión (de sus pagos; antes se ignoraba en las ventas con
 * `unitPrice`, FIN-17).
 * @deprecated Para mostrar utilidad usa `saleMetrics(...).profit` de finance-metrics (sin IVA, con rótulo).
 */
export function calculateSaleProfit(sale: Parameters<typeof saleMetrics>[0], allInventory: InventoryItem[]): number {
  const m = saleMetrics(sale, inventoryCostMap(allInventory));
  return round2(m.revenue - m.cost - m.commission);
}
