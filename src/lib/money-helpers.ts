// src/lib/money-helpers.ts
// Fachada histórica: la definición de las métricas vive en src/lib/finance-metrics.ts (utilidad sin IVA, D25).
import type { ServiceRecord, Payment, InventoryItem } from "@/types";
import {
  CARD_RATE,
  CARD_MSI_3_RATE,
  CARD_MSI_6_RATE,
  commissionRate,
  paymentsCommission,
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
      const unitCost = (su.supplyId ? inventoryMap.get(su.supplyId) : undefined) ?? su.unitPrice ?? 0;
      return s + (Number(unitCost) || 0) * Number(su.quantity || 0);
    }, 0);
}

export function calcCardCommission(total: number, payments?: Payment[], fallbackPayment?: string): number {
  if (payments && payments.length > 0) return paymentsCommission(payments);
  return fallbackPayment ? round2(total * commissionRate(fallbackPayment)) : 0;
}

/** Costo actual por artículo de inventario (costPrice, o unitPrice en documentos viejos). */
export function inventoryCostsFrom(docs: readonly { id: string; costPrice?: unknown; unitPrice?: unknown }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const d of docs) {
    const cost = Number(d.costPrice ?? d.unitPrice ?? 0);
    map.set(d.id, Number.isFinite(cost) ? cost : 0);
  }
  return map;
}
