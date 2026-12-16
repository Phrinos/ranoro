// src/app/(app)/listadeprecios/lib/pricing-calc.ts
import type { PricingGroup, VehiclePart, ServiceTemplate, OilType } from "@/types";
import { round2 } from "@/lib/money";

export interface PriceLine {
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  unitCost: number;
  totalCost: number;
  /** El insumo o aceite que citaba el trabajo ya no existe: la línea vale 0 y el total NO es confiable. */
  missing?: boolean;
}

export interface ServicePriceResult {
  serviceName: string;
  laborPrice: number;
  laborCost: number;
  lines: PriceLine[];
  totalPrice: number;
  totalCost: number;
  margin: number;
  hasMissing: boolean;
}

const missingLine = (what: string, name: string | undefined): PriceLine => ({
  description: `${what} faltante${name ? `: ${name}` : ""}`,
  quantity: 0,
  unitPrice: 0,
  total: 0,
  unitCost: 0,
  totalCost: 0,
  missing: true,
});

export function calcServicePrice(
  group: PricingGroup,
  service: ServiceTemplate,
  oils: OilType[]
): ServicePriceResult {
  const partsMap = new Map<string, VehiclePart>((group.parts ?? []).map(p => [p.id, p]));
  const oilsMap = new Map<string, OilType>(oils.map(o => [o.id, o]));
  const lines: PriceLine[] = [];

  for (const comp of service.components ?? []) {
    if (comp.type === "part" && comp.partId) {
      const part = partsMap.get(comp.partId);
      if (!part) { lines.push(missingLine("Insumo", comp.partName)); continue; }
      const qty = comp.quantity ?? 1;
      lines.push({
        description: `${qty}× ${part.typeName} ${part.brand}${part.partNumber ? ` (${part.partNumber})` : ""}`,
        quantity: qty,
        unitPrice: part.price,
        total: round2(qty * part.price),
        unitCost: part.cost,
        totalCost: round2(qty * part.cost),
      });
    } else if (comp.type === "oil" && comp.oilId) {
      const oil = oilsMap.get(comp.oilId);
      if (!oil) { lines.push(missingLine("Aceite", comp.oilName)); continue; }
      const qty = comp.useOilCapacity ? group.oilCapacityLiters : (comp.oilQuantity ?? 1);
      lines.push({
        description: `${qty}L ${oil.name} ${oil.brand}`,
        quantity: qty,
        unitPrice: oil.pricePerLiter,
        total: round2(qty * oil.pricePerLiter),
        unitCost: oil.costPerLiter,
        totalCost: round2(qty * oil.costPerLiter),
      });
    }
  }

  const partsPrice = round2(lines.reduce((s, l) => s + l.total, 0));
  const partsCost = round2(lines.reduce((s, l) => s + l.totalCost, 0));
  const totalPrice = round2(service.laborPrice + partsPrice);
  const totalCost = round2(service.laborCost + partsCost);

  return {
    serviceName: service.name,
    laborPrice: service.laborPrice,
    laborCost: service.laborCost,
    lines,
    totalPrice,
    totalCost,
    margin: round2(totalPrice - totalCost),
    hasMissing: lines.some(l => l.missing),
  };
}

/** Para las pantallas: un grupo con datos incompletos no tumba la lista, pero queda en el log. */
export function tryCalcServicePrice(group: PricingGroup, service: ServiceTemplate, oils: OilType[]): ServicePriceResult | null {
  try {
    return calcServicePrice(group, service, oils);
  } catch (error) {
    console.warn(`[listadeprecios] no se pudo calcular «${service?.name}» de «${group?.name}»:`, error);
    return null;
  }
}

export function generateGroupName(vehicles: PricingGroup["vehicles"]): string {
  if (!vehicles?.length) return "Nuevo Grupo";
  const makes = [...new Set(vehicles.map(v => v.make))].join("/");
  const models = [...new Set(vehicles.map(v => v.model))].join("/");
  const engines = [...new Set(vehicles.map(v => v.engine).filter(Boolean))];
  const yearFrom = Math.min(...vehicles.map(v => v.yearFrom));
  const yearTo = Math.max(...vehicles.map(v => v.yearTo));
  let name = `${makes} ${models}`;
  if (engines.length) name += ` ${engines.join("/")}`;
  name += ` (${yearFrom}–${yearTo})`;
  return name;
}
