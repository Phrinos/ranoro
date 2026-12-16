// src/app/(app)/administracion/lib/movement-actions.ts
// «Eliminar» de Movimientos ya no borra documentos: despacha a la reversa de cada tipo, con permiso y bitácora.
// - Orden entregada → cancelService (contra-asiento de sus cobros, regreso del stock y su propio logAudit).
// - Venta → cancelSale.
// - Compra → voidPurchase (anula: resta el stock, cancela la cuenta por pagar y revierte su caja).
// - Movimiento manual → contra-asiento (postReversal); nunca se borra (D25).
// Los cobros, comisiones, abonos y pagos de caja ligados a una orden, venta o compra no se tocan sueltos: se revierten
// con su documento, siempre con contra-asiento (cancelService, cancelSale y voidPurchase).
import type { User } from "@/types";
import type { MovementRow } from "@/lib/finance-reports";
import { cashService } from "@/lib/services/cash.service";
import { purchaseService } from "@/lib/services/purchase.service";
import { saleService } from "@/lib/services/sale.service";
import { serviceService } from "@/lib/services/service.service";
import { isSuperAdminRole } from "@/lib/roles";

export type MovementActionKind = "cancel-service" | "cancel-sale" | "void-purchase" | "reverse-cash";

export interface MovementAction {
  kind: MovementActionKind;
  label: string;
  title: string;
  description: string;
  confirm: string;
  /** Hacen falta TODOS. */
  permissions: string[];
}

export function movementActionFor(row: MovementRow): MovementAction | null {
  // El anticipo retenido es de una orden que ya está cancelada (D31): no hay nada que revertir desde aquí.
  if (row.retainedDeposit) return null;
  switch (row.kind) {
    case "Servicio":
      return {
        kind: "cancel-service",
        label: "Cancelar orden",
        title: "Cancelar orden entregada",
        description: "La orden pasa a Cancelado con el motivo y el stock de insumos regresa al inventario. Sus cobros no se borran: se registra hoy un contra-asiento por cada uno. Si tuvo anticipo, se devuelve solo si la pintura no se había pedido; si ya se pidió, el taller lo retiene.",
        confirm: "Cancelar orden",
        permissions: ["finances:delete_entries", "services:delete"],
      };
    case "Venta":
      return {
        kind: "cancel-sale",
        label: "Cancelar venta",
        title: "Cancelar venta",
        description: "La venta pasa a Cancelado con el motivo y los productos regresan al inventario. Sus cobros y abonos no se borran: se registra hoy un contra-asiento por cada uno.",
        confirm: "Cancelar venta",
        permissions: ["finances:delete_entries", "pos:delete_sale"],
      };
    case "Compra":
      return {
        kind: "void-purchase",
        label: "Anular compra",
        title: "Anular compra",
        description: "La compra pasa a Cancelado con el motivo, se resta del inventario lo comprado y se cancela su cuenta por pagar. Sus salidas de caja no se borran: se registra hoy un contra-asiento por cada una.",
        confirm: "Anular compra",
        permissions: ["finances:delete_entries", "purchases:delete"],
      };
    case "Entrada":
    case "Salida":
      if (row.origin !== "manual" || row.isReversal) return null;
      return {
        kind: "reverse-cash",
        label: "Revertir movimiento",
        title: "Revertir movimiento de caja",
        description: "No se borra: se registra hoy un contra-asiento por el mismo importe y en sentido contrario.",
        confirm: "Registrar reversa",
        permissions: ["finances:delete_entries"],
      };
    default:
      return null;
  }
}

export const canRunAction = (action: MovementAction, permissions: ReadonlySet<string>): boolean =>
  action.permissions.every((p) => permissions.has(p));

/** Ruta del documento al que pertenece un movimiento de caja ligado (para «Ver origen»). */
export function linkedDocumentHref(row: MovementRow): string | null {
  if (!row.relatedId) return null;
  if (row.origin === "service") return `/servicios/${row.relatedId}`;
  if (row.origin === "card_fee") {
    const relatedType = String((row.raw as { relatedType?: unknown }).relatedType ?? "");
    return relatedType === "Servicio" ? `/servicios/${row.relatedId}` : "/punto-de-venta?tab=ventas";
  }
  if (row.origin === "sale") return "/punto-de-venta?tab=ventas";
  if (row.origin === "customer_payment") return "/punto-de-venta?tab=credito";
  if (row.origin === "purchase" || row.origin === "supplier_payment") return "/punto-de-venta?tab=compras";
  return null;
}

export async function runMovementAction(
  row: MovementRow,
  action: MovementAction,
  reason: string,
  actor: User,
  permissions: ReadonlySet<string>,
): Promise<void> {
  if (!canRunAction(action, permissions)) throw new Error("No tienes permiso para esta acción.");
  const why = reason.trim();
  if (!why) throw new Error("Escribe el motivo.");

  switch (action.kind) {
    case "cancel-service":
      // cancelService deja el único registro de auditoría, con el motivo y los contra-asientos.
      await serviceService.cancelService(row.id, {
        reason: why,
        actor: { id: actor.id, name: actor.name },
        allowDelivered: true,
      });
      return;
    case "cancel-sale":
      // Una venta de otro día solo la cancela el Superadministrador (D25; las reglas lo exigen igual).
      await saleService.cancelSale(row.id, { reason: why, actor: { id: actor.id, name: actor.name }, allowPastDays: isSuperAdminRole(actor.role) });
      return;
    case "void-purchase":
      await purchaseService.voidPurchase(row.id, { reason: why, actor: { id: actor.id, name: actor.name } });
      return;
    case "reverse-cash":
      await cashService.postReversal(row.id, { reason: why, actor: { id: actor.id, name: actor.name } });
      return;
  }
}
