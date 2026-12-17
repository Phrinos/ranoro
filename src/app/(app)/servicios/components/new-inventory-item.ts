import { inventoryService } from "@/lib/services";
import type { CashActor } from "@/lib/finance-reversal";
import { roundQty } from "@/lib/pos/inventory-math";
import { round2 } from "@/lib/money";
import type { InventoryItem, Supplier } from "@/types";
import type { ItemFormValues } from "@/app/(app)/punto-de-venta/components/dialogs/item-dialog";

export interface CreateInventoryItemOptions {
  /**
   * Desde una compra: la existencia entra al registrar la compra, no al dar de alta el artículo (evita duplicar el
   * stock inicial). El llamador usa `values.stock` como cantidad de la línea comprada.
   */
  initialStockZero?: boolean;
  suppliers?: ReadonlyArray<Supplier>;
}

/** Alta de un insumo desde el editor de órdenes o su compra, por `saveItem` (con autor, movimiento inicial y bitácora). */
export async function createInventoryItemFromForm(
  values: ItemFormValues,
  actor: CashActor | null,
  options: CreateInventoryItemOptions = {},
): Promise<InventoryItem> {
  const initialStock = options.initialStockZero || values.isService ? 0 : roundQty(Math.max(0, values.stock ?? 0));
  const supplierId = values.supplierId && values.supplierId !== "none" ? values.supplierId : "";
  const supplierName = supplierId
    ? values.supplierName?.trim() || options.suppliers?.find((s) => s.id === supplierId)?.name || ""
    : "";

  const id = await inventoryService.saveItem(
    { ...values, supplierId, supplierName, stock: initialStock },
    undefined,
    actor,
  );
  const costPrice = round2(values.costPrice);
  const salePrice = round2(values.salePrice);

  return {
    id,
    name: values.name.trim(),
    category: values.category.trim(),
    supplier: supplierName,
    supplierId,
    supplierName,
    sku: values.sku?.trim() ?? "",
    brand: values.brand?.trim() ?? "",
    description: values.description?.trim() ?? "",
    isService: values.isService === true,
    unitType: values.unitType ?? "",
    stock: initialStock,
    quantity: initialStock,
    costPrice,
    unitPrice: costPrice,
    salePrice,
    sellingPrice: salePrice,
    lowStockThreshold: values.isService ? 0 : roundQty(Math.max(0, values.lowStockThreshold ?? 0)),
  };
}
