// src/app/(app)/servicios/components/editor/service-items-editor.tsx
"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useFormContext, useFieldArray } from "react-hook-form";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Car, Plus, Wrench } from "lucide-react";
import type { InventoryItem, InventoryCategory, Supplier, ServiceTypeRecord, User } from "@/types";
import type { ServiceFormValues, ServiceItem } from "@/schemas/service-form";
import { FormField, FormItem } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { nanoid } from "nanoid";
import { serviceLineOf } from "@/lib/bodywork";
import { newBodyworkItem } from "../../lib/bodywork-items";

const ServiceItemCard: any = React.lazy(() =>
  import("@/app/(app)/servicios/components/ServiceItemCard").then((m) => ({
    default: m.ServiceItemCard,
  }))
);

const BodyworkItemCard = React.lazy(() =>
  import("@/app/(app)/servicios/components/BodyworkItemCard").then((m) => ({
    default: m.BodyworkItemCard,
  }))
);

const toNumberLoose = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

interface ServiceItemsEditorProps {
  isReadOnly?: boolean;
  inventoryItems: InventoryItem[];
  serviceTypes: ServiceTypeRecord[];
  technicians: User[];
  mode: "service" | "quote";
  onNewInventoryItemCreated: (formData: any) => Promise<InventoryItem>;
  categories: InventoryCategory[];
  suppliers: Supplier[];
}

export function ServiceItemsEditor({
  isReadOnly,
  inventoryItems,
  serviceTypes,
  technicians,
  mode,
  onNewInventoryItemCreated,
  categories,
  suppliers,
}: ServiceItemsEditorProps) {
  const { control, setValue, watch, getFieldState, formState: { submitCount } } = useFormContext<ServiceFormValues>();

  const { fields, append, remove } = useFieldArray({
    control,
    name: "serviceItems" as const,
  });

  const [editingItemIndex, setEditingItemIndex] = useState<number | null>(fields.length === 1 ? 0 : null);

  // Al intentar guardar con una partida incompleta, se abre esa tarjeta para que el mensaje quede a la vista.
  useEffect(() => {
    if (!submitCount) return;
    const itemErrors = getFieldState("serviceItems").error;
    if (!Array.isArray(itemErrors)) return;
    const firstInvalid = itemErrors.findIndex(Boolean);
    if (firstInvalid >= 0) setEditingItemIndex(firstInvalid);
  }, [submitCount, getFieldState]);

  const isBodywork = serviceLineOf({ serviceLine: watch("serviceLine") }) === "bodywork";
  const items = watch("serviceItems");
  const stableItems = useMemo(() => items ?? [], [items]);

  // Sync totals and coerce string values to numbers
  useEffect(() => {
    let runningTotal = 0;
    stableItems.forEach((item: any, i) => {
      if (typeof item?.sellingPrice === "string") {
        (setValue as any)(`serviceItems.${i}.sellingPrice`, toNumberLoose(item.sellingPrice), {
          shouldDirty: true,
          shouldValidate: false,
        });
      }
      runningTotal += toNumberLoose(item?.sellingPrice);

      (item?.suppliesUsed ?? []).forEach((s: any, j: number) => {
        if (typeof s?.unitCost === "string")
          (setValue as any)(`serviceItems.${i}.suppliesUsed.${j}.unitCost`, toNumberLoose(s.unitCost), {
            shouldDirty: true,
            shouldValidate: false,
          });
        if (typeof s?.quantity === "string")
          (setValue as any)(`serviceItems.${i}.suppliesUsed.${j}.quantity`, toNumberLoose(s.quantity), {
            shouldDirty: true,
            shouldValidate: false,
          });
      });
    });
    (setValue as any)("totalCost", runningTotal, { shouldDirty: false, shouldValidate: false });
  }, [stableItems, setValue]);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="p-4 sm:p-5">
        <CardTitle>{isBodywork ? "Piezas" : "Trabajos y refacciones"}</CardTitle>
        <CardDescription>
          {isBodywork
            ? "Una partida por pieza: qué se le hace, su precio y los materiales que usa."
            : "Añade trabajos, servicios e insumos utilizados."}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex grow flex-col gap-3 p-4 pt-0 sm:p-5 sm:pt-0">
        {fields.length > 0 ? (
          <React.Suspense fallback={<div className="h-32 animate-pulse rounded-lg bg-muted" />}>
            <div className="space-y-3">
              {fields.map((field, index) =>
                isBodywork ? (
                  <BodyworkItemCard
                    key={field.id}
                    serviceIndex={index}
                    removeServiceItem={remove}
                    isReadOnly={isReadOnly}
                    isCollapsed={editingItemIndex !== index}
                    onToggleCollapse={() => setEditingItemIndex(editingItemIndex === index ? null : index)}
                    inventoryItems={inventoryItems}
                    onNewInventoryItemCreated={onNewInventoryItemCreated}
                    categories={categories}
                    suppliers={suppliers}
                  />
                ) : (
                  <ServiceItemCard
                    key={field.id}
                    serviceIndex={index}
                    removeServiceItem={remove}
                    isReadOnly={isReadOnly}
                    isCollapsed={editingItemIndex !== index}
                    onToggleCollapse={() => setEditingItemIndex(editingItemIndex === index ? null : index)}
                    inventoryItems={inventoryItems}
                    serviceTypes={serviceTypes}
                    technicians={technicians}
                    mode={mode}
                    onNewInventoryItemCreated={onNewInventoryItemCreated}
                    categories={categories}
                    suppliers={suppliers}
                  />
                )
              )}
            </div>
          </React.Suspense>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg bg-muted/60 px-4 py-6 text-center text-muted-foreground">
            {isBodywork ? <Car className="h-6 w-6" aria-hidden /> : <Wrench className="h-6 w-6" aria-hidden />}
            <p className="text-sm font-medium">{isBodywork ? "Sin piezas añadidas" : "Sin trabajos añadidos"}</p>
          </div>
        )}

        {!isReadOnly && (
          <Button
            type="button"
            variant="outline"
            className="min-h-touch w-full border-dashed border-border-strong bg-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            onClick={() => {
              append(
                isBodywork
                  ? newBodyworkItem()
                  : ({ id: `item_${nanoid(6)}`, name: "", itemName: "", sellingPrice: 0, suppliesUsed: [] } as ServiceItem)
              );
              setEditingItemIndex(fields.length);
            }}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden />
            {isBodywork ? "Añadir pieza" : "Añadir trabajo"}
          </Button>
        )}

        <div className="mt-1 border-t pt-4">
          <FormField
            control={control}
            name="notes"
            render={({ field }) => (
              <FormItem>
                <Label htmlFor="service-notes">Notas adicionales del servicio</Label>
                <Textarea
                  id="service-notes"
                  placeholder="Observaciones generales sobre el servicio..."
                  {...field}
                  className="min-h-24"
                  disabled={isReadOnly}
                  value={typeof field.value === "string" ? field.value : ""}
                />
              </FormItem>
            )}
          />
        </div>
      </CardContent>
    </Card>
  );
}
