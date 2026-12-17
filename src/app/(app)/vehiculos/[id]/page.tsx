// src/app/(app)/vehiculos/[id]/page.tsx
"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { notFound, useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Trash2, Loader2, Edit, ClipboardList, Car, Gauge, Calendar, Phone, ChevronRight, CheckCircle2, X, MessageCircle } from "lucide-react";
import { vehicleService, serviceService } from "@/lib/services";
import type { Vehicle, ServiceRecord, NextServiceInfo } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { VehicleDialog } from "../components/vehicle-dialog";
import type { VehicleFormValues } from "@/schemas/vehicle-form-schema";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { format, isValid } from "date-fns";
import { es } from "date-fns/locale";
import { parseDate } from "@/lib/forms";
import { toWaMe } from "@/lib/constants/business";
import { formatNumber, formatCurrency, getStatusInfo, cn } from "@/lib/utils";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { isSuperAdminRole } from "@/lib/roles";
import { pickLatestDeliveredService, getServiceMileage } from "@/lib/vehicles/serviceRecordHelpers";
import { VehicleRuleError, logVehicleError, vehicleErrorMessage } from "@/lib/vehicles/errors";
import { vehicleColorHex } from "@/lib/vehicles/colors";
import { serviceLineOf } from "@/lib/bodywork";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";

const ITEMS_PER_PAGE = 8;

type LoadState = "loading" | "ready" | "missing" | "error";

const getServiceDescriptionText = (service: ServiceRecord) => {
  if (service.serviceItems && service.serviceItems.length > 0) {
    const isBodywork = serviceLineOf(service) === "bodywork";
    return service.serviceItems.map((item) => (isBodywork ? item.itemName || item.name : item.name)).join(", ");
  }
  return service.description || "Mantenimiento / Servicio General";
};

const formatRelevantDate = (service: ServiceRecord) => {
  const date = parseDate(service.deliveryDateTime || service.receptionDateTime || service.serviceDate);
  return date && isValid(date) ? format(date, "dd MMM yyyy", { locale: es }) : "N/A";
};

const NextServiceDisplay = ({ nextServiceInfo }: { nextServiceInfo?: NextServiceInfo | null }) => {
  if (!nextServiceInfo || (!nextServiceInfo.date && !nextServiceInfo.mileage)) {
    return <span className="font-semibold text-sm">No programado</span>;
  }
  const date = nextServiceInfo.date ? parseDate(nextServiceInfo.date) : null;
  const isOverdue = date && isValid(date) ? new Date() > date : false;

  return (
    <div className={cn("flex flex-wrap items-center gap-2", isOverdue ? "text-destructive font-bold" : "text-warning")}>
      <span className="font-semibold text-sm">
        {date && isValid(date) ? format(date, "dd MMM yyyy", { locale: es }) : ""}
        {(date && nextServiceInfo.mileage) && " o a los "}
        {nextServiceInfo.mileage ? `${formatNumber(nextServiceInfo.mileage)} km` : ""}
      </span>
      {isOverdue && (
        <Badge variant="destructive" className="px-1.5 py-0 text-[10px] uppercase">Vencido</Badge>
      )}
    </div>
  );
};

const ColorDot = ({ color }: { color: string }) => {
  const hex = vehicleColorHex(color);
  return (
    <span
      aria-hidden
      className={cn("w-4 h-4 rounded-full border shadow-inner", hex ? "border-border" : "border-dashed border-border-strong bg-muted")}
      style={hex ? { backgroundColor: hex } : undefined}
    />
  );
};

function VehicleDetail() {
  const params = useParams<{ id: string }>();
  const vehicleId = params?.id ?? "";
  const { toast } = useToast();
  const router = useRouter();
  const permissions = usePermissions();
  const canManage = permissions.has('vehicles:manage');
  const { currentUser } = useAuthContext();
  const canDelete = permissions.has('vehicles:delete') && isSuperAdminRole(currentUser?.role);
  const { config } = useWorkshopConfig();
  const showMechanical = config.features.mecanica;

  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  // getDoc decide si existe (y el 404); el listener solo mantiene el dato vivo. Un error de red o de permisos no
  // es un 404: se ofrece reintentar.
  useEffect(() => {
    if (!vehicleId) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    vehicleService
      .getVehicleById(vehicleId)
      .then((found) => {
        if (cancelled) return;
        if (!found) {
          setLoadState("missing");
          return;
        }
        setVehicle(found);
        setLoadState("ready");
        unsubscribe = vehicleService.onVehicleDocUpdate(vehicleId, (live) => {
          if (!cancelled && live) setVehicle(live);
        });
      })
      .catch((error) => {
        console.error("Error fetching vehicle:", error);
        if (!cancelled) setLoadState("error");
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [vehicleId, reloadKey]);

  useEffect(() => {
    if (!vehicleId) return;
    return serviceService.onServicesForVehicleUpdate(vehicleId, setServices);
  }, [vehicleId]);

  const handleSaveEditedVehicle = async (formData: VehicleFormValues) => {
    if (!canManage) throw new VehicleRuleError("No tienes permiso para editar vehículos.");
    if (!vehicle) throw new VehicleRuleError("El vehículo no está cargado; recarga la página.");
    const updated = await vehicleService.saveVehicle(formData, vehicle.id);
    setVehicle(updated);
    toast({ title: "Vehículo actualizado" });
  };

  const handleDeleteVehicle = async () => {
    if (!vehicle) return;
    if (!canDelete) {
      toast({ title: "Sin permiso", description: "No tienes permiso para eliminar vehículos.", variant: "destructive" });
      return;
    }
    try {
      await vehicleService.deleteVehicle(vehicle.id);
      toast({ title: "Vehículo eliminado" });
      router.push("/vehiculos");
    } catch (error) {
      logVehicleError("Error deleting vehicle:", error);
      toast({
        title: "No se eliminó el vehículo",
        description: vehicleErrorMessage(error, "No se pudo eliminar el vehículo. Intenta de nuevo."),
        variant: "destructive",
      });
    }
  };

  const latestService = useMemo(() => pickLatestDeliveredService(services), [services]);
  const vehicleLastServiceDate = vehicle?.lastServiceDate;
  const lastServiceDate = useMemo(() => {
    const fromHistory = latestService?.date ?? null;
    if (fromHistory && isValid(fromHistory)) return fromHistory;
    const fromVehicle = vehicleLastServiceDate ? parseDate(vehicleLastServiceDate) : null;
    return fromVehicle && isValid(fromVehicle) ? fromVehicle : null;
  }, [latestService, vehicleLastServiceDate]);

  const lastServiceMileage = latestService?.mileage ?? null;

  const currentMileage = useMemo(() => {
    if (!vehicle) return 0;
    const base = Number(vehicle.currentMileage || 0) || 0;
    const maxFromServices = services
      .map(getServiceMileage)
      .filter((n): n is number => typeof n === "number" && !isNaN(n))
      .reduce((max, n) => Math.max(max, n), 0);
    return Math.max(base, maxFromServices, lastServiceMileage ?? 0);
  }, [vehicle, services, lastServiceMileage]);

  const recentServices = useMemo(() => {
    return [...services].sort((a, b) => {
      const da = parseDate(a.deliveryDateTime || a.serviceDate || '')?.getTime() || 0;
      const db = parseDate(b.deliveryDateTime || b.serviceDate || '')?.getTime() || 0;
      return db - da;
    });
  }, [services]);

  const totalPages = Math.max(1, Math.ceil(recentServices.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedServices = useMemo(() => {
    const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
    return recentServices.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [recentServices, safePage]);

  const nextServiceData = useMemo((): NextServiceInfo | undefined => {
    const fromService = latestService?.s.nextServiceInfo as NextServiceInfo | undefined;
    const legacyVehicle = vehicle as (Vehicle & { nextServiceInfo?: NextServiceInfo }) | null;
    return fromService || legacyVehicle?.nextServiceInfo;
  }, [latestService, vehicle]);

  if (loadState === "missing") notFound();

  if (loadState === "error") {
    return (
      <div className="container mx-auto px-4 py-16 text-center space-y-4 max-w-md">
        <h1 className="text-xl font-bold">No se pudo cargar el vehículo</h1>
        <p className="text-sm text-muted-foreground">Revisa tu conexión e intenta de nuevo.</p>
        <div className="flex justify-center gap-2">
          <Button onClick={() => { setLoadState("loading"); setReloadKey((key) => key + 1); }}>Reintentar</Button>
          <Button asChild variant="outline"><Link href="/vehiculos">Volver a Vehículos</Link></Button>
        </div>
      </div>
    );
  }

  if (loadState === "loading" || !vehicle)
    return <div className="flex justify-center items-center h-[60vh]"><Loader2 className="h-10 w-10 animate-spin text-primary" /></div>;

  const ownerWhatsAppUrl = toWaMe(vehicle.ownerPhone);

  return (
    <div className="container mx-auto px-4 lg:px-8 py-6 sm:py-8 animate-in fade-in duration-500 max-w-6xl">

      <div className="space-y-6">
        {/* HEADER BACK BUTTON */}
        <div className="mb-2">
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground pl-0 -ml-2">
            <Link href="/vehiculos">
              <ArrowLeft className="mr-2 h-4 w-4" /> Directorio de vehículos
            </Link>
          </Button>
        </div>

        {/* TOP ROW: UNIFIED VEHICLE & CONTACT CARD */}
        <Card className="border-border/60 shadow-lg overflow-hidden bg-card relative rounded-2xl">
            {/* AMBIENT BACKGROUND ICON */}
            <Car className="w-[500px] h-[500px] absolute -right-24 -top-32 opacity-[0.03] pointer-events-none text-foreground" />

            {/* FLOATING ACTIONS TOP RIGHT */}
            <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20 flex items-center gap-2">
               {canManage && (
                 <Button variant="outline" size="icon" aria-label="Editar vehículo" className="text-muted-foreground hover:text-foreground hover:bg-muted rounded-full w-10 h-10 transition-colors bg-card shadow-xs" onClick={() => setIsEditDialogOpen(true)}>
                   <Edit className="w-4 h-4" />
                 </Button>
               )}
               {canDelete && (
                  <ConfirmDialog
                    triggerButton={
                      <Button variant="outline" size="icon" aria-label="Eliminar vehículo" className="text-destructive hover:bg-destructive-soft rounded-full w-10 h-10 transition-colors bg-card shadow-xs">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    }
                    title="¿Eliminar este vehículo?"
                    description="Solo se pueden eliminar vehículos sin órdenes de servicio ni citas. Esta acción no se puede deshacer."
                    confirmText="Eliminar"
                    onConfirm={handleDeleteVehicle}
                  />
               )}
            </div>

            <div className="flex flex-col md:flex-row gap-8 p-6 sm:p-10 relative z-10 w-full">

               {/* 1. VEHICLE DETAILS */}
               <div className="flex-1 space-y-6 md:border-r md:border-border md:pr-10">
                  <h1 className="type-display break-words pr-24 pt-2 text-3xl leading-none text-foreground sm:pr-28 sm:text-4xl md:pr-0 md:text-5xl">
                     {vehicle.licensePlate || 'SIN PLACA'}
                  </h1>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-lg font-medium text-muted-foreground">
                    <span className="text-foreground font-extrabold tracking-tight text-xl sm:text-2xl">{vehicle.make}</span>
                    <span className="text-xl sm:text-2xl">{vehicle.model}</span>
                    {vehicle.year ? (
                      <span className="bg-muted px-3.5 py-1 rounded-full border border-border text-foreground text-sm font-bold shadow-xs">{vehicle.year}</span>
                    ) : null}
                    {vehicle.color && (
                      <span className="flex items-center gap-1.5 ml-1">
                         <ColorDot color={vehicle.color} />
                         <span className="capitalize text-base opacity-80">{vehicle.color}</span>
                      </span>
                    )}
                  </div>

                  {/* TECHNICAL BADGES */}
                  <div className="flex flex-wrap gap-x-10 gap-y-6 items-center text-sm tabular-nums text-muted-foreground pt-6">
                      <div className="flex flex-col gap-1">
                        <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-sans font-bold">Tipo de Motor</span>
                        <span className="text-base font-bold text-foreground bg-muted px-3.5 py-1.5 rounded-lg border border-border shadow-xs">{vehicle.engine || '—'}</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-sans font-bold">Núm. de Motor</span>
                        <span className="text-base text-foreground font-medium px-1">{vehicle.engineSerialNumber || '—'}</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-sans font-bold">Número VIN</span>
                        <span className="text-base text-foreground font-medium bg-muted px-3.5 py-1.5 rounded-lg border border-border shadow-xs tracking-wider">{vehicle.vin || '—'}</span>
                      </div>
                  </div>
               </div>

               {/* 2. CONTACT DETAILS */}
               <div className="w-full md:w-[320px] lg:w-[380px] shrink-0 flex flex-col justify-center pt-6 border-t border-border md:border-0 md:pt-0">
                  <div className="bg-muted p-6 rounded-2xl border border-border shadow-xs relative overflow-hidden">
                      <div className="absolute top-0 right-0 w-24 h-24 bg-linear-to-bl from-secondary/50 to-transparent rounded-bl-full pointer-events-none" />

                      <div className="flex items-center gap-3 mb-5">
                        <div className="w-8 h-8 rounded-full bg-card flex items-center justify-center shrink-0 shadow-xs border border-border">
                          <Phone className="w-3.5 h-3.5 text-muted-foreground" />
                        </div>
                        <h3 className="font-bold text-xs text-muted-foreground uppercase tracking-widest">Contacto Directo</h3>
                      </div>

                      <div className="relative z-10">
                        <p className="text-2xl font-black text-foreground mb-3 leading-tight line-clamp-2">
                           {vehicle.ownerName || <span className="italic font-normal text-lg opacity-50">Dueño no asignado</span>}
                        </p>

                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="text-lg tabular-nums text-foreground font-bold bg-card px-3.5 py-1.5 rounded-xl border border-border shadow-xs">
                             {vehicle.ownerPhone || 'S/N'}
                          </span>

                          {ownerWhatsAppUrl && (
                             <Button asChild variant="outline" className="gap-2">
                               <a href={ownerWhatsAppUrl} target="_blank" rel="noopener noreferrer" title="Contactar vía WhatsApp">
                                 <MessageCircle className="h-4 w-4 shrink-0 text-success" aria-hidden />
                                 <span className="inline">Chat</span>
                               </a>
                             </Button>
                          )}
                        </div>
                      </div>
                  </div>
               </div>
            </div>
        </Card>

        {/* MIDDLE ROW: KM AND NEXT SERVICE (mecánica, D13) */}
        {showMechanical && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
           <Card className="border-border/60 shadow-xs flex items-center p-6 bg-card gap-6 hover:shadow-md transition-shadow">
              <div className="bg-primary/10 p-4 rounded-2xl shrink-0"><Gauge className="w-8 h-8 text-primary" /></div>
              <div>
                <h3 className="font-bold text-xs text-muted-foreground uppercase tracking-widest mb-1.5">Kilometraje Actual</h3>
                <p className="type-figure text-3xl sm:text-4xl text-foreground">{formatNumber(currentMileage)} <span className="text-lg font-bold text-muted-foreground font-sans">km</span></p>
                <p className="text-xs text-muted-foreground mt-1">
                  Último servicio: {lastServiceDate ? format(lastServiceDate, "dd MMM yyyy", { locale: es }) : "sin registro"}
                </p>
              </div>
           </Card>

           <Card className="border-warning/30 shadow-xs flex items-center p-6 bg-warning-soft gap-6 hover:shadow-md transition-shadow">
              <div className="bg-warning/20 p-4 rounded-2xl shrink-0"><Calendar className="w-8 h-8 text-warning" /></div>
              <div>
                <h3 className="font-bold text-xs text-warning uppercase tracking-widest mb-2">Aviso de Próximo Servicio</h3>
                <div className="scale-110 origin-left">
                  <NextServiceDisplay nextServiceInfo={nextServiceData} />
                </div>
              </div>
           </Card>
        </div>
        )}

        {/* BOTTOM SECTION: PAGINATED SERVICES */}
        <Card className="border-border/60 shadow-md">
           <div className="px-6 py-5 bg-muted/50 border-b border-border flex flex-wrap items-center justify-between gap-4">
             <div className="flex items-center gap-3">
               <div className="bg-card p-2 rounded-lg border shadow-xs"><ClipboardList className="w-4 h-4 text-primary" /></div>
               <h2 className="font-bold text-lg text-foreground">Historial de Intervenciones</h2>
             </div>
             <Badge variant="secondary" className="tabular-nums text-sm px-3 py-1">{recentServices.length} Registros</Badge>
           </div>

           {recentServices.length === 0 ? (
             <div className="p-12 text-center text-muted-foreground bg-card flex flex-col items-center">
                <div className="bg-muted p-4 rounded-full shadow-xs mb-4 border border-border">
                  <ClipboardList className="h-8 w-8 text-muted-foreground" />
                </div>
                <p className="font-medium text-muted-foreground">Este vehículo no tiene servicios realizados en el taller aún.</p>
             </div>
           ) : (
             <div className="bg-card">
                <div className="divide-y divide-border/60">
                {paginatedServices.map((service) => {
                    const statusInfo = getStatusInfo(
                      service.status,
                      service.subStatus,
                      serviceLineOf(service) === "bodywork" ? service.bodyworkStage : null
                    );
                    const mileage = getServiceMileage(service);
                    return (
                      <Link
                         key={service.id}
                         href={`/servicios/${service.id}`}
                         className="group flex flex-col sm:flex-row sm:items-center justify-between p-4 px-6 sm:px-8 hover:bg-muted transition-colors"
                      >
                         <div className="flex flex-col sm:flex-row gap-2 sm:gap-6 sm:items-center">
                            <div className="flex items-center gap-3 w-[140px] shrink-0">
                               {service.status === "Entregado" ? (
                                 <CheckCircle2 className="w-4 h-4 text-success" />
                               ) : service.status === "Cancelado" ? (
                                 <X className="w-4 h-4 text-destructive" />
                               ) : (
                                 <Loader2 className="w-4 h-4 text-info animate-spin" />
                               )}
                               <div className="flex flex-col">
                                  <span className="font-semibold text-sm text-foreground">{formatRelevantDate(service)}</span>
                                  <span className="tabular-nums text-[10px] text-muted-foreground uppercase">{service.folio || service.id.slice(-6)}</span>
                               </div>
                            </div>

                            <div className="flex flex-col justify-center max-w-[400px]">
                               <span className="text-sm font-medium text-foreground line-clamp-1">{getServiceDescriptionText(service)}</span>
                               <Badge variant={statusInfo.color} className="w-fit mt-1 px-1.5 py-0 text-[10px] uppercase font-bold">{statusInfo.label}</Badge>
                            </div>
                         </div>

                         <div className="flex items-center gap-6 mt-3 sm:mt-0 pr-2">
                           {showMechanical && mileage !== null && (
                             <div className="text-right hidden md:block">
                                <span className="text-xs text-muted-foreground uppercase tracking-wider block">KM</span>
                                <span className="tabular-nums font-medium text-sm text-foreground">{formatNumber(mileage)}</span>
                             </div>
                           )}
                           <div className="text-right">
                              <span className="text-xs text-muted-foreground uppercase tracking-wider block">Total</span>
                              <span className="font-bold text-foreground">{formatCurrency(service.totalCost || 0)}</span>
                           </div>
                           <div className="bg-card group-hover:bg-primary shadow-xs border border-border group-hover:border-primary rounded-full p-1.5 transition-colors">
                             <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-primary-foreground" />
                           </div>
                         </div>
                      </Link>
                    )
                })}
                </div>

                {/* PAGINATION CONTROLS */}
                {totalPages > 1 && (
                  <div className="p-4 border-t flex items-center justify-between bg-muted">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(Math.max(safePage - 1, 1))}
                      disabled={safePage === 1}
                    >
                      Anterior
                    </Button>
                    <span className="text-sm font-medium text-muted-foreground">
                      Página {safePage} de {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(Math.min(safePage + 1, totalPages))}
                      disabled={safePage === totalPages}
                    >
                      Siguiente
                    </Button>
                  </div>
                )}
             </div>
           )}
        </Card>
      </div>

      <VehicleDialog
        open={isEditDialogOpen}
        onOpenChange={setIsEditDialogOpen}
        vehicle={vehicle}
        onSave={handleSaveEditedVehicle}
      />
    </div>
  );
}

export default function VehicleDetailPage() {
  return (
    <RequirePermission permission={['vehicles:view', 'vehicles:manage']}>
      <VehicleDetail />
    </RequirePermission>
  );
}
