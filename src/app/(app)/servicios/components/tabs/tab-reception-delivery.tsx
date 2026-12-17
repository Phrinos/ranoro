// src/app/(app)/servicios/components/tabs/tab-reception-delivery.tsx
"use client";

import React from "react";
import { useFormContext } from "react-hook-form";
import { FormField, FormItem } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import { CheckCircle2, ClipboardList, PenLine } from "lucide-react";
import { cn } from "@/lib/utils";

const PhotoReportTab = React.lazy(() =>
  import("@/app/(app)/servicios/components/PhotoReportTab").then((m) => ({
    default: m.PhotoReportTab,
  }))
);

interface TabReceptionDeliveryProps {
  isReadOnly?: boolean;
  canDeletePhotos?: boolean;
  onOpenSignature: (type: "reception" | "delivery") => void;
}

export function TabReceptionDelivery({
  isReadOnly,
  canDeletePhotos = true,
  onOpenSignature,
}: TabReceptionDeliveryProps) {
  const { control, watch } = useFormContext();
  const sigReception = watch("customerSignatureReception");
  const sigDelivery = watch("customerSignatureDelivery");

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
      {/* ── Recepción ── */}
      <section aria-labelledby="reception-title" className="space-y-5 rounded-lg border bg-card p-4 sm:p-5">
        <header className="flex items-center gap-2 border-b pb-3">
          <ClipboardList className="h-5 w-5 text-muted-foreground" aria-hidden />
          <h3 id="reception-title" className="text-xl font-bold leading-tight tracking-tight">Recepción del vehículo</h3>
        </header>

        <div className="space-y-2">
          <h4 className="type-eyebrow">Fotografías de recepción</h4>
          <React.Suspense fallback={<div className="h-32 animate-pulse rounded-lg bg-muted" />}>
            <PhotoReportTab category="reception" bare isReadOnly={isReadOnly} canDelete={canDeletePhotos} />
          </React.Suspense>
        </div>

        <FormField
          control={control}
          name="fuelLevel"
          render={({ field }) => (
            <FormItem className="border-t pt-4">
              <Label htmlFor="fuel-level">Nivel de combustible</Label>
              <Input
                id="fuel-level"
                type="range"
                min="0"
                max="8"
                step="1"
                {...field}
                disabled={isReadOnly}
                containerClassName="w-full [&_input]:cursor-pointer [&_input]:border-0 [&_input]:px-0 [&_input]:accent-primary"
              />
              <div className="flex justify-between text-xs text-subtle-foreground" aria-hidden>
                <span>Vacío</span>
                <span>1/2</span>
                <span>Lleno</span>
              </div>
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="vehicleConditions"
          render={({ field }) => (
            <FormItem>
              <Label htmlFor="vehicle-conditions">Condiciones y daños previos</Label>
              <Textarea
                id="vehicle-conditions"
                placeholder="Describir rayones, golpes, testigos encendidos..."
                {...field}
                disabled={isReadOnly}
                className="min-h-24 resize-none"
              />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="customerItems"
          render={({ field }) => (
            <FormItem>
              <Label htmlFor="customer-items">Pertenencias del vehículo</Label>
              <Textarea
                id="customer-items"
                placeholder="Herramienta, llanta de refacción, documentos, etc."
                {...field}
                disabled={isReadOnly}
                className="min-h-20 resize-none"
              />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="customerSignatureReception"
          render={() => (
            <FormItem className="border-t pt-4">
              <Label>Firma de recepción (cliente)</Label>
              <SignatureBox src={sigReception} alt="Firma de recepción del cliente" />
              {!isReadOnly && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenSignature("reception")}
                  className="h-touch w-full md:h-control"
                >
                  <PenLine className="mr-2 h-4 w-4" aria-hidden /> Capturar firma
                </Button>
              )}
            </FormItem>
          )}
        />
      </section>

      {/* ── Entrega ── */}
      <section aria-labelledby="delivery-title" className="space-y-5 rounded-lg border bg-card p-4 sm:p-5">
        <header className="flex items-center gap-2 border-b pb-3">
          <CheckCircle2 className="h-5 w-5 text-muted-foreground" aria-hidden />
          <h3 id="delivery-title" className="text-xl font-bold leading-tight tracking-tight">Entrega del vehículo</h3>
        </header>

        <FormField
          control={control}
          name="privateNotes"
          render={({ field }) => (
            <FormItem>
              <Label htmlFor="private-notes">Notas internas o de entrega</Label>
              <Textarea
                id="private-notes"
                placeholder="Recomendaciones futuras, notas para el cliente..."
                {...field}
                disabled={isReadOnly}
                className="min-h-44 resize-none"
              />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="customerSignatureDelivery"
          render={() => (
            <FormItem className="border-t pt-4">
              <Label>Firma de conformidad (cliente)</Label>
              <SignatureBox src={sigDelivery} alt="Firma de conformidad del cliente" />
              {!isReadOnly && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenSignature("delivery")}
                  className="h-touch w-full md:h-control"
                >
                  <PenLine className="mr-2 h-4 w-4" aria-hidden /> Capturar firma
                </Button>
              )}
            </FormItem>
          )}
        />
      </section>
    </div>
  );
}

function SignatureBox({ src, alt }: { src: string | null | undefined; alt: string }) {
  return (
    <div
      className={cn(
        "flex min-h-32 items-center justify-center rounded-md border p-2",
        src ? "bg-card" : "border-dashed border-border-strong bg-background"
      )}
    >
      {src ? (
        <Image src={src} alt={alt} width={250} height={120} style={{ objectFit: "contain" }} />
      ) : (
        <p className="text-sm text-subtle-foreground">Firma pendiente.</p>
      )}
    </div>
  );
}
