// src/app/(app)/servicios/lib/order-vehicle.ts
import { inventoryService } from "@/lib/services/inventory.service";
import type { Vehicle } from "@/types";

/**
 * El diálogo de vehículo de la orden sirve para dar de alta y para editar. Editar tiene que ir con el id: sin él,
 * la revisión de placa duplicada encuentra al propio vehículo y rechaza el guardado.
 */
export async function saveVehicleFromOrder(
  data: Partial<Vehicle>,
  editingId?: string | null,
): Promise<{ vehicle: Vehicle; created: boolean }> {
  if (editingId) return { vehicle: await inventoryService.saveVehicle(data, editingId), created: false };
  return { vehicle: await inventoryService.addVehicle(data), created: true };
}
