// src/app/(app)/servicios/components/ServiceItemCard.tsx
"use client";

import React, { useMemo } from "react";
import { useFormContext, Controller, useWatch } from "react-hook-form";
import type { ServiceFormValues } from "@/schemas/service-form";
import type {
  InventoryItem,
  ServiceTypeRecord,
  User,
} from "@/types";
import { Button } from "@/components/ui/button";
import { FormField, FormItem } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { AlertCircle, Pencil, Trash2 } from "lucide-react";
import { capitalizeWords, formatCurrency, cn } from "@/lib/utils";
import type { ItemFormValues as InventoryItemFormValues } from "../../punto-de-venta/components/dialogs/item-dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { serviceAbilities } from "@/lib/service-permissions";
import { round2, splitIva } from "@/lib/money";
import { ServiceSuppliesArray } from "./ServiceSuppliesArray";

const toNumber = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const n = Number(String(v).replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

interface ServiceItemCardProps {
  serviceIndex: number;
  removeServiceItem: (index: number) => void;
  isReadOnly?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  inventoryItems: InventoryItem[];
  serviceTypes: ServiceTypeRecord[];
  technicians: User[];
  mode: "service" | "quote";
  onNewInventoryItemCreated: (formData: InventoryItemFormValues) => Promise<InventoryItem>;
  categories: any[];
  suppliers: any[];
}

export function ServiceItemCard({
  serviceIndex,
  removeServiceItem,
  isReadOnly,
  isCollapsed,
  onToggleCollapse,
  inventoryItems,
  serviceTypes,
  technicians,
  mode,
  onNewInventoryItemCreated,
  categories,
  suppliers,
}: ServiceItemCardProps) {
  const { control, formState: { errors } } = useFormContext<ServiceFormValues>();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const canViewCosts = permissions.has("inventory:view_costs");
  const canViewProfit = serviceAbilities(permissions, currentUser?.role).viewProfits;

  const sellingPrice = useWatch({ control, name: `serviceItems.${serviceIndex}.sellingPrice` });
  const serviceTypeStr = useWatch({ control, name: `serviceItems.${serviceIndex}.name` });
  const itemNameStr = useWatch({ control, name: `serviceItems.${serviceIndex}.itemName` });
  const suppliesUsed = useWatch({ control, name: `serviceItems.${serviceIndex}.suppliesUsed` }) as any[] | undefined;

  const { totalCostOfSupplies, profit } = useMemo(() => {
    const price = toNumber(sellingPrice);
    const supplies = Array.isArray(suppliesUsed) ? suppliesUsed : [];
    const suppliesCost = supplies.reduce((sum, s) => {
      const unit = toNumber((s as any)?.unitPrice);
      const qty = toNumber((s as any)?.quantity);
      return sum + unit * qty;
    }, 0);
    // Utilidad sin IVA (D25), igual que serviceMetrics: precio sin IVA − insumos.
    return { totalCostOfSupplies: suppliesCost, profit: round2(splitIva(price).net - suppliesCost) };
  }, [sellingPrice, suppliesUsed]);

  const serviceItemErrors = errors.serviceItems?.[serviceIndex];
  const missingFields = [serviceItemErrors?.name && "tipo", serviceItemErrors?.itemName && "descripción"].filter(Boolean);

  const sortedServiceTypes = useMemo(
    () => [...serviceTypes].sort((a, b) => a.name.localeCompare(b.name)),
    [serviceTypes]
  );

  const nameId = `service-type-${serviceIndex}`;
  const itemNameId = `service-item-name-${serviceIndex}`;
  const priceId = `service-price-${serviceIndex}`;

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="type-eyebrow">Trabajo {serviceIndex + 1}</p>
          <h4 className="break-words text-base font-bold leading-snug text-foreground">{String(itemNameStr || "Sin nombre")}</h4>
          <p className="text-sm text-muted-foreground">{String(serviceTypeStr || "Tipo no asignado")}</p>
          {isCollapsed && missingFields.length > 0 && (
            <p className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-destructive">
              <AlertCircle className="h-3.5 w-3.5" aria-hidden />
              Falta {missingFields.join(" y ")}
            </p>
          )}
          <p className="pt-1.5">
            <span className="type-figure text-xl text-foreground">{formatCurrency(toNumber(sellingPrice))}</span>
          </p>
        </div>
        {!isReadOnly && (
          <div className="flex shrink-0 items-center gap-2">
            {isCollapsed && (
              <Button type="button" variant="outline" className="h-touch md:h-control" onClick={onToggleCollapse} aria-expanded={false}>
                <Pencil className="mr-2 h-4 w-4" aria-hidden />
                Editar trabajo
              </Button>
            )}
            {!isCollapsed && onToggleCollapse && (
              <Button type="button" variant="outline" className="h-touch md:h-control" onClick={onToggleCollapse} aria-expanded>
                Minimizar
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-touch text-destructive hover:bg-destructive-soft hover:text-destructive md:size-control"
              onClick={() => removeServiceItem(serviceIndex)}
              title="Eliminar trabajo"
              aria-label={`Eliminar trabajo #${serviceIndex + 1}`}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        )}
      </div>

      {!isCollapsed && (
        <div className="mt-4 space-y-4 border-t pt-4">
          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_9rem]">
            <FormField
              control={control}
              name={`serviceItems.${serviceIndex}.name`}
              render={({ field }) => (
                <FormItem>
                  <Label htmlFor={nameId} className={cn(serviceItemErrors?.name && "text-destructive")}>Tipo de servicio</Label>
                  <Select onValueChange={field.onChange} value={field.value ?? ""} disabled={isReadOnly}>
                    <SelectTrigger
                      id={nameId}
                      className={cn(serviceItemErrors?.name && "border-destructive")}
                      aria-invalid={!!serviceItemErrors?.name}
                    >
                      <SelectValue placeholder="Tipo..." />
                    </SelectTrigger>
                    <SelectContent>
                      {sortedServiceTypes.map((t) => (
                        <SelectItem key={t.id} value={t.name}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {serviceItemErrors?.name?.message && (
                    <p className="text-xs font-medium text-destructive">{serviceItemErrors.name.message}</p>
                  )}
                </FormItem>
              )}
            />

            <FormField
              control={control}
              name={`serviceItems.${serviceIndex}.itemName`}
              render={({ field }) => (
                <FormItem>
                  <Label htmlFor={itemNameId} className={cn(serviceItemErrors?.itemName && "text-destructive")}>
                    Nombre del servicio
                  </Label>
                  <Input
                    placeholder="Descripción específica..."
                    {...field}
                    id={itemNameId}
                    disabled={isReadOnly}
                    onChange={(e) => field.onChange(capitalizeWords(e.target.value))}
                    error={!!serviceItemErrors?.itemName}
                  />
                  {serviceItemErrors?.itemName?.message && (
                    <p className="text-xs font-medium text-destructive">{serviceItemErrors.itemName.message}</p>
                  )}
                </FormItem>
              )}
            />

            <Controller
              control={control}
              name={`serviceItems.${serviceIndex}.sellingPrice`}
              render={({ field }) => (
                <FormItem>
                  <Label htmlFor={priceId}>Precio al cliente</Label>
                  <Input
                    id={priceId}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    placeholder="0.00"
                    disabled={isReadOnly}
                    value={field.value ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      field.onChange(raw === "" ? null : parseFloat(raw));
                    }}
                    onBlur={field.onBlur}
                  />
                </FormItem>
              )}
            />
          </div>

          <div>
            <h5 className="mb-2 text-sm font-semibold">Insumos para este servicio</h5>
            <ServiceSuppliesArray
              serviceIndex={serviceIndex}
              control={control}
              inventoryItems={inventoryItems}
              onNewInventoryItemCreated={onNewInventoryItemCreated}
              categories={categories}
              suppliers={suppliers}
              isReadOnly={isReadOnly}
            />
          </div>

          <dl className="space-y-1 border-t pt-3 text-sm">
            <div className="flex items-center justify-between gap-3 text-base font-semibold">
              <dt>Total del trabajo</dt>
              <dd className="type-figure text-lg">{formatCurrency(sellingPrice as any)}</dd>
            </div>
            {canViewCosts && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Costo de insumos</dt>
                <dd className="tabular-nums text-muted-foreground">-{formatCurrency(totalCostOfSupplies)}</dd>
              </div>
            )}
            {canViewProfit && (
              <div className="flex items-center justify-between gap-3 border-t pt-1 text-base">
                <dt className="font-semibold text-success">Utilidad (sin IVA)</dt>
                <dd className="type-figure text-lg text-success">{formatCurrency(profit)}</dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </Card>
  );
}

export default ServiceItemCard;
