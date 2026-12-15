// src/app/(app)/servicios/lib/bodywork-items.ts
import { nanoid } from "nanoid";
import { getTreatment } from "@/lib/bodywork";
import { PROMO } from "@/lib/constants/business";
import type { ServiceItem } from "@/schemas/service-form";

/** Una pieza nueva arranca en el caso de la promoción (D7): reparación y pintura a $2,000; el asesor elige la pieza. */
export function newBodyworkItem(id: string = `item_${nanoid(6)}`): ServiceItem {
  return {
    id,
    name: getTreatment("repair_paint")?.label ?? "",
    itemName: "",
    sellingPrice: PROMO.pricePerPanelMXN,
    suppliesUsed: [],
    treatment: "repair_paint",
    promoApplied: true,
    listPrice: null,
  };
}
