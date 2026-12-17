// src/app/(app)/servicios/components/BodyworkItemCard.tsx
"use client";

import React, { useMemo, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import type { ServiceFormValues } from "@/schemas/service-form";
import type { InventoryCategory, InventoryItem, Supplier } from "@/types";
import type { ItemFormValues as InventoryItemFormValues } from "../../punto-de-venta/components/dialogs/item-dialog";
import { Button } from "@/components/ui/button";
import { FormField, FormItem } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { AlertCircle, Clock, PackageCheck, Pencil, Trash2, Truck, type LucideIcon } from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import { BODY_PANELS, TREATMENTS, getBodyPanel, getTreatment, isPromoEligible } from "@/lib/bodywork";
import { REPLACEMENT_TREATMENT, SUPPLY_STATUSES, SUPPLY_STATUS_LABELS, supplyStatusOf, type SupplyStatus } from "@/lib/bodywork-flow";
import { PROMO } from "@/lib/constants/business";
import { round2, splitIva, toNumber } from "@/lib/money";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { serviceAbilities } from "@/lib/service-permissions";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ServiceSuppliesArray } from "./ServiceSuppliesArray";
import { treatmentChangePatch } from "../lib/bodywork-items";

const PROMO_PRICE = PROMO.pricePerPanelMXN;

// Abasto de la pieza nueva con los tokens de estado: recibida (éxito), pedida (en camino), pendiente (en espera).
const SUPPLY_TONES: Record<SupplyStatus, { variant: "success" | "blue" | "waiting"; icon: LucideIcon }> = {
  recibida: { variant: "success", icon: PackageCheck },
  pedida: { variant: "blue", icon: Truck },
  pendiente: { variant: "waiting", icon: Clock },
};

interface BodyworkItemCardProps {
  serviceIndex: number;
  removeServiceItem: (index: number) => void;
  isReadOnly?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  inventoryItems: InventoryItem[];
  onNewInventoryItemCreated: (formData: InventoryItemFormValues) => Promise<InventoryItem>;
  categories: InventoryCategory[];
  suppliers: Supplier[];
}

/**
 * Partida de una orden de carrocería (PIVOT-22, D7): una pieza con su tratamiento. El tipo (`name`) es la etiqueta del
 * tratamiento y la descripción (`itemName`) arranca con la de la pieza. Con la promoción la pieza cuesta $2,000 con
 * IVA incluido y el precio queda fijo; el precio regular es opcional y solo sirve para mostrar el ahorro.
 */
export function BodyworkItemCard({
  serviceIndex,
  removeServiceItem,
  isReadOnly,
  isCollapsed,
  onToggleCollapse,
  inventoryItems,
  onNewInventoryItemCreated,
  categories,
  suppliers,
}: BodyworkItemCardProps) {
  const { control, setValue, getValues, formState: { errors } } = useFormContext<ServiceFormValues>();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const canViewCosts = permissions.has("inventory:view_costs");
  const canViewProfit = serviceAbilities(permissions, currentUser?.role).viewProfits;
  const [confirmRemove, setConfirmRemove] = useState(false);

  const base = `serviceItems.${serviceIndex}` as const;
  const panel = useWatch({ control, name: `${base}.panel` });
  const treatment = useWatch({ control, name: `${base}.treatment` });
  const promoApplied = useWatch({ control, name: `${base}.promoApplied` }) === true;
  const sellingPrice = useWatch({ control, name: `${base}.sellingPrice` });
  const listPrice = useWatch({ control, name: `${base}.listPrice` });
  const itemName = useWatch({ control, name: `${base}.itemName` });
  const suppliesUsed = useWatch({ control, name: `${base}.suppliesUsed` });
  const supplyStatus = useWatch({ control, name: `${base}.supplyStatus` });
  const isReplacement = treatment === REPLACEMENT_TREATMENT;
  const supplyLabel = SUPPLY_STATUS_LABELS[supplyStatusOf({ supplyStatus })];

  const eligible = isPromoEligible(treatment);
  const panelLabel = getBodyPanel(panel)?.label;
  const treatmentLabel = getTreatment(treatment)?.label;

  const { suppliesCost, profit } = useMemo(() => {
    const supplies = Array.isArray(suppliesUsed) ? suppliesUsed : [];
    const cost = supplies.reduce((sum, s) => sum + toNumber(s?.unitPrice) * toNumber(s?.quantity), 0);
    return { suppliesCost: cost, profit: round2(splitIva(toNumber(sellingPrice)).net - cost) };
  }, [sellingPrice, suppliesUsed]);

  const itemErrors = errors.serviceItems?.[serviceIndex];
  const errorOf = (field: "panel" | "treatment" | "promoApplied" | "sellingPrice" | "listPrice" | "itemName"): string | undefined => {
    const message = itemErrors?.[field]?.message;
    return typeof message === "string" ? message : undefined;
  };
  const missing = [errorOf("panel") && "pieza", errorOf("treatment") && "tratamiento"].filter(Boolean);

  // Con la partida ya marcada en rojo, cada cambio la revalida para que el aviso se quite al corregirla.
  const dirty = { shouldDirty: true, shouldValidate: itemErrors != null };

  const handlePanelChange = (next: string) => {
    const previousLabel = getBodyPanel(getValues(`${base}.panel`))?.label;
    const currentName = String(getValues(`${base}.itemName`) ?? "").trim();
    setValue(`${base}.panel`, next as ServiceFormValues["serviceItems"][number]["panel"], dirty);
    // La descripción sigue a la pieza mientras nadie la haya escrito a mano.
    if (!currentName || currentName === previousLabel) setValue(`${base}.itemName`, getBodyPanel(next)?.label ?? "", dirty);
  };

  const handleTreatmentChange = (next: string) => {
    const patch = treatmentChangePatch(
      {
        promoApplied: getValues(`${base}.promoApplied`),
        sellingPrice: getValues(`${base}.sellingPrice`),
      },
      next,
    );
    setValue(`${base}.treatment`, patch.treatment, dirty);
    setValue(`${base}.name`, patch.name, dirty);
    if (patch.clearPromo) {
      setValue(`${base}.promoApplied`, false, dirty);
      setValue(`${base}.listPrice`, null, dirty);
    }
    if (patch.clearSellingPrice) {
      // H36: el precio fijo de la promoción se limpia al cambiar a un tratamiento no elegible para obligar a cotizarlo.
      setValue(`${base}.sellingPrice`, null as unknown as number, dirty);
    }
  };

  const handlePromoChange = (on: boolean) => {
    setValue(`${base}.promoApplied`, on, dirty);
    if (on) {
      setValue(`${base}.sellingPrice`, PROMO_PRICE, dirty);
    } else {
      setValue(`${base}.listPrice`, null, dirty);
    }
  };

  const regular = listPrice == null || listPrice === ("" as unknown) ? null : toNumber(listPrice);
  const savings = promoApplied && regular != null && regular > PROMO_PRICE ? regular - PROMO_PRICE : 0;
  const supplyTone = SUPPLY_TONES[supplyStatusOf({ supplyStatus })];
  const SupplyIcon = supplyTone.icon;
  // Una partida recién agregada (tratamiento y promo de fábrica, sin pieza ni materiales) se quita sin preguntar.
  const isBlank = !panel && !String(itemName ?? "").trim() && !(Array.isArray(suppliesUsed) && suppliesUsed.length > 0);
  const panelId = `panel-${serviceIndex}`;
  const treatmentId = `treatment-${serviceIndex}`;

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="type-eyebrow">Pieza {serviceIndex + 1}</p>
          <h4 className="break-words text-base font-bold leading-snug text-foreground">
            {String(itemName || panelLabel || "Sin pieza")}
          </h4>
          <p className="text-sm text-muted-foreground">
            {treatmentLabel ?? "Sin tratamiento"}
            {promoApplied && (
              <>
                {" "}
                <span aria-hidden>·</span> <span className="font-semibold text-brand-text">promo</span>
              </>
            )}
          </p>
          {(isReplacement || (isCollapsed && missing.length > 0)) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isReplacement && (
                <Badge variant={supplyTone.variant} className="gap-1">
                  <SupplyIcon className="h-3.5 w-3.5" aria-hidden />
                  Pieza nueva: {supplyLabel.toLowerCase()}
                </Badge>
              )}
              {isCollapsed && missing.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-destructive">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden />
                  Falta {missing.join(" y ")}
                </span>
              )}
            </div>
          )}
          <p className="flex flex-wrap items-baseline gap-x-2 pt-1.5">
            <span className="type-figure text-xl text-foreground">{formatCurrency(toNumber(sellingPrice))}</span>
            {savings > 0 && regular != null && (
              <span className="text-sm tabular-nums text-subtle-foreground line-through">
                <span className="sr-only">Precio regular: </span>
                {formatCurrency(regular)}
              </span>
            )}
          </p>
        </div>
        {!isReadOnly && (
          <div className="flex shrink-0 items-center gap-2">
            {onToggleCollapse && (
              <Button
                type="button"
                variant="outline"
                className="h-touch md:h-control"
                onClick={onToggleCollapse}
                aria-expanded={!isCollapsed}
              >
                {isCollapsed ? (
                  <>
                    <Pencil className="mr-2 h-4 w-4" aria-hidden />
                    Editar pieza
                  </>
                ) : (
                  "Minimizar"
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-touch text-destructive hover:bg-destructive-soft hover:text-destructive md:size-control"
              onClick={() => (isBlank ? removeServiceItem(serviceIndex) : setConfirmRemove(true))}
              title="Quitar pieza"
              aria-label={`Quitar pieza #${serviceIndex + 1}`}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
            <ConfirmDialog
              open={confirmRemove}
              onOpenChange={setConfirmRemove}
              title={`¿Quitar la pieza ${String(itemName || panelLabel || serviceIndex + 1)}?`}
              description="Se quitan de la orden su precio, su tratamiento y sus materiales. Esta acción no se puede deshacer."
              confirmText="Quitar pieza"
              cancelText="Volver"
              onConfirm={() => removeServiceItem(serviceIndex)}
            />
          </div>
        )}
      </div>

      {!isCollapsed && (
        <div className="mt-4 space-y-4 border-t pt-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormItem>
              <Label htmlFor={panelId} className={cn(errorOf("panel") && "text-destructive")}>Pieza</Label>
              <Select value={panel ?? ""} onValueChange={handlePanelChange} disabled={isReadOnly}>
                <SelectTrigger id={panelId} className={cn(errorOf("panel") && "border-destructive")} aria-invalid={!!errorOf("panel")}>
                  <SelectValue placeholder="Selecciona la pieza…" />
                </SelectTrigger>
                <SelectContent>
                  {BODY_PANELS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorOf("panel") && <p className="text-xs font-medium text-destructive">{errorOf("panel")}</p>}
            </FormItem>

            <FormItem>
              <Label htmlFor={treatmentId} className={cn(errorOf("treatment") && "text-destructive")}>Tratamiento</Label>
              <Select value={treatment ?? ""} onValueChange={handleTreatmentChange} disabled={isReadOnly}>
                <SelectTrigger id={treatmentId} className={cn(errorOf("treatment") && "border-destructive")} aria-invalid={!!errorOf("treatment")}>
                  <SelectValue placeholder="Selecciona el tratamiento…" />
                </SelectTrigger>
                <SelectContent>
                  {TREATMENTS.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {treatment && <p className="text-xs text-muted-foreground">{getTreatment(treatment)?.description}</p>}
              {errorOf("treatment") && <p className="text-xs font-medium text-destructive">{errorOf("treatment")}</p>}
            </FormItem>
          </div>

          {isReplacement && (
            <FormItem>
              <Label htmlFor={`supply-${serviceIndex}`}>Pieza nueva</Label>
              <Select
                value={supplyStatusOf({ supplyStatus })}
                onValueChange={(v) => setValue(`${base}.supplyStatus`, v as SupplyStatus, dirty)}
                disabled={isReadOnly}
              >
                <SelectTrigger id={`supply-${serviceIndex}`} className="sm:w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SUPPLY_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>{SUPPLY_STATUS_LABELS[s]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">El ingreso se propone cuando todas las piezas nuevas están recibidas.</p>
            </FormItem>
          )}

          <FormField
            control={control}
            name={`${base}.itemName`}
            render={({ field }) => (
              <FormItem>
                <Label htmlFor={`item-name-${serviceIndex}`} className={cn(errorOf("itemName") && "text-destructive")}>Descripción</Label>
                <Input
                  {...field}
                  id={`item-name-${serviceIndex}`}
                  value={typeof field.value === "string" ? field.value : ""}
                  placeholder="Ej. Defensa delantera, golpe del lado del conductor"
                  disabled={isReadOnly}
                  error={!!errorOf("itemName")}
                />
                {errorOf("itemName") && <p className="text-xs font-medium text-destructive">{errorOf("itemName")}</p>}
              </FormItem>
            )}
          />

          <div
            className={cn(
              "space-y-2 rounded-lg border p-3",
              promoApplied ? "border-success/25 bg-success-soft" : "border-border bg-muted/40"
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <Label htmlFor={`promo-${serviceIndex}`} className="font-semibold">
                  Promoción {formatCurrency(PROMO_PRICE)} por pieza (IVA incluido)
                </Label>
                <p className="text-xs text-muted-foreground">
                  {eligible
                    ? PROMO.conditions.join(" ")
                    : "Solo aplica a reparación y pintura de una pieza con daño reparable."}
                </p>
              </div>
              <Switch
                id={`promo-${serviceIndex}`}
                checked={promoApplied}
                onCheckedChange={handlePromoChange}
                disabled={isReadOnly || !eligible}
              />
            </div>
            {errorOf("promoApplied") && <p className="text-xs font-medium text-destructive">{errorOf("promoApplied")}</p>}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              control={control}
              name={`${base}.sellingPrice`}
              render={({ field }) => (
                <FormItem>
                  <Label htmlFor={`selling-price-${serviceIndex}`} className={cn(errorOf("sellingPrice") && "text-destructive")}>
                    Precio al cliente (IVA incluido)
                  </Label>
                  <Input
                    id={`selling-price-${serviceIndex}`}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={0}
                    placeholder="0.00"
                    disabled={isReadOnly || promoApplied}
                    value={field.value ?? ""}
                    onChange={(e) => field.onChange(e.target.value === "" ? null : parseFloat(e.target.value))}
                    onBlur={field.onBlur}
                    error={!!errorOf("sellingPrice")}
                  />
                  {promoApplied && <p className="text-xs text-muted-foreground">Fijo por la promoción.</p>}
                  {errorOf("sellingPrice") && <p className="text-xs font-medium text-destructive">{errorOf("sellingPrice")}</p>}
                </FormItem>
              )}
            />
            {promoApplied && (
              <FormField
                control={control}
                name={`${base}.listPrice`}
                render={({ field }) => (
                  <FormItem>
                    <Label htmlFor={`list-price-${serviceIndex}`} className={cn(errorOf("listPrice") && "text-destructive")}>
                      Precio regular (opcional)
                    </Label>
                    <Input
                      id={`list-price-${serviceIndex}`}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min={0}
                      placeholder="Sin promoción costaría…"
                      disabled={isReadOnly}
                      value={field.value ?? ""}
                      onChange={(e) => field.onChange(e.target.value === "" ? null : parseFloat(e.target.value))}
                      onBlur={field.onBlur}
                      error={!!errorOf("listPrice")}
                    />
                    {savings > 0 && <p className="text-xs font-medium text-success">El cliente ahorra {formatCurrency(savings)}.</p>}
                    {errorOf("listPrice") && <p className="text-xs font-medium text-destructive">{errorOf("listPrice")}</p>}
                  </FormItem>
                )}
              />
            )}
          </div>

          <div>
            <h5 className="mb-2 text-sm font-semibold">Materiales para esta pieza</h5>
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
              <dt>Total de la pieza</dt>
              <dd className="type-figure text-lg">{formatCurrency(toNumber(sellingPrice))}</dd>
            </div>
            {canViewCosts && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Costo de materiales</dt>
                <dd className="tabular-nums text-muted-foreground">-{formatCurrency(suppliesCost)}</dd>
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
