// src/app/(app)/servicios/components/cards/vehicle-info-card.tsx
"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { useFormContext } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Car, User as UserIcon, MessageSquare, Edit, ChevronDown } from "lucide-react";
import type { Vehicle } from "@/types";
import { VehicleSelectorDialog } from "../dialogs/vehicle-selector-dialog";
import { formatPhoneDisplay, toWaMe } from "@/lib/constants/business";
import { serviceLineOf } from "@/lib/bodywork";

interface VehicleInfoCardProps {
  vehicles: Vehicle[];
  onEditVehicle?: (vehicle: Partial<Vehicle>) => void;
  initialVehicleId?: string;
  /** Sin «Cambiar vehículo» ni alta: el rol no puede cambiar el vehículo de la orden. */
  readOnly?: boolean;
}

export function VehicleInfoCard({
  vehicles,
  onEditVehicle,
  initialVehicleId,
  readOnly = false,
}: VehicleInfoCardProps) {
  const { watch, setValue, getValues } = useFormContext();
  const [dialogOpen, setDialogOpen] = useState(false);

  const selectedVehicleId = watch("vehicleId") as string | undefined;
  // Una cotización creada desde /solicitudes trae cliente, teléfono y vehículo escritos, aún sin vehículo ligado.
  const pendingCustomer = String(watch("customerName") ?? "").trim();
  const pendingPhone = formatPhoneDisplay(String(watch("customerPhone") ?? "").trim()) || "";
  const pendingVehicle = String(watch("vehicleIdentifier") ?? "").trim();
  const quoteRequestId = String(watch("quoteRequestId") ?? "").trim();
  const pendingSummary = [pendingVehicle, pendingCustomer, pendingPhone].filter(Boolean).join(" · ");

  // D13: el kilometraje es de mecánica; una orden de carrocería no lo hereda del vehículo.
  const copyMileageFrom = useCallback(
    (vehicle: Vehicle) => {
      if (serviceLineOf({ serviceLine: getValues("serviceLine") }) !== "mechanical") return;
      if (!getValues("mileage")) {
        setValue("mileage", vehicle.currentMileage ?? null, { shouldValidate: false });
      }
    },
    [getValues, setValue]
  );

  // Pre-fill from initialVehicleId when no vehicle is selected yet
  useEffect(() => {
    if (!initialVehicleId || selectedVehicleId) return;
    const preset = vehicles.find((v) => v.id === initialVehicleId);
    if (preset) {
      setValue("vehicleId", preset.id, { shouldValidate: false, shouldDirty: true });
      setValue("customerName", preset.ownerName ?? "", { shouldValidate: false, shouldDirty: true });
      copyMileageFrom(preset);
    }
  }, [initialVehicleId, vehicles, selectedVehicleId, setValue, copyMileageFrom]);

  const safeVehicles = useMemo(() => (Array.isArray(vehicles) ? vehicles : []), [vehicles]);
  const selectedVehicle = useMemo(
    () => safeVehicles.find((v) => v.id === selectedVehicleId),
    [safeVehicles, selectedVehicleId]
  );

  const handleSelect = (vehicleId: string) => {
    const v = safeVehicles.find((veh) => veh.id === vehicleId);
    if (!v) return;
    setValue("vehicleId", v.id, { shouldValidate: true, shouldDirty: true });
    // Sin dueño registrado en el vehículo se conserva el cliente que ya traía la orden (p. ej. de una solicitud).
    setValue("customerName", v.ownerName || getValues("customerName") || "", { shouldValidate: true, shouldDirty: true });
    copyMileageFrom(v);
    setDialogOpen(false);
  };

  const waUrl = toWaMe(selectedVehicle?.ownerPhone);

  return (
    <>
      {selectedVehicle ? (
        <div className="flex h-full min-w-0 flex-col justify-center gap-1">
          {/* Top row: label + quick actions */}
          <div className="flex items-center justify-between gap-2">
            <p className="type-eyebrow">Datos del vehículo</p>
            <div className="flex gap-0.5">
              {onEditVehicle && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-touch text-muted-foreground md:size-8"
                  onClick={() => onEditVehicle(selectedVehicle)}
                  title="Editar vehículo"
                  aria-label="Editar vehículo"
                >
                  <Edit className="h-4 w-4" aria-hidden />
                </Button>
              )}
              {!readOnly && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-touch text-muted-foreground md:size-8"
                  onClick={() => setDialogOpen(true)}
                  title="Cambiar vehículo"
                  aria-label="Cambiar vehículo"
                >
                  <ChevronDown className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </div>
          </div>

          {/* Plate — Make Model Year */}
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="type-figure text-2xl uppercase tracking-wide">{selectedVehicle.licensePlate}</span>
            <span className="text-base font-semibold text-muted-foreground">
              {selectedVehicle.make} {selectedVehicle.model} {selectedVehicle.year}
            </span>
          </p>

          {/* Owner + Phone + WA */}
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <UserIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 truncate font-semibold">
              {selectedVehicle.ownerName || "Sin propietario"}
            </span>
            {selectedVehicle.ownerPhone && (
              <>
                <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                  {selectedVehicle.ownerPhone}
                </span>
                {waUrl && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-touch shrink-0 md:h-8"
                    asChild
                    title="Enviar por WhatsApp"
                  >
                    <a href={waUrl} target="_blank" rel="noopener noreferrer">
                      <MessageSquare className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                      Enviar WA
                    </a>
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      ) : readOnly ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong p-4">
          <Car className="h-8 w-8 text-subtle-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground">La orden aún no tiene vehículo.</p>
        </div>
      ) : (
        <div className="flex h-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong p-4 transition-colors hover:border-input hover:bg-muted/40"
          onClick={() => setDialogOpen(true)}
        >
          <Car className="h-8 w-8 text-subtle-foreground" aria-hidden />
          <Button type="button" variant="default">
            <Car className="mr-2 h-4 w-4" aria-hidden /> Seleccionar vehículo
          </Button>
          <p className="text-xs text-muted-foreground">Haz clic para buscar un vehículo</p>
          {pendingSummary && (
            <p className="max-w-full text-center text-sm">
              <span className="text-muted-foreground">De la solicitud: </span>
              <span className="font-semibold">{pendingSummary}</span>
            </p>
          )}
          {quoteRequestId && (
            <Link
              href={`/solicitudes/${quoteRequestId}`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex min-h-touch items-center text-sm font-semibold underline underline-offset-4 md:min-h-control"
            >
              Ver solicitud
            </Link>
          )}
        </div>
      )}

      <VehicleSelectorDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        vehicles={safeVehicles}
        onSelectVehicle={handleSelect}
        onNewVehicle={(plate) => {
          // Caller handles new vehicle dialog since we need full vehicle creation flow
          setDialogOpen(false);
          if (onEditVehicle) onEditVehicle({ licensePlate: plate });
        }}
      />
    </>
  );
}
