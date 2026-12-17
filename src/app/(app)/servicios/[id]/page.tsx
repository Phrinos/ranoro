// src/app/(app)/servicios/[id]/page.tsx
"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useRouter, useParams, useSearchParams, notFound } from "next/navigation";
import Link from "next/link";
import { serviceService, inventoryService, agendaService, ServiceOrderError } from "@/lib/services";
import { Loader2, ArrowLeft, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ServiceEditor } from "../components/editor/service-editor";
import { CancelServiceDialog, depositCancellationResult } from "../components/dialogs/cancel-service-dialog";
import { PreIntakeCard } from "../components/cards/pre-intake-card";
import type { DepositRequest } from "../components/dialogs/deposit-dialog";
import { useServicesData } from "../components/hooks/use-services-data";
import { requestServiceFolio, saveServiceAsTechnician } from "../lib/order-actions";
import type { ServiceRecord, Vehicle, InventoryItem, InventoryCategory, Supplier } from "@/types";
import { VehicleDialog } from "@/app/(app)/vehiculos/components/vehicle-dialog";
import type { VehicleFormValues } from "@/schemas/vehicle-form-schema";
import { BODYWORK_TREATMENT_REQUIRED, serviceAutosaveSchema, serviceFormSchema, type ServiceFormValues } from "@/schemas/service-form";
import type { PaymentDetailsFormValues } from "@/schemas/payment-details-form-schema";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { FormProvider, useForm, useWatch, type FieldErrors, type SubmitErrorHandler, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { doc, collection } from "firebase/firestore";
import { db } from "@/lib/firebaseClient";
import { TicketPreviewModal } from "@/app/(app)/ticket/components";
import { PaymentDetailsDialog } from "@/components/shared/PaymentDetailsDialog";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { usePermissions } from "@/hooks/usePermissions";
import { serviceAbilities, isSuperAdminRole, TECHNICIAN_FIELDS } from "@/lib/service-permissions";
import { displayServiceFolio } from "@/lib/service-folio";
import { withSuspense } from "@/lib/withSuspense";
import { formatCurrency } from "@/lib/utils";
import { useAutosave } from "@/hooks/useAutosave";
import { nanoid } from "nanoid";
import {
  FIELD_LABELS,
  editorMoneyGuard,
  hydrateServiceRecord,
  isFinalStatus,
  recordToPayload,
  shouldAuditServiceSave,
  toServicePayload,
  type PlannedField,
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
import type { PaintSupplyChange, SaveServiceInput, SaveServiceResult } from "@/lib/services/service.service";
import { depositCancellation } from "@/lib/bodywork-flow";
import type { ItemFormValues as InventoryItemFormValues } from "@/app/(app)/punto-de-venta/components/dialogs/item-dialog";
import { createInventoryItemFromForm } from "../components/new-inventory-item";
import { adminService } from "@/lib/services";
import { loadWorkshopConfig } from "@/lib/workshop/client";
import { pickBodyworkMeta, type BodyworkOrderMeta } from "../components/cards/bodywork-summary";
import { newBodyworkItem } from "../lib/bodywork-items";
import { saveVehicleFromOrder } from "../lib/order-vehicle";

type LooseSetValue = (name: string, value: unknown, options?: { shouldDirty?: boolean }) => void;

/** Lo que el anticipo, la propuesta de ingreso y su retiro mueven en la orden y el formulario muestra. */
const FLOW_FIELDS = ["status", "appointmentDateTime"] as const;
/** Lo que «Entregar y cobrar» mueve en la orden y debe reflejarse de inmediato en el editor (C19-ETAPA-TRAS-COBRO). */
const COMPLETION_FIELDS: readonly PlannedField[] = ["status", "bodyworkStage", "nextServiceInfo"];

const ITEM_ERROR_FIELDS = ["name", "itemName", "sellingPrice"] as const;
// En carrocería el tipo (`name`) es el tratamiento: su error es el de elegir tratamiento.
const BODYWORK_ITEM_ERROR_FIELDS = ["panel", "treatment", "name", "itemName", "promoApplied", "sellingPrice", "listPrice"] as const;

/** Errores de zod → un mensaje por línea, con el número de trabajo (o de pieza) cuando el error es de una partida. */
function collectErrorMessages(errors: FieldErrors<ServiceFormValues>, bodywork = false): string[] {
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
          for (const field of bodywork ? BODYWORK_ITEM_ERROR_FIELDS : ITEM_ERROR_FIELDS) {
            const raw = itemError[field]?.message;
            const message = bodywork && field === "name" && raw ? BODYWORK_TREATMENT_REQUIRED : raw;
            if (message) messages.push(`${bodywork ? "Pieza" : "Trabajo"} #${index + 1}: ${message}`);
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

const TAB_FOR_STATUS: Record<string, string> = {
  Cotizacion: "cotizaciones",
  Agendado: "activos",
  Autorizado: "activos",
  "En Taller": "activos",
};

const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** El próximo servicio que se captura al cobrar; si no se llenó ahí, el del editor. */
function pickNextServiceInfo(fromDialog: PaymentDetailsFormValues["nextServiceInfo"], fromForm: unknown): unknown {
  const filled = fromDialog && (fromDialog.date || (fromDialog.mileage !== null && fromDialog.mileage !== undefined));
  return filled ? fromDialog : fromForm;
}

// ──────────────────────────────────────────────────────────────────────────────

/**
 * /servicios/[id] y /servicios/nuevo (re-exporta esta página; ahí useParams no trae id). Crear pide services:create;
 * abrir una orden, services:view (sin services:edit queda de solo lectura).
 */
function ServicioEditorRoute() {
  const params = useParams();
  const raw = params?.id;
  const serviceId = typeof raw === "string" && raw !== "nuevo" ? raw : null;
  return (
    <RequirePermission permission={serviceId ? "services:view" : "services:create"}>
      <ServicioEditorPage key={serviceId ?? "nuevo"} serviceId={serviceId} />
    </RequirePermission>
  );
}

export default withSuspense(ServicioEditorRoute, null);

function ServicioEditorPage({ serviceId }: { serviceId: string | null }) {
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isEditMode = serviceId !== null;
  const { currentUser } = useAuthContext();
  const permissions = usePermissions();
  const abilities = serviceAbilities(permissions, currentUser?.role);
  const { vehicles, personnel: users, serviceTypes } = useServicesData();

  // Cita de la Agenda («Iniciar», AUTH-05): el vehículo se precarga y la cita queda ligada a la orden al crearla.
  const presetVehicleId = !isEditMode ? searchParams.get("vehicleId") ?? undefined : undefined;
  const rawAppointmentId = !isEditMode ? searchParams.get("appointmentId") : null;
  const appointmentId = rawAppointmentId && SAFE_ID.test(rawAppointmentId) ? rawAppointmentId : null;

  // ── State ──
  const [initialData, setInitialData] = useState<ServiceRecord | null>(null);
  const [isMissing, setIsMissing] = useState(false);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [categories, setCategories] = useState<InventoryCategory[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [recordForPreview, setRecordForPreview] = useState<ServiceRecord | null>(null);
  const [activeTab, setActiveTab] = useState("jobs");
  const [isChecklistWizardOpen, setIsChecklistWizardOpen] = useState(false);
  const [isVehicleFormDialogOpen, setIsVehicleFormDialogOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Partial<Vehicle> | null>(null);
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false);
  const [serviceToComplete, setServiceToComplete] = useState<ServiceRecord | null>(null);
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  // Estado y folio de lo último guardado (initialData es solo lo que se cargó).
  const [savedStatus, setSavedStatus] = useState<string | undefined>(undefined);
  const [assignedFolio, setAssignedFolio] = useState<string | null>(null);
  // Carrocería: promesa y bitácoras como quedaron en Firestore (las escribe el guardado, no el formulario).
  const [bodyworkMeta, setBodyworkMeta] = useState<BodyworkOrderMeta>({});
  // La orden como está en Firestore (null en un borrador sin guardar): anticipo, pintura, propuesta de ingreso y los
  // estados que ofrece el selector se deciden con ella, nunca con el formulario.
  const [savedRecord, setSavedRecord] = useState<ServiceRecord | null>(null);

  const redirectUrl = useRef<string | null>(null);
  // Campos en conflicto ya avisados: el autoguardado no vuelve a abrir el diálogo cada 30 s por el mismo conflicto.
  const lastConflictRef = useRef<string>("");
  // Sube cada vez que el usuario resuelve un conflicto: un autoguardado que ya estaba en vuelo no vuelve a abrir el aviso.
  const conflictEpochRef = useRef(0);
  const [conflict, setConflict] = useState<{ result: SaveServiceResult; mode: SaveMode } | null>(null);

  const actor = useMemo(
    () => (currentUser ? { id: currentUser.id, name: currentUser.name ?? "" } : null),
    [currentUser],
  );
  const canSave = isEditMode ? abilities.edit : abilities.create;
  const actorRef = useRef(actor);
  useEffect(() => {
    actorRef.current = actor;
  }, [actor]);

  // ── Form ──
  const methods = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceFormSchema) as Resolver<ServiceFormValues>,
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

  // Al crear la orden (autoguardado o «Guardar»): folio RNR del servidor y, si viene de la Agenda, liga la cita.
  const onCreatedRef = useRef<(record: ServiceRecord) => void>(() => {});
  useEffect(() => {
    onCreatedRef.current = (record) => {
      requestServiceFolio(record.id)
        .then((folio) => {
          if (folio) setAssignedFolio(folio);
        })
        .catch(() => toast({ title: "La orden se guardó sin folio", description: "Se asignará al volver a abrirla." }));
      if (appointmentId) {
        agendaService
          .updateAppointment(appointmentId, { relatedServiceId: record.id })
          .catch(() => toast({ title: "No se pudo ligar la cita a la orden", variant: "destructive" }));
      }
    };
  }, [appointmentId, toast]);
  // El Técnico guarda por la Server Action con su lista blanca (SRV-V02); la fila lee la bandera al ejecutar.
  const technicianMode = abilities.technicianSave && !abilities.create;
  const technicianSaveRef = useRef(technicianMode);
  useEffect(() => {
    technicianSaveRef.current = technicianMode;
  }, [technicianMode]);

  // Guardados en fila (autoguardado, «Guardar», cobro, conflicto); cada uno toma la foto y la base al ejecutarse.
  const usersRef = useRef(users);
  useEffect(() => {
    usersRef.current = users;
  }, [users]);
  const [savesInFlight, setSavesInFlight] = useState(0);
  const saveQueueRef = useRef<ReturnType<typeof createServiceSaveQueue> | null>(null);
  const getSaveQueue = useCallback(() => {
    saveQueueRef.current ??= createServiceSaveQueue({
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
      save: async (input: SaveServiceInput) => {
        const result = technicianSaveRef.current
          ? await saveServiceAsTechnician(input)
          : await serviceService.saveService({ ...input, actor: actorRef.current });
        if (typeof result.record.status === "string") setSavedStatus(result.record.status);
        setBodyworkMeta(pickBodyworkMeta(result.record));
        setSavedRecord(result.record);
        if (result.created) onCreatedRef.current(result.record);
        if (result.plan.locked?.length) {
          toast({
            title: "No se guardaron algunos cambios",
            description: `No puedes cambiar ${result.plan.locked.map((f) => FIELD_LABELS[f]).join(", ")} de esta orden: se dejó lo guardado.`,
          });
        }
        return result;
      },
      getUsers: () => usersRef.current,
      onPendingChange: setSavesInFlight,
    });
    return saveQueueRef.current;
  }, [methods, toast]);

  // ── Hydrate form when data arrives (y otra vez cuando llegan los usuarios) ──
  const lastHydrationKey = useRef<string>("");
  useEffect(() => {
    if (!initialData?.id) return;
    const key = `${initialData.id}|u=${users.length}`;
    if (lastHydrationKey.current === key) return;
    methods.reset(hydrateServiceRecord(initialData, users));
    getSaveQueue().load(isEditMode ? { record: initialData, base: recordToPayload(initialData) } : null);
    lastHydrationKey.current = key;
  }, [initialData, users, methods, isEditMode, getSaveQueue]);

  // ── Sync advisor name when id changes ──
  const advisorId = useWatch({ control: methods.control, name: "serviceAdvisorId" });
  useEffect(() => {
    if (!users.length || !advisorId) return;
    const u = users.find((x) => x.id === advisorId);
    if (u) {
      methods.setValue("serviceAdvisorName", u.name ?? "", { shouldDirty: false });
      methods.setValue("serviceAdvisorSignatureDataUrl", u.signatureDataUrl ?? null, { shouldDirty: false });
    }
  }, [advisorId, users, methods]);

  // ── La orden primero (primer pintado y decisión real de 404); vehículos, usuarios y tipos vienen del layout ──
  const currentUserId = currentUser?.id;
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      try {
        if (serviceId) {
          const data = (await serviceService.getDocById("serviceRecords", serviceId)) as ServiceRecord | null;
          if (cancelled) return;
          if (!data) {
            setIsMissing(true);
            return;
          }
          setInitialData(data);
          setSavedRecord(data);
          setBodyworkMeta(pickBodyworkMeta(data));
          setSavedStatus(typeof data.status === "string" ? data.status : undefined);
          // Folio pendiente (falló la llamada al crear) o una orden abierta de antes del consecutivo: se numera al abrirla.
          if (!data.folio && (data.folioPending === true || !isFinalStatus(data.status)) && abilities.create) {
            requestServiceFolio(data.id)
              .then((folio) => {
                if (!cancelled && folio) setAssignedFolio(folio);
              })
              .catch(() => undefined);
          }
        } else if (currentUser) {
          // Línea de la orden nueva: la del taller; sin la mecánica encendida, siempre carrocería (D13).
          const config = await loadWorkshopConfig();
          if (cancelled) return;
          const serviceLine = config.features.mecanica ? config.serviceLine : "bodywork";
          // El publicId nace con el borrador: cada guardado reusa el mismo y no deja copias públicas huérfanas (SRV-V01).
          const draft = {
            id: doc(collection(db, "serviceRecords")).id,
            publicId: nanoid(10),
            status: "Cotizacion",
            serviceDate: new Date(),
            vehicleId: "",
            serviceLine,
            serviceItems: [
              serviceLine === "bodywork"
                ? newBodyworkItem("item_1")
                : { id: "item_1", name: "", itemName: "", sellingPrice: undefined, suppliesUsed: [] },
            ],
            serviceAdvisorId: currentUser.id,
            serviceAdvisorName: currentUser.name,
            serviceAdvisorSignatureDataUrl: currentUser.signatureDataUrl ?? null,
            photoReports: [],
          };
          setInitialData(draft as unknown as ServiceRecord);
          setSavedRecord(null);
          setBodyworkMeta({});
          setSavedStatus(undefined);
        }
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error : new Error("No se pudo cargar la orden."));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
    // currentUser solo hace falta para el borrador; su identidad cambia con cada snapshot del usuario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId, currentUserId]);

  // En vivo, después del getDoc (QA H-4 del Corte 21 + H23): la tarjeta «Antes del ingreso», los estados que ofrece el
  // selector, la promesa y los campos que guarda el Técnico (etapa, fotos, subestado, notas técnicas) siguen en vivo a
  // Firestore. `syncRemote` corre en la fila de guardados y solo aplica campos que el usuario local NO ha tocado, para
  // no pisar cambios sin guardar ni entrar en carreras con guardados en vuelo. `savedStatus` no se toca aquí: de él salen
  // la solo lectura y el autoguardado, y una entrega o cancelación ajena no debe apagarlos con cambios sin guardar en
  // pantalla. Un error o un documento borrado no cambian lo que ya se ve.
  const loadedOrderId = initialData?.id ?? null;
  useEffect(() => {
    if (!serviceId || loadedOrderId !== serviceId) return;
    return serviceService.onServiceRecordUpdate(serviceId, (fresh) => {
      setSavedRecord(fresh);
      setBodyworkMeta(pickBodyworkMeta(fresh));
      void getSaveQueue().syncRemote(fresh, TECHNICIAN_FIELDS, (_applied, defaults) => {
        methods.reset(defaults as ServiceFormValues, { keepValues: true, keepErrors: true });
      });
    });
  }, [serviceId, loadedOrderId, getSaveQueue, methods]);

  // Catálogos para las partidas: no bloquean el primer pintado.
  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      inventoryService.onItemsUpdatePromise(),
      inventoryService.onCategoriesUpdatePromise(),
      inventoryService.onSuppliersUpdatePromise(),
    ]).then(([items, cats, sups]) => {
      if (cancelled) return;
      if (items.status === "fulfilled") setInventoryItems(items.value);
      if (cats.status === "fulfilled") setCategories(cats.value);
      if (sups.status === "fulfilled") setSuppliers(sups.value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Share dialog ──
  const handleShowShareDialog = useCallback(
    async (service: ServiceRecord, redirect?: string) => {
      setRecordForPreview(service);
      setIsShareDialogOpen(true);
      if (redirect) redirectUrl.current = redirect;

      if (!service.publicId) {
        try {
          // El enlace es la credencial del portal y de /facturar (D35): aleatorio criptográfico, como al crear.
          const newPublicId = nanoid(10);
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
    const messages = collectErrorMessages(errors, methods.getValues("serviceLine") === "bodywork");
    toast({
      title: "Formulario Incompleto",
      description: messages.join("\n") || "Por favor, revise todos los campos marcados.",
      variant: "destructive",
    });
  };

  /** Guardado explícito (estado y cita incluidos), en la fila. Deja como defaults lo que quedó guardado. */
  const saveExplicit = useCallback(async (): Promise<SaveServiceResult> => {
    const { result, defaults } = await getSaveQueue().run("explicit");
    methods.reset(defaults as ServiceFormValues, { keepValues: true, keepErrors: true });
    if (!result) throw new Error("No se pudo guardar la orden.");
    return result;
  }, [getSaveQueue, methods]);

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
      const offline =
        (typeof navigator !== "undefined" && navigator.onLine === false) ||
        (error instanceof TypeError && /fetch|network/i.test(error.message));
      if (offline) {
        toast({
          title: "Sin conexión",
          description: "Tus cambios siguen aquí; se guardarán al volver la red o toca Guardar de nuevo.",
          variant: "destructive",
        });
        return;
      }
      const description = error instanceof Error ? error.message : "No se pudo guardar la orden.";
      toast({ title, description, variant: "destructive" });
    },
    [toast, methods]
  );

  /** El folio RNR para el ticket recién creado: espera la asignación (una sola llamada por orden). */
  const withFolio = useCallback(async (record: ServiceRecord): Promise<ServiceRecord> => {
    if (record.folio) return record;
    try {
      const folio = await requestServiceFolio(record.id);
      return folio ? { ...record, folio } : record;
    } catch {
      return record;
    }
  }, []);

  const handleSaveService = async () => {
    if (isSubmitting) return;
    if (!canSave || !actor) {
      toast({ title: "Sin permiso", description: "Tu rol no puede guardar esta orden.", variant: "destructive" });
      return;
    }
    setIsSubmitting(true);
    const progress = toast({ title: isEditMode ? "Guardando cambios…" : "Creando cotización…" });
    try {
      const result = await saveExplicit();
      progress.dismiss();
      if (result.plan.conflicts.length) {
        showConflict(result, "explicit");
        return;
      }
      lastConflictRef.current = "";
      const saved = await withFolio(result.record);

      if (shouldAuditServiceSave(result)) {
        adminService.logAudit(
          isEditMode ? "Editar" : "Crear",
          `${isEditMode ? "Actualizó" : "Creó"} el servicio #${displayServiceFolio(saved)} para ${saved.vehicleIdentifier} con un total de ${formatCurrency(saved.totalCost || 0)}.`,
          { entityType: "Servicio", entityId: saved.id, userId: actor.id, userName: actor.name }
        );
      }

      if (isEditMode) {
        // Con campos bloqueados ya salió «No se guardaron algunos cambios»: sin aviso de éxito contradictorio.
        if (result.plan.locked?.length) return;
        toast({ title: "Cambios guardados" });
        router.push(`/servicios?tab=${TAB_FOR_STATUS[String(saved.status)] ?? "historial"}`);
      } else {
        toast({ title: "Cotización Creada Exitosamente" });
        handleShowShareDialog(saved, `/servicios?tab=cotizaciones`);
      }
    } catch (e) {
      progress.dismiss();
      notifySaveError(e, "Error al guardar");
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
    const { result, defaults, skipped } = await getSaveQueue().run("autosave");
    if (skipped === "blocked") return null;
    if (result?.plan.conflicts.length) {
      if (epoch === conflictEpochRef.current) showConflict(result, "autosave");
    } else if (result) {
      lastConflictRef.current = "";
    }
    return defaults as ServiceFormValues;
  }, [getSaveQueue, showConflict]);

  // ── Autosave ──
  const currentStatus = savedStatus ?? initialData?.status;
  const isClosed = isFinalStatus(currentStatus);
  // H04: en `/servicios/nuevo`, antes del primer «Guardar», no se crea la cotización en silencio ni se consume folio;
  // el aviso de cambios sin guardar al salir sí queda activo.
  const hasPersistedOrder = isEditMode || savedRecord !== null;

  const autosave = useAutosave({
    form: methods,
    onSave: handleQuietSave,
    interval: 30_000,
    enabled: canSave && !isClosed && !isLoading && !!initialData?.id,
    autoSave: hasPersistedOrder,
    canSave: (values) => serviceAutosaveSchema.safeParse(values).success,
  });

  const formMode: "quote" | "service" = isEditMode && currentStatus !== "Cotizacion" ? "service" : "quote";

  const handleOpenNewVehicleDialog = (vehicle?: Partial<Vehicle> | null) => {
    setEditingVehicle(vehicle ?? null);
    setIsVehicleFormDialogOpen(true);
  };

  const handleSaveVehicle = async (data: VehicleFormValues) => {
    const { vehicle: v, created } = await saveVehicleFromOrder(data, editingVehicle?.id);
    if (created) {
      toast({ title: "Vehículo Creado", description: `${v.make} ${v.model} ha sido agregado.` });
      methods.setValue("vehicleId", v.id, { shouldValidate: true, shouldDirty: true });
      methods.setValue("customerName", v.ownerName ?? "", { shouldValidate: true, shouldDirty: true });
    } else {
      toast({ title: "Vehículo actualizado", description: `${v.make} ${v.model}` });
    }
    setIsVehicleFormDialogOpen(false);
  };

  const handleNewInventoryItem = useCallback(async (values: InventoryItemFormValues): Promise<InventoryItem> => {
    const created = await createInventoryItemFromForm(values, actorRef.current, { suppliers });
    setInventoryItems((prev) => [...prev, created]);
    return created;
  }, [suppliers]);

  // Guarda de forma explícita (estado y firmas incluidos) y cobra sobre lo que quedó en Firestore.
  const handleDeliverAndCharge = () => {
    if (!abilities.charge) {
      toast({ title: "Sin permiso", description: "Tu rol no puede entregar ni cobrar órdenes.", variant: "destructive" });
      return;
    }
    return methods.handleSubmit(async () => {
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
        setServiceToComplete(result.record);
        setIsPaymentDialogOpen(true);
      } catch (e) {
        notifySaveError(e, "Error al Guardar");
      }
    }, onValidationErrors)();
  };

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
      await getSaveQueue().acceptRemote(fields, result.synced, () => {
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

    void getSaveQueue().acceptRemote(fields, result.synced);
    const schema = mode === "explicit" ? serviceFormSchema : serviceAutosaveSchema;
    if (!schema.safeParse(methods.getValues()).success) {
      toast({ title: "Revisa el formulario", description: "Corrige lo marcado y vuelve a guardar para conservar tus cambios." });
      return;
    }
    try {
      const { result: again, defaults, skipped } = await getSaveQueue().run(mode);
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

  /** Cobro transaccional (SRV-04): el diálogo espera aquí; si falla queda abierto con el aviso. */
  const handleConfirmCompletion = async (service: ServiceRecord, details: PaymentDetailsFormValues) => {
    if (!abilities.charge || !actor) {
      toast({ title: "Sin permiso", description: "Tu rol no puede entregar ni cobrar órdenes.", variant: "destructive" });
      return;
    }
    try {
      const { record: delivered, excessRefunded } = await serviceService.completeService({
        serviceId: service.id,
        payments: details.payments ?? [],
        refundMethod: details.refundMethod,
        refundFolio: details.refundFolio,
        nextServiceInfo: pickNextServiceInfo(details.nextServiceInfo, methods.getValues("nextServiceInfo" as never)),
        actor,
      });
      const record = await withFolio(delivered);
      setSavedStatus("Entregado");
      setSavedRecord(record);
      setBodyworkMeta(pickBodyworkMeta(record));
      await getSaveQueue().acceptRemote([...COMPLETION_FIELDS], record, () => {
        const serverForm: Record<string, unknown> = { ...hydrateServiceRecord(record, usersRef.current) };
        const defaults: Record<string, unknown> = { ...(methods.formState.defaultValues ?? {}) };
        const setFormField = methods.setValue as unknown as LooseSetValue;
        for (const field of [...COMPLETION_FIELDS, "deliveryDateTime"] as const) {
          if (serverForm[field] !== undefined) {
            setFormField(field, serverForm[field], { shouldDirty: false });
            defaults[field] = serverForm[field];
          }
        }
        methods.reset(defaults as ServiceFormValues, { keepValues: true, keepErrors: true });
      });
      setIsPaymentDialogOpen(false);
      toast({
        title: "Servicio Completado",
        description:
          excessRefunded > 0
            ? `Se registró en caja la devolución de ${formatCurrency(excessRefunded)} por excedente de anticipo.`
            : undefined,
      });
      handleShowShareDialog(record, "/servicios?tab=activos");
    } catch (e) {
      if (e instanceof ServiceOrderError && e.code === "ALREADY_DELIVERED") {
        setIsPaymentDialogOpen(false);
        toast({ title: "La orden ya estaba entregada", description: "No se volvió a cobrar." });
        router.push("/servicios?tab=activos");
        return;
      }
      toast({
        title: "No se pudo completar el servicio",
        description: e instanceof Error ? e.message : undefined,
        variant: "destructive",
      });
    }
  };

  const isDelivered = currentStatus === "Entregado";
  const canCancelThis = currentStatus !== "Cancelado" && (isDelivered ? abilities.cancelDelivered : abilities.cancel);

  const handleCancelOrder = async (reason: string) => {
    if (!initialData?.id || !actor || !canCancelThis) {
      toast({ title: "Sin permiso", description: "Tu rol no puede cancelar esta orden.", variant: "destructive" });
      throw new Error("forbidden");
    }
    try {
      const outcome = await serviceService.cancelService(initialData.id, {
        reason,
        actor,
        allowDelivered: abilities.cancelDelivered,
      });
      setSavedStatus("Cancelado");
      setIsCancelOpen(false);
      const delivered = outcome.wasDelivered
        ? `${outcome.reversals === 1 ? "Se registró 1 contra-asiento" : `Se registraron ${outcome.reversals} contra-asientos`} de caja y los insumos regresaron al inventario.`
        : null;
      const deposit = outcome.alreadyCancelled ? null : depositCancellationResult(outcome.deposit);
      toast({
        title: formMode === "quote" ? "Cotización cancelada" : "Orden cancelada",
        description: [delivered, deposit].filter(Boolean).join(" ") || undefined,
      });
      router.push("/servicios?tab=historial");
    } catch (e) {
      toast({
        title: "No se pudo cancelar",
        description: e instanceof Error ? e.message : undefined,
        variant: "destructive",
      });
      throw e;
    }
  };

  const handleDeleteQuote = async () => {
    if (!initialData?.id || !actor || !abilities.deleteQuote) return;
    try {
      await serviceService.deleteQuote(initialData.id, actor);
      toast({ title: "Cotización borrada" });
      router.push("/servicios?tab=cotizaciones");
    } catch (e) {
      toast({ title: "No se pudo borrar", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    }
  };

  // Fecha compromiso (D8): registrar el ingreso de una orden En Taller que no la tiene y moverla con motivo.
  const canManagePromise = abilities.edit && !technicianMode;

  const handleFixPromise = async () => {
    if (!initialData?.id || !actor || !canManagePromise) {
      toast({ title: "Sin permiso", description: "Tu rol no puede registrar el ingreso.", variant: "destructive" });
      return;
    }
    try {
      const result = await serviceService.fixServicePromise(initialData.id, actor);
      setBodyworkMeta((prev) => ({ ...prev, ...result }));
      toast({ title: result.changed ? "Ingreso registrado" : "La orden ya tenía fecha compromiso" });
    } catch (e) {
      toast({ title: "No se registró el ingreso", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    }
  };

  // ── Antes del ingreso (D30–D32): anticipo, pintura y propuesta de ingreso, sobre la orden guardada ──
  const canManageIntake = abilities.edit && !technicianMode;
  const hasPendingChanges = autosave.hasUnsavedChanges || savesInFlight > 0;

  /**
   * Trae al formulario el estado y la cita que movió una acción del servidor (anticipo, propuesta, retiro) y los toma
   * como base, dentro de la fila: el siguiente guardado no los ve como cambio del usuario ni los regresa. Lo que el
   * usuario ya cambió y no ha guardado no se toca: el siguiente «Guardar» lo marca como conflicto y él elige.
   */
  const syncFlowFields = useCallback(
    (fresh: ServiceRecord): Promise<void> => {
      const dirty = methods.formState.dirtyFields as Record<string, unknown>;
      const fields = FLOW_FIELDS.filter((field) => !dirty[field]);
      if (fields.length === 0) return Promise.resolve();
      return getSaveQueue().acceptRemote(fields, fresh, () => {
        const serverForm: Record<string, unknown> = { ...hydrateServiceRecord(fresh, usersRef.current) };
        const defaults: Record<string, unknown> = { ...(methods.formState.defaultValues ?? {}) };
        const setFormField = methods.setValue as unknown as LooseSetValue;
        for (const field of fields) {
          setFormField(field, serverForm[field], { shouldDirty: false });
          defaults[field] = serverForm[field];
        }
        methods.reset(defaults as ServiceFormValues, { keepValues: true, keepErrors: true });
      });
    },
    [getSaveQueue, methods]
  );

  /** Relee la orden después de una acción del servidor; null si no se pudo (el aviso lo da quien llama). */
  const refreshSavedOrder = useCallback(async (orderId: string): Promise<ServiceRecord | null> => {
    try {
      const fresh = (await serviceService.getDocById("serviceRecords", orderId)) as ServiceRecord | null;
      if (!fresh) return null;
      setSavedRecord(fresh);
      setBodyworkMeta(pickBodyworkMeta(fresh));
      if (typeof fresh.status === "string") setSavedStatus(fresh.status);
      await syncFlowFields(fresh);
      return fresh;
    } catch (e) {
      console.error("No se pudo releer la orden:", e);
      return null;
    }
  }, [syncFlowFields]);

  const notifyStaleOrder = () =>
    toast({ title: "No se pudo actualizar la orden en pantalla", description: "Recarga la página para ver los cambios." });

  /** «Guardar cambios» desde la tarjeta: el mismo guardado explícito de «Guardar», sin salir de la orden. */
  const handleSaveInPlace = () => {
    if (!canSave || !actor) {
      toast({ title: "Sin permiso", description: "Tu rol no puede guardar esta orden.", variant: "destructive" });
      return Promise.resolve();
    }
    return methods.handleSubmit(async () => {
      try {
        const result = await saveExplicit();
        if (result.plan.conflicts.length) {
          showConflict(result, "explicit");
          return;
        }
        lastConflictRef.current = "";
        autosave.markSaved();
        toast({ title: "Cambios guardados" });
      } catch (e) {
        notifySaveError(e, "Error al Guardar");
      }
    }, onValidationErrors)();
  };

  const handleShowReceipt = () => {
    if (savedRecord) void handleShowShareDialog(savedRecord);
  };

  // Una orden nueva ya tiene id desde su primer guardado (en /servicios/nuevo no hay serviceId en la ruta).
  const orderId = savedRecord?.id ?? null;

  const handleRegisterDeposit = async (request: DepositRequest): Promise<boolean> => {
    if (!orderId || !actor || !abilities.charge) {
      toast({ title: "Sin permiso", description: "Tu rol no puede cobrar anticipos.", variant: "destructive" });
      return false;
    }
    if (hasPendingChanges) {
      toast({ title: "Guarda la orden primero", description: "El anticipo se calcula con el total guardado.", variant: "destructive" });
      return false;
    }
    try {
      const result = await serviceService.registerServiceDeposit(orderId, { ...request, actor });
      const fresh = await refreshSavedOrder(orderId);
      toast({
        title: result.alreadyRegistered ? "El anticipo ya estaba registrado" : "Anticipo registrado",
        description: result.alreadyRegistered
          ? `Se había guardado por ${formatCurrency(result.amount)} (${result.method}); no se cobró otra vez.`
          : `${formatCurrency(result.amount)} (${result.method}). La orden pasa a Autorizado.`,
        action: fresh ? (
          <ToastAction altText="Ver el recibo del anticipo" onClick={() => void handleShowShareDialog(fresh)}>
            Ver recibo
          </ToastAction>
        ) : undefined,
      });
      if (!fresh) notifyStaleOrder();
      return true;
    } catch (e) {
      if (e instanceof ServiceOrderError && e.code === "ALREADY_DEPOSITED") {
        await refreshSavedOrder(orderId);
        toast({ title: "La orden ya tiene anticipo", description: e.message });
        return true;
      }
      if (e instanceof ServiceOrderError) void refreshSavedOrder(orderId);
      toast({ title: "No se registró el anticipo", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
      return false;
    }
  };

  const handlePaintChange = async (change: PaintSupplyChange): Promise<boolean> => {
    if (!orderId || !actor || !canManageIntake) {
      toast({ title: "Sin permiso", description: "Tu rol no puede cambiar la pintura de la orden.", variant: "destructive" });
      return false;
    }
    try {
      const paint = await serviceService.updatePaintSupply(orderId, change, actor);
      setSavedRecord((prev) => (prev ? { ...prev, paint } : prev));
      const title =
        change.colorCode !== undefined
          ? "Color guardado"
          : change.ordered === true
            ? "Pintura pedida"
            : change.received === true
              ? "Pintura recibida"
              : change.received === false
                ? "Se desmarcó la pintura recibida"
                : "Se desmarcó la pintura pedida";
      toast({ title });
      return true;
    } catch (e) {
      if (e instanceof ServiceOrderError) void refreshSavedOrder(orderId);
      toast({ title: "No se guardó la pintura", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
      return false;
    }
  };

  const handleProposeIntake = async (scheduledAt: Date): Promise<boolean> => {
    if (!orderId || !actor || !canManageIntake) {
      toast({ title: "Sin permiso", description: "Tu rol no puede proponer el ingreso.", variant: "destructive" });
      return false;
    }
    if (hasPendingChanges) {
      toast({ title: "Guarda la orden primero", description: "La propuesta se revisa con la orden guardada.", variant: "destructive" });
      return false;
    }
    try {
      await serviceService.proposeIntake(orderId, { appointmentDateTime: scheduledAt.toISOString() }, actor);
      const fresh = await refreshSavedOrder(orderId);
      toast({ title: "Ingreso propuesto", description: "El cliente lo confirma o lo rechaza en su portal." });
      if (!fresh) notifyStaleOrder();
      return true;
    } catch (e) {
      if (e instanceof ServiceOrderError) void refreshSavedOrder(orderId);
      toast({ title: "No se propuso el ingreso", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
      return false;
    }
  };

  const handleWithdrawIntake = async (shown: ServiceRecord): Promise<void> => {
    if (!orderId || !actor || !canManageIntake) {
      toast({ title: "Sin permiso", description: "Tu rol no puede retirar la propuesta de ingreso.", variant: "destructive" });
      return;
    }
    // `shown` es la orden al abrir la confirmación, no `savedRecord`: este ya sigue a Firestore en vivo y la comparación
    // dejaría de ver que el cliente confirmó o rechazó en su portal con el diálogo abierto.
    const latest = await refreshSavedOrder(orderId);
    if (
      latest &&
      (latest.status !== shown?.status ||
        latest.appointmentStatus !== shown?.appointmentStatus ||
        latest.appointmentDateTime !== shown?.appointmentDateTime)
    ) {
      toast({ title: "La orden cambió", description: "El cliente respondió en su portal. Revisa la propuesta antes de retirarla." });
      return;
    }
    try {
      await serviceService.withdrawIntakeProposal(orderId, actor);
      const fresh = await refreshSavedOrder(orderId);
      toast({ title: "Propuesta de ingreso retirada", description: "La orden vuelve a Autorizado." });
      if (!fresh) notifyStaleOrder();
    } catch (e) {
      if (e instanceof ServiceOrderError) void refreshSavedOrder(orderId);
      toast({ title: "No se retiró la propuesta", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    }
  };

  const handleForceIntake = async (reason: string): Promise<boolean> => {
    if (!orderId || !actor || !canManageIntake) {
      toast({ title: "Sin permiso", description: "Tu rol no puede registrar el ingreso.", variant: "destructive" });
      return false;
    }
    if (hasPendingChanges) {
      toast({ title: "Guarda la orden primero", description: "Guarda los cambios antes de registrar el ingreso.", variant: "destructive" });
      return false;
    }
    try {
      await serviceService.forceBodyworkIntake(orderId, { reason }, actor);
      const fresh = await refreshSavedOrder(orderId);
      if (fresh) {
        await getSaveQueue().acceptRemote(["status", "bodyworkStage", "receptionDateTime", "appointmentDateTime"], fresh, () => {
          const serverForm: Record<string, unknown> = { ...hydrateServiceRecord(fresh, usersRef.current) };
          const defaults: Record<string, unknown> = { ...(methods.formState.defaultValues ?? {}) };
          const setFormField = methods.setValue as unknown as LooseSetValue;
          for (const field of ["status", "bodyworkStage", "receptionDateTime", "appointmentDateTime"] as const) {
            setFormField(field, serverForm[field], { shouldDirty: false });
            defaults[field] = serverForm[field];
          }
          methods.reset(defaults as ServiceFormValues, { keepValues: true, keepErrors: true });
        });
      }
      toast({ title: "Ingreso registrado hoy", description: "La orden pasó a En Taller y arrancaron los 7 días hábiles." });
      if (!fresh) notifyStaleOrder();
      return true;
    } catch (e) {
      if (e instanceof ServiceOrderError) void refreshSavedOrder(orderId);
      toast({ title: "No se registró el ingreso", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
      return false;
    }
  };

  const handleReschedulePromise = async (input: { extraBusinessDays: number; reason: string }) => {
    if (!initialData?.id || !actor || !canManagePromise) {
      toast({ title: "Sin permiso", description: "Tu rol no puede cambiar la fecha compromiso.", variant: "destructive" });
      throw new Error("forbidden");
    }
    try {
      const result = await serviceService.rescheduleServicePromise(initialData.id, input, actor);
      setBodyworkMeta((prev) => ({ ...prev, ...result }));
      toast({ title: "Fecha compromiso actualizada" });
    } catch (e) {
      toast({ title: "No se cambió la fecha", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
      throw e;
    }
  };

  // ── Derived ──
  const isSuperAdmin = isSuperAdminRole(currentUser?.role);
  const isReadOnly = !canSave || (isClosed && !isSuperAdmin);
  const folio = assignedFolio ?? displayServiceFolio(initialData);

  if (loadError) throw loadError;
  if (isMissing) notFound();

  const pageTitle = (
    <div className="flex w-full flex-col gap-2">
      <nav aria-label="Migas de pan" className="text-sm text-subtle-foreground">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link
              href="/servicios"
              onClick={(e) => {
                // Igual que «Regresar»: no salir en silencio si quedan cambios sin guardar.
                if (autosave.hasUnsavedChanges && !window.confirm("Hay cambios sin guardar en esta orden. ¿Salir de todos modos?")) e.preventDefault();
              }}
              className="rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Órdenes
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="tabular-nums">{isEditMode ? `#${folio}` : "Nueva"}</li>
        </ol>
      </nav>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Regresar"
            onClick={() => {
              // Estado, cita y recepción solo se guardan con «Guardar»: no salir en silencio si quedan pendientes.
              if (autosave.hasUnsavedChanges && !window.confirm("Hay cambios sin guardar en esta orden. ¿Salir de todos modos?")) return;
              router.back();
            }}
            className="-ml-2 size-touch shrink-0 text-muted-foreground md:size-control"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </Button>
          <h1 className="type-display min-w-0 text-2xl md:text-3xl">
            {isEditMode ? (
              <>
                {formMode === "quote" ? "Cotización" : "Orden"} <span className="whitespace-nowrap">#{folio}</span>
              </>
            ) : (
              "Nueva orden"
            )}
          </h1>
        </div>
        {isEditMode && abilities.deleteQuote && currentStatus === "Cotizacion" && (
          <div>
            <ConfirmDialog
              triggerButton={
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  className="border-destructive/30 text-destructive hover:bg-destructive-soft hover:text-destructive"
                >
                  <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                  Borrar cotización
                </Button>
              }
              title="¿Borrar la cotización?"
              description="Se borra para siempre, con su enlace público. Solo se puede con cotizaciones sin cobros; una orden se cancela con motivo."
              onConfirm={handleDeleteQuote}
              confirmText="Borrar cotización"
            />
          </div>
        )}
      </div>
    </div>
  );

  // ── Render ──
  if (isLoading) {
    return (
      <div role="status" aria-label="Cargando la orden" className="flex min-h-96 w-full items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-hidden />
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
        onSave={handleSaveService}
        onValidationErrors={onValidationErrors}
        onComplete={abilities.charge ? handleDeliverAndCharge : undefined}
        onCancel={isEditMode && canCancelThis ? () => setIsCancelOpen(true) : undefined}
        onNewInventoryItemCreated={handleNewInventoryItem}
        onOpenNewVehicleDialog={handleOpenNewVehicleDialog}
        presetVehicleId={presetVehicleId}
        canChangeStatus={!technicianMode}
        lockOrderData={technicianMode}
        canDeletePhotos={!technicianMode}
        lockItems={isClosed || technicianMode}
        showProfit={abilities.viewProfits}
        isReadOnly={isReadOnly}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isChecklistWizardOpen={isChecklistWizardOpen}
        setIsChecklistWizardOpen={setIsChecklistWizardOpen}
        autosaveStatus={autosave.status}
        lastSavedAt={autosave.lastSavedAt}
        isSaving={savesInFlight > 0}
        bodyworkMeta={bodyworkMeta}
        canManagePromise={canManagePromise && isEditMode}
        onFixPromise={handleFixPromise}
        onReschedulePromise={handleReschedulePromise}
        canChangeServiceLine={!technicianMode && (currentStatus ?? "Cotizacion") === "Cotizacion"}
        savedRecord={savedRecord}
        preIntake={
          savedRecord ? (
            <PreIntakeCard
              record={savedRecord}
              isReadOnly={isReadOnly}
              canCharge={abilities.charge}
              canManage={canManageIntake}
              hasUnsavedChanges={autosave.hasUnsavedChanges}
              isSaving={savesInFlight > 0}
              onSaveNow={handleSaveInPlace}
              onRegisterDeposit={handleRegisterDeposit}
              onPaintChange={handlePaintChange}
              onProposeIntake={handleProposeIntake}
              onWithdrawIntake={handleWithdrawIntake}
              onForceIntake={handleForceIntake}
              onShowReceipt={handleShowReceipt}
            />
          ) : null
        }
      />

      {/* Modals */}
      <TicketPreviewModal
        open={isShareDialogOpen}
        onOpenChange={handleShareDialogClose}
        service={recordForPreview}
        vehicle={vehicles.find((v) => v.id === recordForPreview?.vehicleId)}
      />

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

      <CancelServiceDialog
        open={isCancelOpen}
        onOpenChange={setIsCancelOpen}
        delivered={isDelivered}
        isQuote={currentStatus === "Cotizacion"}
        deposit={depositCancellation(savedRecord)}
        onConfirm={handleCancelOrder}
      />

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
