import { inventoryService } from "@/lib/services";
import type { InventoryItem } from "@/types";
import type { ItemFormValues } from "@/app/(app)/punto-de-venta/components/dialogs/item-dialog";

/** Alta de un insumo desde el editor de órdenes, por la capa de servicios (sanea y pone fechas). Un servicio no lleva stock. */
export function createInventoryItemFromForm(values: ItemFormValues): Promise<InventoryItem> {
  return inventoryService.addItem({ ...values, stock: values.isService ? 0 : (values.stock ?? 0) });
}
