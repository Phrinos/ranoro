// src/app/(app)/servicios/[id]/page.tsx
"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { useRouter, useParams } from "next/navigation";
import {
  serviceService,
  inventoryService,
  adminService,
} from "@/lib/services";
import { Loader2, Ban, ArrowLeft, Trash2, AlertTriangle } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Textarea } from "@/components/ui/textarea";
import { ServiceEditor } from "../components/editor/service-editor";
import type {
  ServiceRecord,
  Vehicle,
  User,
  InventoryItem,
  ServiceTypeRecord,
  InventoryCategory,
  Supplier,
} from "@/types";
import { VehicleDialog } from "@/app/(app)/vehiculos/components/vehicle-dialog";
import type { VehicleFormValues } from "@/schemas/vehicle-form-schema";
import { serviceAutosaveSchema, serviceFormSchema, type ServiceFormValues } from "@/schemas/service-form";
import { PageHeader } from "@/components/page-header";
import { AUTH_USER_LOCALSTORAGE_KEY } from "@/lib/constants/app";
import { Button } from "@/components/ui/button";
import {
  FormProvider,
  useForm,
  type FieldErrors,
  type SubmitErrorHandler,
  type Resolver,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { doc, collection, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebaseClient";
import { TicketPreviewModal } from "@/app/(app)/ticket/components";
import { PhotoReportModal } from "@/app/(app)/servicios/components/PhotoReportModal";
import { PaymentDetailsDialog } from "@/components/shared/PaymentDetailsDialog";
import { formatCurrency } from "@/lib/utils";
import { useAutosave } from "@/hooks/useAutosave";
import { nanoid } from "nanoid";
import {
  FIELD_LABELS,
  editorMoneyGuard,
  hydrateServiceRecord,
  recordToPayload,
  toServicePayload,
  type SaveMode,
} from "@/lib/service-record";
import { createServiceSaveQueue, SaveBlockedError } from "@/lib/service-save-queue";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { SaveServiceResult } from "@/lib/services/service.service";
import type { ItemFormValues as InventoryItemFormValues } from "@/app/(app)/punto-de-venta/components/dialogs/item-dialog";
import { createInventoryItemFromForm } from "../components/new-inventory-item";

type LooseSetValue = (name: string, value: unknown, options?: { shouldDirty?: boolean }) => void;

/** Errores de zod → un mensaje por línea, con el número de trabajo cuando el error es de una partida. */
function collectErrorMessages(errors: FieldErrors<ServiceFormValues>): string[] {
  const messages: string[] = [];
  for (const [key, error] of Object.entries(errors)) {
    if (!error) continue;
    if (key === "serviceItems") {
      const itemErrors = error as unknown as Array<Record<string, { message?: string } | undefined> | undefined> & {
        message?: string;
        root?: { message?: string };
      };
      if (Array.isArray(itemErrors)) {
        itemErrors.forEach((itemError, index) => {
          if (!itemError) return;
          for (const field of ["name", "itemName", "sellingPrice"]) {
            const message = itemError[field]?.message;
            if (message) messages.push(`Trabajo #${index + 1}: ${message}`);
          }
        });
      }
      const arrayMessage = itemErrors.message ?? itemErrors.root?.message;
      if (arrayMessage) messages.push(arrayMessage);
      continue;
    }
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) messages.push(message);
  }
  return [...new Set(messages)];
}

// ──────────────────────────────────────────────────────────────────────────────

export default function ServicioEditorPage() {
  const { toast } = useToast();
  const router = useRouter();
  const params = useParams();
  const serviceId = params.id as string | undefined;
  const isEditMode = serviceId !== "nuevo";

  // ── State ──
  const [initialData, setInitialData] = useState<ServiceRecord | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [serviceTypes, setServiceTypes] = useState<ServiceTypeRecord[]>([]);
  const [categories, setCategories] = useState<InventoryCategory[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [serviceHistory, setServiceHistory] = useState<ServiceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [recordForPreview, setRecordForPreview] = useState<ServiceRecord | null>(null);
  const [activeTab, setActiveTab] = useState("jobs");
  const [isChecklistWizardOpen, setIsChecklistWizardOpen] = useState(false);
  const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);
  const [isVehicleFormDialogOpen, setIsVehicleFormDialogOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Partial<Vehicle> | null>(null);
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false);
  const [serviceToComplete, setServiceToComplete] = useState<ServiceRecord | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");

  const redirectUrl = useRef<string | null>(null);
  const hydratedRef = useRef<string | null>(null);
  // Campos en conflicto ya avisados: el autoguardado no vuelve a abrir el diálogo cada 30 s por el mismo conflicto.
  const lastConflictRef = useRef<string>("");
  // Sube cada vez que el usuario resuelve un conflicto: un autoguardado que ya estaba en vuelo no vuelve a abrir el aviso.
  const conflictEpochRef = useRef(0);
  const [conflict, setConflict] = useState<{ result: SaveServiceResult; mode: SaveMode } | null>(null);

  // ── Form ──
  const methods = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceFormSchema) as Resolver<ServiceFormValues, any>,
    mode: "onSubmit",
    reValidateMode: "onChange",
    shouldUnregister: false,
    defaultValues: {
      status: "Cotizacion",
      vehicleId: "",
      serviceAdvisorId: "",
      technicianId: "",
      serviceItems: [],
      serviceDate: new Date(),
      photoReports: [],
      mileage: null,
    },
  });

  // Guardados en fila (autoguardado, «Guardar», cobro, conflicto); cada uno toma la foto y la base al ejecutarse.
  const usersRef = useRef<User[]>(users);
  useEffect(() => {
    usersRef.current = users;
  }, [users]);
  const [savesInFlight, setSavesInFlight] = useState(0);
  const [saveQueue] = useState(() =>
    createServiceSaveQueue({
      getValues: () => methods.getValues() as Record<string, unknown>,
      setField: (field, value) => (methods.setValue as unknown as LooseSetValue)(field, value, { shouldDirty: false }),
      getDefaults: () => ({ ...(methods.formState.defaultValues ?? {}) }) as Record<string, unknown>,
      canSave: (mode, values) =>
        (mode === "explicit" ? serviceFormSchema : serviceAutosaveSchema).safeParse(values).success,
      guard: (values, persisted) =>
        editorMoneyGuard({
          local: toServicePayload(values),
          base: persisted?.base ?? null,
          payments: (persisted?.record as { payments?: unknown } | undefined)?.payments,
        }),
      save: (input) => serviceService.saveService(input),
      getUsers: () => usersRef.current,
      onPendingChange: setSavesInFlight,
    })
  );

  // ── Hydrate form when data arrives ──
  // Reset whenever BOTH initialData and users are available.
  // We track a composite key so that we re-reset when users arrive after initialData.
  const lastHydrationKey = useRef<string>("");

  useEffect(() => {
    if (!initialData?.id) return;
    // Build a key that changes when meaningful data changes
    const key = `${initialData.id}|u=${users.length}`;
    if (lastHydrationKey.current === key) return;

    methods.reset(hydrateServiceRecord(initialData, users));
    saveQueue.load(isEditMode ? { record: initialData, base: recordToPayload(initialData) } : null);
    lastHydrationKey.current = key;
    hydratedRef.current = initialData.id;
  }, [initialData, users, methods, isEditMode, saveQueue]);

  // ── Sync advisor name when id changes ──
  const advisorId = methods.watch("serviceAdvisorId");
  useEffect(() => {
    if (!users.length || !advisorId) return;
    const u = users.find((x) => x.id === advisorId);
    if (u) {
      methods.setValue("serviceAdvisorName", u.name ?? "", { shouldDirty: false });
      methods.setValue("serviceAdvisorSignatureDataUrl", u.signatureDataUrl ?? null, {
        shouldDirty: false,
      });
    }
  }, [advisorId, users, methods]);

  // ── Data fetching ──
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      const authUserStr = localStorage.getItem(AUTH_USER_LOCALSTORAGE_KEY);
      const user = authUserStr ? JSON.parse(authUserStr) : null;
      setCurrentUser(user);

      try {
        const results = await Promise.allSettled([
          inventoryService.onVehiclesUpdatePromise(),
          adminService.onUsersUpdatePromise(),
          inventoryService.onItemsUpdatePromise(),
          inventoryService.onServiceTypesUpdatePromise(),
          inventoryService.onCategoriesUpdatePromise(),
          inventoryService.onSuppliersUpdatePromise(),
          serviceService.onServicesUpdatePromise(),
        ]);

        const getVal = (r: PromiseSettledResult<any>, def: any = []) =>
          r.status === "fulfilled" ? r.value : def;

        setVehicles(getVal(results[0]));
        setUsers(getVal(results[1]));
        setInventoryItems(getVal(results[2]));
        setServiceTypes(getVal(results[3]));
        setCategories(getVal(results[4]));
        setSuppliers(getVal(results[5]));
        setServiceHistory(getVal(results[6]));

        if (isEditMode && serviceId) {
          const serviceData = await serviceService.getDocById("serviceRecords", serviceId);
          if (!serviceData) setNotFound(true);
          else setInitialData(serviceData);
        } else if (user) {
          const newId = doc(collection(db, "serviceRecords")).id;
          // El publicId nace con el borrador: cada guardado reusa el mismo y no deja copias públicas huérfanas (SRV-V01).
          const draft = {
            id: newId,
            publicId: nanoid(10),
            status: "Cotizacion",
            serviceDate: new Date(),
            vehicleId: "",
            serviceItems: [{ id: "item_1", name: "", itemName: "", sellingPrice: undefined, suppliesUsed: [] }],
            serviceAdvisorId: user.id,
            serviceAdvisorName: user.name,
            serviceAdvisorSignatureDataUrl: user.signatureDataUrl ?? null,
            photoReports: [],
          };
          setInitialData(draft as any);
        }
      } catch (error) {
        console.error("Error fetching data:", error);
        toast({ title: "Error al cargar datos", variant: "destructive" });
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [serviceId, isEditMode]);

  // ── Share dialog ──
  const handleShowShareDialog = useCallback(
    async (service: ServiceRecord, redirect?: string) => {
      setRecordForPreview(service);
      setIsShareDialogOpen(true);
      if (redirect) redirectUrl.current = redirect;

      if (!service.publicId) {
        try {
          const newPublicId = Math.random().toString(36).slice(2, 18);
          await serviceService.updateService(service.id, { publicId: newPublicId });
          setRecordForPreview((prev) =>
            prev && prev.id === service.id ? { ...prev, publicId: newPublicId } : prev
          );
        } catch {
          toast({ title: "No se pudo generar el enlace público", variant: "destructive" });
        }
      }
    },
    [toast]
  );

  const handleShareDialogClose = (isOpen: boolean) => {
    setIsShareDialogOpen(isOpen);
    if (!isOpen && redirectUrl.current) {
      router.push(redirectUrl.current);
      redirectUrl.current = null;
    }
  };

  // ── Form handlers ──
  const onValidationErrors: SubmitErrorHandler<ServiceFormValues> = (errors) => {
    const messages = collectErrorMessages(errors);
    toast({
      title: "Formulario Incompleto",
      description: messages.join("\n") || "Por favor, revise todos los campos marcados.",
      variant: "destructive",
    });
  };

  /** Guardado explícito (estado y cita incluidos), en la fila. Deja como defaults lo que quedó guardado. */
  const saveExplicit = useCallback(async (): Promise<SaveServiceResult> => {
    const { result, defaults } = await saveQueue.run("explicit");
    methods.reset(defaults as ServiceFormValues, { keepValues: true, keepErrors: true });
    if (!result) throw new Error("No se pudo guardar la orden.");
    return result;
  }, [saveQueue, methods]);

  // Lo demás ya se guardó; los campos en conflicto esperan a que el usuario elija versión.
  const showConflict = useCallback((result: SaveServiceResult, mode: SaveMode) => {
    const key = result.plan.conflicts.join(",");
    if (mode === "autosave" && lastConflictRef.current === key) return;
    lastConflictRef.current = key;
    setConflict({ result, mode });
  }, []);

  const notifySaveError = useCallback(
    (error: unknown, title: string) => {
      if (error instanceof SaveBlockedError && error.incompleteForm) void methods.trigger();
      const description = error instanceof Error ? error.message : "No se pudo guardar la orden.";
      toast({ title, description, variant: "destructive" });
    },
    [toast, methods]
  );

  const handleSaveService = async () => {
    setIsSubmitting(true);
    try {
      const authUserStr = localStorage.getItem(AUTH_USER_LOCALSTORAGE_KEY);
      const cu = authUserStr ? JSON.parse(authUserStr) : null;
      if (!cu) throw new Error("No se pudo identificar al usuario.");

      toast({ title: isEditMode ? "Guardando cambios…" : "Creando cotización…" });

      const result = await saveExplicit();
      if (result.plan.conflicts.length) {
        showConflict(result, "explicit");
        return;
      }
      lastConflictRef.current = "";
      const saved = result.record;

      adminService.logAudit(
        isEditMode ? "Editar" : "Crear",
        `${isEditMode ? "Actualizó" : "Creó"} el servicio #${saved.folio || saved.id.slice(-6)} para ${saved.vehicleIdentifier} con un total de ${formatCurrency(saved.totalCost || 0)}.`,
        { entityType: "Servicio", entityId: saved.id, userId: cu.id, userName: cu.name }
      );

      if (isEditMode) {
        toast({ title: "Cambios Guardados Exitosamente" });
        const tab =
          saved.status === "Cotizacion"
            ? "cotizaciones"
            : saved.status === "Agendado"
            ? "agenda"
            : saved.status === "En Taller"
            ? "activos"
            : "historial";
        router.push(`/servicios?tab=${tab}`);
      } else {
        toast({ title: "Cotización Creada Exitosamente" });
        handleShowShareDialog(saved, `/servicios?tab=cotizaciones`);
      }
    } catch (e) {
      notifySaveError(e, "Error al Guardar");
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Autoguardado: escribe solo los campos del editor que cambiaron (firmas incluidas). El estado, la cita y la recepción
   * esperan a «Guardar» o a «Entregar y Cobrar» (siguen marcados como pendientes). La fila toma la foto al ejecutarse.
   */
  const handleQuietSave = useCallback(async (): Promise<ServiceFormValues | null> => {
    const epoch = conflictEpochRef.current;
    const { result, defaults, skipped } = await saveQueue.run("autosave");
    if (skipped === "blocked") return null;
    if (result?.plan.conflicts.length) {
      if (epoch === conflictEpochRef.current) showConflict(result, "autosave");
    } else if (result) {
      lastConflictRef.current = "";
    }
    return defaults as ServiceFormValues;
  }, [saveQueue, showConflict]);

  // ── Autosave ──
  const isDeliveredOrCancelled =
    initialData?.status === "Entregado" || initialData?.status === "Cancelado";

  const autosave = useAutosave({
    form: methods,
    onSave: handleQuietSave,
    interval: 30_000,
    enabled: !isDeliveredOrCancelled && !isLoading && !!initialData?.id,
    canSave: (values) => serviceAutosaveSchema.safeParse(values).success,
  });

  const formMode: "quote" | "service" = isEditMode
    ? initialData?.status === "Cotizacion"
      ? "quote"
      : "service"
    : "quote";

  const handleDeleteQuote = async () => {
    if (!initialData?.id) return;
    const serviceRef = doc(db, "serviceRecords", initialData.id);
    const publicRef = doc(db, "publicServices", initialData.publicId || initialData.id);
    const batch = writeBatch(db);
    batch.delete(serviceRef);
    batch.delete(publicRef);
    await batch.commit();
    toast({ title: "Cotización Eliminada" });
    router.push("/servicios?tab=cotizaciones");
  };

  const handleConfirmDelete = async () => {
    if (formMode !== "quote" && !cancellationReason.trim()) {
      toast({
        title: "Falta Motivo",
        description: "El motivo de eliminación es obligatorio por seguridad.",
        variant: "destructive",
      });
      return;
    }
    
    if (formMode === "quote") {
      await handleDeleteQuote();
    } else if (initialData?.id) {
      try {
        const authUserStr = localStorage.getItem(AUTH_USER_LOCALSTORAGE_KEY);
        const cu = authUserStr ? JSON.parse(authUserStr) : null;
        
        if (cu) {
          adminService.logAudit(
            "Editar",
            `Canceló el servicio #${folio} (se devolvió stock si aplicaba). Motivo: ${cancellationReason}`,
            { entityType: "Servicio", entityId: initialData.id, userId: cu.id, userName: cu.name }
          );
        }

        // Cancelar (no borrar): restaura el stock descontado y conserva el registro.
        await serviceService.cancelService(initialData.id, cancellationReason);
        toast({ title: "Servicio Cancelado", description: "El servicio fue cancelado y el stock devuelto si aplicaba." });
        router.push("/servicios?tab=historial");
      } catch (error) {
        toast({ title: "Error", description: "No se pudo cancelar el servicio.", variant: "destructive" });
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleOpenNewVehicleDialog = (vehicle?: Partial<Vehicle> | null) => {
    setEditingVehicle(vehicle ?? null);
    setIsVehicleFormDialogOpen(true);
  };

  const onVehicleCreated = useCallback(
    async (data: VehicleFormValues): Promise<Vehicle> => {
      const v = await inventoryService.addVehicle(data);
      toast({ title: "Vehículo Creado", description: `${v.make} ${v.model} ha sido agregado.` });
      setVehicles((prev) => [...prev, v]);
      return v;
    },
    [toast]
  );

  const handleSaveVehicle = async (data: VehicleFormValues) => {
    const v = await onVehicleCreated(data);
    methods.setValue("vehicleId", v.id, { shouldValidate: true, shouldDirty: true });
    setIsVehicleFormDialogOpen(false);
  };

  const handleNewInventoryItem = useCallback(async (values: InventoryItemFormValues): Promise<InventoryItem> => {
    const created = await createInventoryItemFromForm(values);
    setInventoryItems((prev) => [...prev, created]);
    return created;
  }, []);

  const handleOpenCompletionDialog = useCallback((service: ServiceRecord) => {
    setServiceToComplete(service);
    setIsPaymentDialogOpen(true);
  }, []);

  // Guarda de forma explícita (estado y firmas incluidos) y cobra sobre lo que quedó en Firestore.
  const handleDeliverAndCharge = () =>
    methods.handleSubmit(async () => {
      try {
        const result = await saveExplicit();
        if (result.plan.conflicts.length) {
          showConflict(result, "explicit");
          return;
        }
        // Otra persona pudo entregarla o cancelarla con el editor abierto: lo trajo el guardado y ya no se cobra.
        const status = result.record.status;
        if (status === "Entregado" || status === "Cancelado") {
          toast({
            title: "No se abrió el cobro",
            description: `La orden quedó ${status === "Entregado" ? "entregada" : "cancelada"}.`,
            variant: "destructive",
          });
          return;
        }
        handleOpenCompletionDialog(result.record);
      } catch (e) {
        notifySaveError(e, "Error al Guardar");
      }
    }, onValidationErrors)();

  /**
   * El usuario elige qué versión se queda en los campos en conflicto. «La guardada» la trae al formulario; «la mía» toma
   * lo del servidor como base (ya lo vio) y vuelve a guardar, así su valor se escribe sobre esa versión.
   */
  const resolveConflict = async (choice: "server" | "mine") => {
    const pending = conflict;
    setConflict(null);
    if (!pending) return;
    const { result, mode } = pending;
    const fields = result.plan.conflicts;
    lastConflictRef.current = "";
    conflictEpochRef.current += 1;

    if (choice === "server") {
      await saveQueue.acceptRemote(fields, result.synced, () => {
        const serverForm: Record<string, unknown> = { ...hydrateServiceRecord(result.synced, users) };
        const defaults: Record<string, unknown> = { ...(methods.formState.defaultValues ?? {}) };
        const setFormField = methods.setValue as unknown as LooseSetValue;
        for (const field of fields) {
          setFormField(field, serverForm[field], { shouldDirty: false });
          defaults[field] = serverForm[field];
        }
        methods.reset(defaults as ServiceFormValues, { keepValues: true, keepErrors: true });
      });
      return;
    }

    void saveQueue.acceptRemote(fields, result.synced);
    const schema = mode === "explicit" ? serviceFormSchema : serviceAutosaveSchema;
    if (!schema.safeParse(methods.getValues()).success) {
      toast({ title: "Revisa el formulario", description: "Corrige lo marcado y vuelve a guardar para conservar tus cambios." });
      return;
    }
    try {
      const { result: again, defaults, skipped } = await saveQueue.run(mode);
      methods.reset(defaults as ServiceFormValues, { keepValues: true, keepErrors: true });
      if (again?.plan.conflicts.length) {
        showConflict(again, mode);
      } else if (skipped === "blocked") {
        toast({ title: "Revisa el formulario", description: "Corrige lo marcado y vuelve a guardar para conservar tus cambios." });
      } else {
        autosave.markSaved();
        toast({ title: "Se guardaron tus cambios" });
      }
    } catch (e) {
      notifySaveError(e, "Error al Guardar");
    }
  };

  const handleConfirmCompletion = useCallback(
    async (service: ServiceRecord, paymentDetails: any) => {
      try {
        await serviceService.completeService(service, {
          ...paymentDetails,
          nextServiceInfo: methods.getValues("nextServiceInfo" as any),
        });
        toast({ title: "Servicio Completado" });
        const updated = {
          ...service,
          ...paymentDetails,
          status: "Entregado",
          deliveryDateTime: new Date().toISOString(),
        } as ServiceRecord;
        handleShowShareDialog(updated, "/servicios?tab=activos");
      } catch {
        toast({ title: "Error", description: "No se pudo completar el servicio.", variant: "destructive" });
      } finally {
        setIsPaymentDialogOpen(false);
      }
    },
    [toast, handleShowShareDialog, methods]
  );

  // ── Derived ──
  const isSuperAdmin = currentUser?.role === "Superadministrador";
  const isReadOnly =
    (initialData?.status === "Entregado" || initialData?.status === "Cancelado") &&
    !isSuperAdmin;

  const folio = initialData?.folio || initialData?.id?.slice(-6) || "";
  const pageTitle = (
    <div className="flex items-center gap-2">
      <Button
        variant="ghost"
        size="icon"
        onClick={() => {
          // Estado, cita y recepción solo se guardan con «Guardar»: no salir en silencio si quedan pendientes.
          if (autosave.hasUnsavedChanges && !window.confirm("Hay cambios sin guardar en esta orden. ¿Salir de todos modos?")) return;
          router.back();
        }}
        className="h-8 w-8 text-muted-foreground mr-1"
      >
        <ArrowLeft className="h-5 w-5" />
      </Button>
      <span>
        {isEditMode
          ? `Editar ${formMode === "quote" ? "Cotización" : "Servicio"} #${folio}`
          : `Nuevo Servicio`}
      </span>
      {isEditMode && isSuperAdmin && !isReadOnly && (
        <div className="ml-4">
          <ConfirmDialog
            triggerButton={
              <Button
                variant="outline"
                size="sm"
                type="button"
                className="text-destructive border-destructive/20 hover:bg-destructive/10"
              >
                <Trash2 className="mr-2 h-3.5 w-3.5" />
                {formMode === "quote" ? "Eliminar" : "Eliminar Servicio"}
              </Button>
            }
            title={formMode === "quote" ? "¿Eliminar Cotización permanentemente?" : "¿Eliminar Servicio permanentemente?"}
            description={
              formMode === "quote"
                ? "Esta acción borrará la cotización de forma permanente y no se podrá recuperar."
                : "Se borrará permanentemente este servicio del sistema, liberando su folio."
            }
            onConfirm={handleConfirmDelete}
            confirmText="Eliminar permanentemente"
          >
            <div className="space-y-4 mt-2">
              <div className="rounded-md bg-destructive/10 p-3 flex items-start gap-3 text-sm text-destructive">
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  {formMode === "quote" 
                    ? "Al eliminar esta cotización, perderás todo el historial de trabajos y precios registrados."
                    : "Esta es una acción destructiva irreversible. Se recomienda 'Cancelar' el servicio si deseas mantener el historial para auditoría."}
                </p>
              </div>

              {formMode !== "quote" && (
                <div className="space-y-2 mt-4">
                  <label className="text-sm font-semibold text-foreground">
                    Motivo de eliminación (Obligatorio)
                  </label>
                  <Textarea
                    placeholder="Escribe el motivo por el cual estás eliminando este registro..."
                    value={cancellationReason}
                    onChange={(e) => setCancellationReason(e.target.value)}
                    className="resize-none"
                    rows={3}
                  />
                  <p className="text-xs text-muted-foreground">
                    Este motivo quedará registrado en la bitácora de auditoría.
                  </p>
                </div>
              )}
            </div>
          </ConfirmDialog>
        </div>
      )}
    </div>
  );

  // ── Render ──
  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="text-center py-10">
        <h1 className="text-xl font-bold mb-4">Servicio no encontrado</h1>
        <Button onClick={() => router.push("/servicios")}>← Volver a Servicios</Button>
      </div>
    );
  }

  return (
    <FormProvider {...methods}>
      <PageHeader title={pageTitle} />

      <ServiceEditor
        initialData={initialData}
        vehicles={vehicles}
        users={users}
        inventoryItems={inventoryItems}
        serviceTypes={serviceTypes}
        categories={categories}
        suppliers={suppliers}
        serviceHistory={serviceHistory}
        onSave={handleSaveService}
        onValidationErrors={onValidationErrors}
        onComplete={handleDeliverAndCharge}
        onCancel={handleConfirmDelete}
        onNewInventoryItemCreated={handleNewInventoryItem}
        onOpenNewVehicleDialog={handleOpenNewVehicleDialog}
        isReadOnly={isReadOnly}
        currentUser={currentUser}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isChecklistWizardOpen={isChecklistWizardOpen}
        setIsChecklistWizardOpen={setIsChecklistWizardOpen}
        autosaveStatus={autosave.status}
        lastSavedAt={autosave.lastSavedAt}
        hasUnsavedChanges={autosave.hasUnsavedChanges}
        isSaving={savesInFlight > 0}
      />

      {/* Modals */}
      <TicketPreviewModal
        open={isShareDialogOpen}
        onOpenChange={handleShareDialogClose}
        service={recordForPreview}
        vehicle={vehicles.find((v) => v.id === recordForPreview?.vehicleId)}
      />

      <PhotoReportModal open={isPhotoModalOpen} onOpenChange={setIsPhotoModalOpen} />

      <VehicleDialog
        open={isVehicleFormDialogOpen}
        onOpenChange={setIsVehicleFormDialogOpen}
        vehicle={editingVehicle}
        onSave={handleSaveVehicle}
      />

      {serviceToComplete && (
        <PaymentDetailsDialog
          open={isPaymentDialogOpen}
          onOpenChange={setIsPaymentDialogOpen}
          record={serviceToComplete}
          onConfirm={(_id, details) => handleConfirmCompletion(serviceToComplete, details)}
          recordType="service"
          isCompletionFlow={true}
        />
      )}

      {/* Cerrar sin elegir deja los campos pendientes: el siguiente «Guardar» vuelve a preguntar. */}
      <AlertDialog open={!!conflict} onOpenChange={(open) => { if (!open) setConflict(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Otra persona cambió esta orden</AlertDialogTitle>
            <AlertDialogDescription>
              Mientras editabas, alguien más cambió{" "}
              {conflict?.result.plan.conflicts.map((field) => FIELD_LABELS[field]).join(", ")}. Lo demás ya se guardó.
              ¿Qué versión se queda en esos campos?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => void resolveConflict("server")}>Usar la versión guardada</AlertDialogCancel>
            <AlertDialogAction onClick={() => void resolveConflict("mine")}>Conservar mis cambios</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FormProvider>
  );
}
