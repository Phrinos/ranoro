// src/app/(app)/servicios/lib/bodywork-items.ts
import { nanoid } from "nanoid";
import { getTreatment, isPromoEligible } from "@/lib/bodywork";
import { PROMO } from "@/lib/constants/business";
import { toNumber } from "@/lib/money";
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

export interface TreatmentChangePatch {
  treatment: ServiceItem["treatment"];
  name: string;
  clearPromo: boolean;
  /** true cuando el precio seguía siendo el fijo de la promoción y debe limpiarse para capturar el precio real (H36). */
  clearSellingPrice: boolean;
}

/**
 * Cambios al cambiar el tratamiento de una pieza (H36): si deja de ser elegible para la promoción de $2,000, se apaga
 * `promoApplied`, se limpia `listPrice` y se borra el precio promocional para evitar cotizar otro tratamiento a $2,000.
 */
export function treatmentChangePatch(
  current: { promoApplied?: unknown; sellingPrice?: unknown },
  nextTreatment: string,
): TreatmentChangePatch {
  const clearPromo = !isPromoEligible(nextTreatment) && current.promoApplied === true;
  const clearSellingPrice = clearPromo && toNumber(current.sellingPrice) === PROMO.pricePerPanelMXN;
  return {
    treatment: nextTreatment as ServiceItem["treatment"],
    name: getTreatment(nextTreatment)?.label ?? "",
    clearPromo,
    clearSellingPrice,
  };
}
