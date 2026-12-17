// src/app/(app)/vehiculos/components/vehicle-dialog.tsx
"use client";

import React, { useEffect, useRef, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FormDialog } from "@/components/shared/form-dialog";
import { VehicleForm } from "./vehicle-form";
import type { Vehicle } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { vehicleFormSchema, type VehicleFormValues } from "@/schemas/vehicle-form-schema";
import { normalizePlate } from "@/lib/vehicles/plate";
import { logVehicleError, vehicleErrorMessage } from "@/lib/vehicles/errors";
import { z } from "zod";

type VehicleFormInput = z.input<typeof vehicleFormSchema>;

interface VehicleDialogProps {
  trigger?: React.ReactNode;
  vehicle?: Partial<Vehicle> | null;
  // Debe lanzar si no se guardó: el diálogo se queda abierto y muestra el mensaje del error.
  onSave: (data: VehicleFormValues) => Promise<void>;
  open?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
}

const safeNumber = (v: unknown) => {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(v);
  return isNaN(n) ? undefined : n;
};

const buildDefaults = (v?: Partial<Vehicle> | null): Partial<VehicleFormInput> => ({
  make: v?.make ?? "",
  model: v?.model ?? "",
  year: safeNumber(v?.year),
  engine: v?.engine ?? "",
  licensePlate: normalizePlate(v?.licensePlate),
  vin: v?.vin ?? "",
  engineSerialNumber: v?.engineSerialNumber ?? "",
  color: v?.color ?? "",
  ownerName: v?.ownerName ?? "",
  ownerPhone: v?.ownerPhone ?? "",
  notes: v?.notes ?? "",
  currentMileage: safeNumber(v?.currentMileage),
});

export function VehicleDialog({
  trigger,
  vehicle,
  onSave,
  open: openProp,
  onOpenChange,
}: VehicleDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const { toast } = useToast();

  const isControlled = typeof openProp === "boolean" && typeof onOpenChange === "function";
  const open = isControlled ? openProp : uncontrolledOpen;
  const setOpen = isControlled ? onOpenChange : setUncontrolledOpen;

  const methods = useForm<VehicleFormInput, unknown, VehicleFormValues>({
    resolver: zodResolver(vehicleFormSchema),
    defaultValues: buildDefaults(vehicle),
    mode: "onBlur",
  });

  const { reset, handleSubmit } = methods;

  useEffect(() => {
    if (open) reset(buildDefaults(vehicle));
  }, [open, vehicle, reset]);

  const handleSubmitForm = async (values: VehicleFormValues) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await onSave(values);
      setOpen(false);
    } catch (error) {
      logVehicleError("Error saving vehicle:", error);
      toast({
        title: "No se guardó el vehículo",
        description: vehicleErrorMessage(error, "No se pudo guardar el vehículo. Intenta de nuevo."),
        variant: "destructive",
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const isEdit = Boolean(vehicle?.id);
  const dialogTitle = isEdit ? "Editar vehículo" : "Nuevo vehículo";
  const dialogDescription = isEdit
    ? "Actualiza los detalles del vehículo."
    : "Completa la información para un nuevo vehículo.";

  const triggerNode =
    trigger && !isControlled ? <div onClick={() => setOpen(true)}>{trigger}</div> : undefined;

  return (
    <FormDialog
      open={open}
      onOpenChange={setOpen}
      trigger={triggerNode}
      title={dialogTitle}
      description={dialogDescription}
      formId="vehicle-form"
      isSubmitting={isSubmitting}
      submitButtonText={isEdit ? "Actualizar Vehículo" : "Crear Vehículo"}
      dialogContentClassName="sm:max-w-3xl"
    >
      <FormProvider {...methods}>
        <form id="vehicle-form" onSubmit={(e) => void handleSubmit(handleSubmitForm)(e)}>
          <VehicleForm />
        </form>
      </FormProvider>
    </FormDialog>
  );
}
