// src/app/(app)/servicios/components/editor/service-editor.tsx
"use client";
import type { AutosaveStatus } from "@/hooks/useAutosave";

import React, { useState } from "react";
import { useFormContext, type FieldErrors } from "react-hook-form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DollarSign, Settings, ClipboardList, Wrench, Paintbrush, Car, User as UserIcon } from "lucide-react";
import { FormField, FormItem } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import type {
  ServiceRecord,
  Vehicle,
  User,
  InventoryItem,
  ServiceTypeRecord,
  InventoryCategory,
  Supplier,
  NextServiceInfo,
} from "@/types";
import type { ServiceFormValues } from "@/schemas/service-form";
import type { ItemFormValues as InventoryItemFormValues } from "@/app/(app)/punto-de-venta/components/dialogs/item-dialog";

import { VehicleInfoCard } from "../cards/vehicle-info-card";
import { MileageServiceCard } from "../cards/mileage-service-card";
import { StatusControlsCard } from "../cards/status-controls-card";
import { ServiceItemsEditor } from "./service-items-editor";
import { ServiceSummary as PaymentSummary } from "../ServiceSummary";
import { SignatureDialog } from "../dialogs/signature-dialog";
import { cn } from "@/lib/utils";
import { SERVICE_LINE_LABELS, serviceLineOf, type ServiceLine } from "@/lib/bodywork";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import { BodyworkHeaderSummary, type BodyworkOrderMeta } from "../cards/bodywork-summary";

// Lazy load tabs that may be heavy
const TabReceptionDelivery = React.lazy(() =>
  import("../tabs/tab-reception-delivery").then((m) => ({ default: m.TabReceptionDelivery }))
);
const TabInspection = React.lazy(() =>
  import("../tabs/tab-inspection").then((m) => ({ default: m.TabInspection }))
);
const TabBodywork = React.lazy(() =>
  import("../tabs/tab-bodywork").then((m) => ({ default: m.TabBodywork }))
);

const TAB_TRIGGER_CLASS =
  "shrink-0 flex-1 min-w-max px-4 py-2.5 rounded-lg text-sm font-bold transition-all duration-200 whitespace-nowrap data-[state=active]:bg-red-600 data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:scale-[1.02] dark:data-[state=active]:bg-red-700 dark:data-[state=active]:text-white dark:data-[state=active]:ring-white/10 hover:bg-black/5 dark:hover:bg-white/5 gap-1.5";

export interface ServiceEditorProps {
  initialData: ServiceRecord | null;
  vehicles: Vehicle[];
  users: User[];
  inventoryItems: InventoryItem[];
  serviceTypes: ServiceTypeRecord[];
  categories: InventoryCategory[];
  suppliers: Supplier[];
  onSave: (values: ServiceFormValues) => Promise<ServiceRecord | void>;
  /** «Entregar y Cobrar»; sin él (rol sin permiso de cobro) no se muestra. */
  onComplete?: () => void;
  /** Abre «Cancelar orden»; sin él no se muestra. */
  onCancel?: () => void;
  /** Vehículo que trae la cita al crear la orden desde la Agenda. */
  presetVehicleId?: string;
  /** El Técnico no cambia el estado. */
  canChangeStatus?: boolean;
  /** Orden entregada o cancelada: sus trabajos ya no se editan (su stock y su caja ya se movieron). */
  lockItems?: boolean;
  /** services:view_profits */
  showProfit?: boolean;
  onValidationErrors: (errors: FieldErrors<ServiceFormValues>) => void;
  onOpenNewVehicleDialog: (vehicle?: Partial<Vehicle> | null) => void;
  onNewInventoryItemCreated: (values: InventoryItemFormValues) => Promise<InventoryItem>;
  isReadOnly?: boolean;
  currentUser?: User | null;
  activeTab?: string;
  onTabChange?: (v: string) => void;
  isChecklistWizardOpen?: boolean;
  setIsChecklistWizardOpen?: (v: boolean) => void;
  // Autosave props
  autosaveStatus?: AutosaveStatus;
  lastSavedAt?: Date | null;
  hasUnsavedChanges?: boolean;
  /** Hay un guardado en vuelo o en fila (autoguardado incluido): «Guardar» y «Entregar y Cobrar» esperan. */
  isSaving?: boolean;
  /** Carrocería: promesa y bitácoras tal como están en Firestore (no son campos del formulario). */
  bodyworkMeta?: BodyworkOrderMeta;
  /** Registra el ingreso y mueve la fecha compromiso con motivo; el Técnico no. */
  canManagePromise?: boolean;
  onFixPromise?: () => Promise<void>;
  onReschedulePromise?: (input: { extraBusinessDays: number; reason: string }) => Promise<void>;
  /** La línea solo se elige en una cotización y con la mecánica encendida. */
  canChangeServiceLine?: boolean;
  /** La orden como está en Firestore (null en un borrador): decide los estados que ofrece el selector. */
  savedRecord?: ServiceRecord | null;
  /** Carrocería: la tarjeta «Antes del ingreso» (anticipo, pintura, piezas y propuesta de ingreso). */
  preIntake?: React.ReactNode;
}

export function ServiceEditor({
  initialData,
  vehicles,
  users,
  inventoryItems,
  serviceTypes,
  categories,
  suppliers,
  onSave,
  onComplete,
  onCancel,
  presetVehicleId,
  canChangeStatus = true,
  lockItems = false,
  showProfit = false,
  onValidationErrors,
  onOpenNewVehicleDialog,
  onNewInventoryItemCreated,
  isReadOnly,
  currentUser,
  activeTab = "jobs",
  onTabChange,
  isChecklistWizardOpen = false,
  setIsChecklistWizardOpen,
  autosaveStatus,
  lastSavedAt,
  hasUnsavedChanges,
  isSaving = false,
  bodyworkMeta = {},
  canManagePromise = false,
  onFixPromise,
  onReschedulePromise,
  canChangeServiceLine = false,
  savedRecord = null,
  preIntake,
}: ServiceEditorProps) {
  const { handleSubmit, watch, setValue, control, formState: { isSubmitting } } = useFormContext<ServiceFormValues>();
  const { config, status: configStatus } = useWorkshopConfig();
  const configLoaded = configStatus === "ready" || configStatus === "error";
  const serviceLine = serviceLineOf({ serviceLine: watch("serviceLine") });
  const isBodywork = serviceLine === "bodywork";
  // D13: lo mecánico (checklist, kilometraje, próximo servicio) solo con la mecánica encendida y en sus órdenes.
  const showMechanical = config.features.mecanica && serviceLine === "mechanical";
  const visibleTabs = ["jobs", ...(isBodywork ? ["bodywork"] : []), "reception-delivery", ...(showMechanical ? ["inspection"] : [])];
  const currentTab = visibleTabs.includes(activeTab) ? activeTab : "jobs";
  // isSubmitting de react-hook-form no basta: un reset() del autoguardado lo regresa a false a mitad de un «Guardar».
  const isBusy = isSubmitting || isSaving;
  // completeService solo entrega una orden de carrocería que ya ingresó; el cobro guarda antes el estado del formulario.
  const bodyworkNotInShop = isBodywork && watch("status") !== "En Taller";

  const [signatureOpen, setSignatureOpen] = useState(false);
  const [signatureType, setSignatureType] = useState<"reception" | "delivery" | "advisor" | "technician" | null>(null);

  const serviceItems = watch("serviceItems");
  const totalCost = React.useMemo(
    () => (serviceItems || []).reduce((sum: number, item: any) => sum + (Number(item?.sellingPrice) || 0), 0),
    [serviceItems]
  );

  // Show all active users in both selects.
  // Deduplicate by ID to prevent React "duplicate key" warnings.
  const activeUsers = React.useMemo(() => {
    const seen = new Map<string, User>();
    for (const u of users) {
      if (!seen.has(u.id)) seen.set(u.id, u);
    }
    return Array.from(seen.values());
  }, [users]);
  
  const currentAdvisorId = watch("serviceAdvisorId");
  const currentAdvisorName = watch("serviceAdvisorName");
  const advisors = React.useMemo(() => {
    const list = [...activeUsers];
    if (currentAdvisorId && !list.some((u) => u.id === currentAdvisorId)) {
      list.push({ id: currentAdvisorId, name: currentAdvisorName || "Usuario Eliminado" } as User);
    }
    return list;
  }, [activeUsers, currentAdvisorId, currentAdvisorName]);

  const currentTechId = watch("technicianId");
  const currentTechName = watch("technicianName");
  const technicians = React.useMemo(() => {
    const list = [...activeUsers];
    if (currentTechId && !list.some((u) => u.id === currentTechId)) {
      list.push({ id: currentTechId, name: currentTechName || "Usuario Eliminado" } as User);
    }
    return list;
  }, [activeUsers, currentTechId, currentTechName]);

  const handleOpenSig = (type: typeof signatureType) => {
    setSignatureType(type);
    setSignatureOpen(true);
  };

  const handleSaveSig = (dataUrl: string) => {
    const map: Record<string, string> = {
      reception: "customerSignatureReception",
      delivery: "customerSignatureDelivery",
      advisor: "serviceAdvisorSignatureDataUrl",
      technician: "technicianSignatureDataUrl",
    };
    const field = signatureType ? map[signatureType] : null;
    if (field) setValue(field as any, dataUrl, { shouldDirty: true });
    setSignatureOpen(false);
  };

  return (
    <>
      {/* Sin <form>: los diálogos con formulario propio (compra, alta de insumo) se montan en portales dentro de este
          árbol y su submit subía por React hasta el form de la orden, que la guardaba y navegaba (SRV-10). */}
      <div id="service-form">
        {/* ── STICKY HEADER ─────────────────────────────────────── */}
        <div
          className={cn(
            // Fijo solo en pantallas anchas (una fila): en móvil y tableta las tarjetas apiladas tapaban la orden. Desde `lg`
            // el menú es una columna sin barra superior (Corte 13), así que en `xl` va pegado arriba.
            "xl:sticky xl:top-0 z-40 py-4 mb-6",
            "flex flex-col xl:flex-row gap-4 items-stretch",
            "bg-background/95 backdrop-blur-md border-b shadow-xs sm:-mx-6 sm:px-6"
          )}
        >
          {/* Card 1: Vehicle + Mileage */}
          <Card className="flex-1 shadow-xs border border-border/50 bg-card overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border/30 h-full">
              {/* Left: vehicle info */}
              <div className="p-4 bg-card flex items-center">
                <div className="w-full">
                  <VehicleInfoCard
                    vehicles={vehicles}
                    onEditVehicle={(v) => onOpenNewVehicleDialog(v)}
                    initialVehicleId={presetVehicleId ?? initialData?.vehicleId}
                  />
                </div>
              </div>
              {/* Right: km y próximo servicio (mecánica) o etapa y fecha compromiso (carrocería) */}
              <div className="p-4 bg-card flex items-center">
                <div className="w-full">
                  {isBodywork ? (
                    <BodyworkHeaderSummary meta={bodyworkMeta} />
                  ) : showMechanical ? (
                  <MileageServiceCard
                    nextServiceInfo={(watch("nextServiceInfo" as any) as NextServiceInfo) || {}}
                    onUpdate={(info: NextServiceInfo) =>
                      setValue("nextServiceInfo" as any, info, { shouldDirty: true })
                    }
                    currentMileage={watch("mileage")}
                    onUpdateCurrentMileage={(m) =>
                      setValue("mileage", m, { shouldValidate: true, shouldDirty: true })
                    }
                  />
                  ) : configLoaded ? (
                    <p className="text-sm text-muted-foreground">Orden de mecánica de antes del cambio a carrocería.</p>
                  ) : null}
                </div>
              </div>
            </div>
          </Card>

          {/* Card 2: Status + Advisor/Technician compact row */}
          <Card className="w-full xl:w-[420px] shrink-0 shadow-xs border border-border/50 bg-card p-4">
            <StatusControlsCard
              onSave={() => handleSubmit(onSave, onValidationErrors)()}
              onCancel={onCancel}
              isSubmitting={isBusy}
              isReadOnly={isReadOnly}
              canChangeStatus={canChangeStatus}
              autosaveStatus={autosaveStatus}
              lastSavedAt={lastSavedAt}
              hasUnsavedChanges={hasUnsavedChanges}
              savedRecord={savedRecord}
            />
          </Card>
        </div>

        {/* ── TABS ───────────────────────────────────────────────── */}
        <div className="pb-24">
          <Tabs
            value={currentTab}
            onValueChange={onTabChange}
            className="w-full"
          >
            <TabsList className="flex gap-1 p-1.5 h-auto w-full md:w-fit bg-muted/70 backdrop-blur-xs rounded-xl overflow-x-auto ring-1 ring-muted mb-6 justify-start scrollbar-hide">
              <TabsTrigger value="jobs" className={TAB_TRIGGER_CLASS}>
                {isBodywork ? <Car className="h-4 w-4 shrink-0" /> : <Wrench className="h-4 w-4 shrink-0" />}
                <span>{isBodywork ? "Piezas" : "Trabajos"}</span>
              </TabsTrigger>
              {isBodywork && (
                <TabsTrigger value="bodywork" className={TAB_TRIGGER_CLASS}>
                  <Paintbrush className="h-4 w-4 shrink-0" />
                  <span>Carrocería y pintura</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="reception-delivery" className={TAB_TRIGGER_CLASS}>
                <ClipboardList className="h-4 w-4 shrink-0" />
                <span>Recepción y Entrega</span>
              </TabsTrigger>
              {showMechanical && (
                <TabsTrigger value="inspection" className={TAB_TRIGGER_CLASS}>
                  <Settings className="h-4 w-4 shrink-0" />
                  <span>Servicio Mecánico</span>
                </TabsTrigger>
              )}
            </TabsList>

            {/* ── TAB: TRABAJOS ── */}
            <TabsContent value="jobs" className="space-y-6">
              {isBodywork && preIntake}

              {/* Advisor + Technician selectors (y la línea, si la mecánica está encendida) */}
              <div
                className={cn(
                  "grid grid-cols-1 gap-4 bg-muted/20 p-4 rounded-xl border border-border/50",
                  canChangeServiceLine && config.features.mecanica ? "md:grid-cols-3" : "md:grid-cols-2"
                )}
              >
                {canChangeServiceLine && config.features.mecanica && (
                  <FormItem>
                    <Label>Línea de servicio</Label>
                    <Select
                      value={serviceLine}
                      onValueChange={(v) => setValue("serviceLine", v as ServiceLine, { shouldDirty: true })}
                      disabled={isReadOnly}
                    >
                      <SelectTrigger className="bg-card shadow-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(SERVICE_LINE_LABELS) as ServiceLine[]).map((line) => (
                          <SelectItem key={line} value={line}>
                            {SERVICE_LINE_LABELS[line]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
                <FormField
                  control={control}
                  name="serviceAdvisorId"
                  render={({ field }) => (
                    <FormItem>
                      <Label className="flex items-center gap-1.5">
                        <UserIcon className="h-4 w-4 text-muted-foreground" /> Asesor de Servicio
                      </Label>
                      <Select
                        key={`advisor-${field.value || "none"}`}
                        defaultValue={field.value || undefined}
                        onValueChange={(val) => {
                          const u = advisors.find((a) => a.id === val);
                          field.onChange(val);
                          setValue("serviceAdvisorName", u?.name ?? "", { shouldDirty: true });
                          setValue("serviceAdvisorSignatureDataUrl", (u as any)?.signatureDataUrl ?? null, { shouldDirty: true });
                        }}
                      >
                        <SelectTrigger className="bg-card shadow-xs">
                          <SelectValue placeholder="Seleccione asesor..." />
                        </SelectTrigger>
                        <SelectContent>
                          {advisors.map((a) => (
                            <SelectItem key={a.id} value={a.id}>
                              {a.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />

                <FormField
                  control={control}
                  name="technicianId"
                  render={({ field }) => (
                    <FormItem>
                      <Label className="flex items-center gap-1.5">
                        <Wrench className="h-4 w-4 text-muted-foreground" /> Técnico Asignado
                      </Label>
                      <Select
                        key={`tech-${field.value || "none"}`}
                        defaultValue={field.value || undefined}
                        onValueChange={(val) => {
                          const u = technicians.find((t) => t.id === val);
                          field.onChange(val);
                          setValue("technicianName", u?.name ?? "", { shouldDirty: true });
                          setValue("technicianSignatureDataUrl", (u as any)?.signatureDataUrl ?? null, { shouldDirty: true });
                        }}
                      >
                        <SelectTrigger className="bg-card shadow-xs">
                          <SelectValue placeholder="Seleccione técnico..." />
                        </SelectTrigger>
                        <SelectContent>
                          {technicians.map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
              </div>

              {/* Items list + summary */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className="xl:col-span-8">
                  <ServiceItemsEditor
                    inventoryItems={inventoryItems}
                    serviceTypes={serviceTypes}
                    technicians={technicians}
                    mode="service"
                    onNewInventoryItemCreated={onNewInventoryItemCreated}
                    categories={categories}
                    suppliers={suppliers}
                    isReadOnly={isReadOnly || lockItems}
                  />
                </div>
                <div className="xl:col-span-4 sticky top-48 space-y-4">
                  <PaymentSummary showProfit={showProfit} />

                  {!!initialData?.id &&
                    onComplete &&
                    watch("status") !== "Entregado" &&
                    watch("status") !== "Cancelado" &&
                    !isReadOnly && (
                      <div className="space-y-1">
                        <Button
                          type="button"
                          onClick={() => onComplete?.()}
                          disabled={isBusy || !(serviceItems?.length) || watch("status") === "Cotizacion" || bodyworkNotInShop}
                          className="w-full bg-blue-600 hover:bg-blue-700 shadow-md h-12 text-base font-semibold"
                          title={
                            watch("status") === "Cotizacion"
                              ? "No puedes entregar un servicio en estado Cotización."
                              : !(serviceItems?.length)
                                ? "Agrega al menos un trabajo para entregar."
                                : totalCost <= 0
                                  ? "Entregar sin cobro: el total es $0 (garantía)."
                                  : "Entregar y cobrar este servicio"
                          }
                        >
                          <DollarSign className="mr-2 h-5 w-5" /> {totalCost > 0 ? "Entregar y Cobrar" : "Entregar"}
                        </Button>
                        {bodyworkNotInShop && watch("status") !== "Cotizacion" && (
                          <p className="text-xs text-muted-foreground text-center">
                            Una orden de carrocería se entrega desde «En Taller».
                          </p>
                        )}
                      </div>
                    )}
                </div>
              </div>
            </TabsContent>

            {/* ── TAB: RECEPCION Y ENTREGA ── */}
            <TabsContent value="reception-delivery" className="space-y-6">
              <React.Suspense fallback={<div className="animate-pulse h-64 bg-muted rounded-xl" />}>
                <TabReceptionDelivery
                  isReadOnly={isReadOnly}
                  onOpenSignature={handleOpenSig}
                />
              </React.Suspense>
            </TabsContent>

            {/* ── TAB: CARROCERÍA Y PINTURA ── */}
            {isBodywork && (
              <TabsContent value="bodywork" className="space-y-6">
                <React.Suspense fallback={<div className="animate-pulse h-64 bg-muted rounded-xl" />}>
                  <TabBodywork
                    meta={bodyworkMeta}
                    isReadOnly={isReadOnly}
                    canManagePromise={canManagePromise}
                    onFixPromise={onFixPromise}
                    onReschedulePromise={onReschedulePromise}
                  />
                </React.Suspense>
              </TabsContent>
            )}

            {/* ── TAB: INSPECCION (mecánica) ── */}
            {showMechanical && (
              <TabsContent value="inspection" className="space-y-6">
                <React.Suspense fallback={<div className="animate-pulse h-64 bg-muted rounded-xl" />}>
                  <TabInspection
                    isWizardOpen={isChecklistWizardOpen}
                    setIsWizardOpen={setIsChecklistWizardOpen ?? (() => {})}
                  />
                </React.Suspense>
              </TabsContent>
            )}
          </Tabs>
        </div>
      </div>

      <SignatureDialog
        open={signatureOpen}
        onOpenChange={setSignatureOpen}
        onSave={handleSaveSig}
        title={
          signatureType === "reception"
            ? "Firma de Recepción"
            : signatureType === "delivery"
            ? "Firma de Entrega"
            : signatureType === "advisor"
            ? "Firma del Asesor"
            : "Firma del Técnico"
        }
      />
    </>
  );
}
