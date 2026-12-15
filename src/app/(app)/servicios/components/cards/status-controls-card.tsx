// src/app/(app)/servicios/components/cards/status-controls-card.tsx
"use client";

import React, { useState } from "react";
import { useFormContext } from "react-hook-form";
import { FormField, FormItem } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NewCalendar } from "@/components/ui/calendar";
import { DialogTitle, Dialog, DialogContent, DialogHeader, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Save, Ban, Loader2, CalendarIcon, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ServiceFormValues } from "@/schemas/service-form";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { AutosaveIndicator } from "./autosave-indicator";
import { BODYWORK_STAGES, MECHANICAL_SUBSTATUSES, serviceLineOf, stageNumber } from "@/lib/bodywork";
import { bodyworkTransitionError, selectableStatuses } from "@/lib/bodywork-flow";
import { EDITABLE_STATUSES } from "@/lib/service-record";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import type { AutosaveStatus } from "@/hooks/useAutosave";

// Entregado y Cancelado solo se alcanzan con «Entregar y Cobrar» y «Cancelar orden» (SRV-05); D27 retiró «Proveedor
// Externo». Las etiquetas siguen para mostrar el estado de una orden que ya lo tiene.
const STATUS_LABELS: Record<string, string> = {
  Cotizacion: "Cotización",
  Agendado: "Agendado",
  Autorizado: "Autorizado",
  "En Taller": "En Taller",
  Entregado: "Entregado",
  Cancelado: "Cancelado",
  "Proveedor Externo": "Proveedor Externo",
};

interface StatusControlsCardProps {
  onSave: () => void;
  /** Abre el diálogo de cancelar con motivo; sin él no se muestra el botón. */
  onCancel?: () => void;
  isSubmitting?: boolean;
  isReadOnly?: boolean;
  /** El Técnico no cambia el estado (lo descarta su guardado). */
  canChangeStatus?: boolean;
  autosaveStatus?: AutosaveStatus;
  lastSavedAt?: Date | null;
  hasUnsavedChanges?: boolean;
  /**
   * La orden como está en Firestore (null en un borrador): en carrocería decide qué estados se ofrecen, igual que el
   * guardado (`bodyworkTransitionError`).
   */
  savedRecord?: Record<string, unknown> | null;
}

type EditableStatus = (typeof EDITABLE_STATUSES)[number];

export function StatusControlsCard({
  onSave,
  onCancel,
  isSubmitting,
  isReadOnly,
  canChangeStatus = true,
  autosaveStatus = "idle",
  lastSavedAt = null,
  hasUnsavedChanges = false,
  savedRecord = null,
}: StatusControlsCardProps) {
  const { control, watch, setValue } = useFormContext<ServiceFormValues>();
  const status = watch("status");
  const isLocked = status === "Entregado" || status === "Cancelado";
  const serviceLine = watch("serviceLine");
  const isBodywork = serviceLineOf({ serviceLine }) === "bodywork";
  const { config } = useWorkshopConfig();
  const showMechanical = config.features.mecanica && !isBodywork;

  // Igual que el guardado: el estado y el dinero son los de Firestore; la línea, la del formulario (solo cambia en cotización).
  const reference = { ...(savedRecord ?? { status: "Cotizacion" }), serviceLine };
  const statusOptions = isBodywork
    ? (() => {
        const allowed = new Set<string>(selectableStatuses(reference, EDITABLE_STATUSES));
        return EDITABLE_STATUSES.map((value) => ({
          value,
          reason: allowed.has(value) ? null : bodyworkTransitionError(reference, value),
        }));
      })()
    : EDITABLE_STATUSES.filter((value) => value !== "Autorizado").map((value) => ({ value, reason: null as string | null }));

  // Appointment datetime picker state
  const [apptDialogOpen, setApptDialogOpen] = useState(false);
  const [apptDate, setApptDate] = useState<Date | undefined>(undefined);
  const [apptTimeStr, setApptTimeStr] = useState("09:00");
  const [calOpen, setCalOpen] = useState(false);
  const [statusBeforeAppt, setStatusBeforeAppt] = useState<ServiceFormValues["status"]>("Cotizacion");

  const handleStatusChange = (newStatus: EditableStatus) => {
    const previous = status;
    setValue("status", newStatus, { shouldValidate: true, shouldDirty: true });
    if (newStatus === "En Taller") {
      (setValue as any)("receptionDateTime", new Date().toISOString(), { shouldDirty: true });
    }
    if (newStatus === "Agendado") {
      setStatusBeforeAppt(previous);
      setApptDialogOpen(true);
    }
  };

  const handleConfirmAppointment = () => {
    if (!apptDate) return;
    const [hours, minutes] = apptTimeStr.split(":").map(Number);
    const dt = new Date(apptDate);
    dt.setHours(hours ?? 9, minutes ?? 0, 0, 0);
    (setValue as any)("appointmentDateTime", dt.toISOString(), { shouldDirty: true });
    setApptDialogOpen(false);
  };

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        {/* Status selector */}
        <FormField
          control={control}
          name="status"
          render={({ field }) => (
            <FormItem className="min-w-36 flex-1">
              <Label htmlFor="order-status" className="type-eyebrow text-xs">
                Estado
              </Label>
              <Select
                key={`status-${field.value}`}
                onValueChange={(v) => handleStatusChange(v as EditableStatus)}
                value={field.value}
                disabled={isLocked || isReadOnly || !canChangeStatus}
              >
                <SelectTrigger id="order-status" className="font-semibold">
                  <SelectValue>{STATUS_LABELS[field.value] ?? field.value}</SelectValue>
                </SelectTrigger>
                <SelectContent className="max-w-80">
                  {statusOptions.map((s) => (
                    <SelectItem key={s.value} value={s.value} disabled={s.reason !== null}>
                      <span className="flex flex-col">
                        <span>{STATUS_LABELS[s.value]}</span>
                        {s.reason && <span className="whitespace-normal text-xs font-normal leading-snug text-muted-foreground">{s.reason}</span>}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          )}
        />

        {/* Carrocería: la etapa la mueve también el Técnico; la primera (Recepción) la pone el guardado al pasar a En
            Taller, con su entrada en la bitácora. */}
        {status === "En Taller" && isBodywork && (
          <FormField
            control={control}
            name="bodyworkStage"
            render={({ field }) => (
              <FormItem className="min-w-40 flex-1">
                <Label htmlFor="order-stage" className="type-eyebrow text-xs">
                  Etapa
                </Label>
                <Select onValueChange={field.onChange} value={field.value ?? ""} disabled={isReadOnly || isLocked}>
                  <SelectTrigger id="order-stage">
                    <SelectValue placeholder="Recepción (al guardar)" />
                  </SelectTrigger>
                  <SelectContent>
                    {BODYWORK_STAGES.map((stage) => (
                      <SelectItem key={stage.id} value={stage.id}>
                        {stageNumber(stage.id)}. {stage.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormItem>
            )}
          />
        )}

        {/* Mecánica: subestado (solo En Taller y con la mecánica encendida, D13) */}
        {status === "En Taller" && showMechanical && (
          <FormField
            control={control}
            name={"subStatus" as any}
            render={({ field }) => (
              <FormItem className="min-w-40 flex-1">
                <Label htmlFor="order-substatus" className="type-eyebrow text-xs">
                  Sub-estado
                </Label>
                <Select
                  onValueChange={field.onChange}
                  value={field.value ?? "Sin sub-estado"}
                  disabled={isReadOnly}
                >
                  <SelectTrigger id="order-substatus">
                    <SelectValue placeholder="Sub-estado" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Sin sub-estado">Sin sub-estado</SelectItem>
                    {/* Un subestado de antes (p. ej. «Reparando») se sigue mostrando aunque ya no se ofrezca. */}
                    {field.value && field.value !== "Sin sub-estado" && !(MECHANICAL_SUBSTATUSES as readonly string[]).includes(field.value) && (
                      <SelectItem value={field.value}>{field.value}</SelectItem>
                    )}
                    {MECHANICAL_SUBSTATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormItem>
            )}
          />
        )}

        {/* Autosave indicator + Save/Cancel buttons */}
        {!isReadOnly && (
          <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <AutosaveIndicator
              status={autosaveStatus}
              lastSavedAt={lastSavedAt}
              hasUnsavedChanges={hasUnsavedChanges}
            />
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                onClick={onSave}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <Loader2 className="animate-spin mr-2 h-4 w-4" aria-hidden />
                ) : (
                  <Save className="mr-2 h-4 w-4" aria-hidden />
                )}
                Guardar
              </Button>
              {onCancel && status !== "Cancelado" && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={onCancel}
                  disabled={isSubmitting}
                >
                  <Ban className="mr-2 h-4 w-4" aria-hidden />
                  {status === "Cotizacion" ? "Cancelar cotización" : "Cancelar orden"}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Appointment date-time dialog */}
      <Dialog open={apptDialogOpen} onOpenChange={setApptDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{isBodywork ? "Cita de valoración" : "Seleccionar Fecha y Hora de Cita"}</DialogTitle>
            <DialogDescription>
              {isBodywork
                ? "Elige el día y la hora en que el cliente trae el vehículo a valorar. El ingreso se propone después, con el anticipo y los materiales listos."
                : "Elige el día y la hora exacta para agendar este servicio."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <Popover open={calOpen} onOpenChange={setCalOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn("w-full justify-start text-left font-normal", !apptDate && "text-muted-foreground")}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" aria-hidden />
                  {apptDate ? format(apptDate, "EEEE, dd 'de' MMMM yyyy", { locale: es }) : "Seleccionar día"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <NewCalendar
                  onChange={(d) => {
                    if (d && !Array.isArray(d)) {
                      setApptDate(d);
                      setCalOpen(false);
                    }
                  }}
                  value={apptDate}
                  minDate={new Date()}
                  locale="es-MX"
                />
              </PopoverContent>
            </Popover>

            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
              <Input
                type="time"
                aria-label="Hora de la cita"
                value={apptTimeStr}
                onChange={(e) => setApptTimeStr(e.target.value)}
                className="text-base tabular-nums"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setApptDialogOpen(false);
                  setValue("status", statusBeforeAppt, { shouldDirty: true });
                }}
              >
                Cancelar
              </Button>
              <Button className="flex-1" onClick={handleConfirmAppointment} disabled={!apptDate}>
                Confirmar Cita
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
