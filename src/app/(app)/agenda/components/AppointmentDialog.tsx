"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Search, Car, FileText, Check, CalendarIcon, Clock, AlertCircle, Edit3, User as UserIcon, Phone, Tag, XCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { vehicleService } from "@/lib/services";
import { agendaService } from "@/lib/services/agenda.service";
import type { Vehicle, Appointment, ServiceRecord } from "@/types";
import { APPOINTMENT_SLOTS, appointmentParts, isAppointmentDay, slotLabel } from "@/lib/appointment-slots";
import { formatMx, isDayKey, parseAnyDate } from "@/lib/date-mx";
import { formatMXN } from "@/lib/money";
import { APPOINTMENT_KINDS, APPOINTMENT_KIND_LABELS, appointmentKindOf, type AppointmentKind } from "@/lib/bodywork-flow";
import { displayServiceFolio } from "@/lib/service-folio";
import { normalizePlate } from "@/lib/vehicles/plate";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import { buildAppointmentWrite } from "../lib/appointment-form";
import { TEMPORAL_VEHICLE_ID } from "../lib/agenda-entries";
import { parseVehicleIdentifier } from "../lib/vehicle-identifier";

interface AppointmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment?: Appointment | null;
  /** Día de CDMX ('yyyy-MM-dd') con el que abre una cita nueva. */
  defaultDayKey: string;
  defaultTime?: string;
  serviceTypes?: string[];
  /** Elemento que abrió el diálogo: recibe el foco al cerrarlo. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

const STATUS_OPTIONS: Appointment["status"][] = [
  "Pendiente", "Confirmada", "Cancelada", "No se presentó", "Completada"
];

const NO_QUOTE = "none";

const asText = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

function QuoteOption({ quote }: { quote: ServiceRecord }) {
  const created = parseAnyDate(quote.createdAt) ?? parseAnyDate(quote.serviceDate);
  const total = typeof quote.totalCost === "number" ? quote.totalCost : null;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-bold text-foreground">
        Folio: {displayServiceFolio(quote)}
        {total !== null && <span className="text-warning ml-1">{formatMXN(total)}</span>}
      </span>
      <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
        {created ? formatMx(created, "dd/MM/yyyy") : "Sin fecha"} • {asText(quote.description) || asText(quote.serviceTypeLabel) || "Servicio general"}
      </span>
    </div>
  );
}

export function AppointmentDialog({
  open,
  onOpenChange,
  appointment,
  defaultDayKey,
  defaultTime = APPOINTMENT_SLOTS[0],
  serviceTypes = [],
  returnFocusRef,
}: AppointmentDialogProps) {
  const { toast } = useToast();
  const canManage = usePermissions().has("agenda:manage");
  const { config } = useWorkshopConfig();
  const closures = config.closedDates;
  const isEdit = !!appointment;
  const isTemporalEdit = isEdit && appointment?.vehicleId === TEMPORAL_VEHICLE_ID;

  // Vehículo
  const [plateQuery, setPlateQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Vehicle[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [autoSearch, setAutoSearch] = useState(false);
  const [loadingVehicle, setLoadingVehicle] = useState(false);
  const [vehicleMissing, setVehicleMissing] = useState(false);
  const [vehicleLoadFailed, setVehicleLoadFailed] = useState(false);
  const [prevQuotes, setPrevQuotes] = useState<ServiceRecord[]>([]);
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const searchSeq = useRef(0);
  const quotesSeq = useRef(0);

  // Vehículo temporal
  const [tempMake, setTempMake] = useState("");
  const [tempModel, setTempModel] = useState("");
  const [tempYear, setTempYear] = useState("");
  const [tempName, setTempName] = useState("");
  const [tempPhone, setTempPhone] = useState("");

  // Cita
  const [dateStr, setDateStr] = useState("");
  const [timeStr, setTimeStr] = useState<string>(defaultTime);
  const [originalDayKey, setOriginalDayKey] = useState<string | undefined>(undefined);
  const [originalTime, setOriginalTime] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<Appointment["status"]>("Pendiente");
  const [appointmentKind, setAppointmentKind] = useState<AppointmentKind>("valuation");
  const [singleServiceType, setSingleServiceType] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>(NO_QUOTE);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  const loadQuotes = useCallback(async (vehicleId: string, preselectFirst: boolean) => {
    const seq = ++quotesSeq.current;
    setLoadingQuotes(true);
    try {
      const quotes = await agendaService.getQuotesForVehicle(vehicleId);
      if (seq !== quotesSeq.current) return;
      setPrevQuotes(quotes);
      if (preselectFirst) setSelectedQuoteId(quotes[0]?.id ?? NO_QUOTE);
    } catch (e) {
      console.error("Error cargando cotizaciones del vehículo:", e);
      if (seq === quotesSeq.current) {
        setPrevQuotes([]);
        toast({ title: "No se pudieron cargar las cotizaciones del vehículo", variant: "destructive" });
      }
    } finally {
      if (seq === quotesSeq.current) setLoadingQuotes(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    searchSeq.current += 1;
    quotesSeq.current += 1;

    setSelectedVehicle(null);
    setSearchResults([]);
    setIsSearching(false);
    setAutoSearch(false);
    setVehicleMissing(false);
    setVehicleLoadFailed(false);
    setPrevQuotes([]);
    setLoadingQuotes(false);
    setIsSaving(false);
    savingRef.current = false;

    if (appointment) {
      const legacy = parseVehicleIdentifier(appointment.vehicleIdentifier);
      setTempMake(asText(appointment.vehicleMake) || legacy.make);
      setTempModel(asText(appointment.vehicleModel) || legacy.model);
      setTempYear(asText(appointment.vehicleYear) || legacy.year);
      setTempName(appointment.ownerName || "");
      setTempPhone(appointment.ownerPhone || "");
      setPlateQuery(appointment.licensePlate || "");
      setHasSearched(false);

      const instant = parseAnyDate(appointment.appointmentDateTime);
      const parts = instant ? appointmentParts(instant) : null;
      setDateStr(parts?.dayKey ?? defaultDayKey);
      setTimeStr(parts?.time ?? defaultTime);
      setOriginalDayKey(parts?.dayKey);
      setOriginalTime(parts?.time);
      setStatus(appointment.status);
      setAppointmentKind(appointmentKindOf(appointment));
      setSingleServiceType(appointment.serviceTypeLabels?.[0] || "");
      setNotes(appointment.notes || "");
      setSelectedQuoteId(appointment.relatedQuoteId || NO_QUOTE);

      if (appointment.vehicleId && appointment.vehicleId !== TEMPORAL_VEHICLE_ID) {
        setLoadingVehicle(true);
        vehicleService
          .getVehicleById(appointment.vehicleId)
          .then((v) => {
            if (cancelled) return;
            if (v) {
              setSelectedVehicle(v);
              void loadQuotes(v.id, false);
            } else {
              setVehicleMissing(true);
            }
          })
          .catch((e) => {
            console.error("Error cargando el vehículo de la cita:", e);
            if (!cancelled) setVehicleLoadFailed(true);
          })
          .finally(() => {
            if (!cancelled) setLoadingVehicle(false);
          });
      } else {
        setLoadingVehicle(false);
      }
    } else {
      setPlateQuery("");
      setHasSearched(false);
      setLoadingVehicle(false);
      setDateStr(defaultDayKey);
      setTimeStr(defaultTime);
      setOriginalDayKey(undefined);
      setOriginalTime(undefined);
      setStatus("Pendiente");
      // La cita que se agenda a mano es casi siempre la de valoración; el ingreso lo propone el taller desde la orden.
      setAppointmentKind("valuation");
      setSingleServiceType("");
      setNotes("");
      setSelectedQuoteId(NO_QUOTE);
      setTempMake("");
      setTempModel("");
      setTempYear("");
      setTempName("");
      setTempPhone("");
    }

    return () => {
      cancelled = true;
    };
  }, [open, appointment, defaultDayKey, defaultTime, loadQuotes]);

  const handleSelectVehicle = useCallback((v: Vehicle) => {
    setSelectedVehicle(v);
    setVehicleMissing(false);
    setVehicleLoadFailed(false);
    setPlateQuery(v.licensePlate);
    setSearchResults([]);
    setHasSearched(false);
    setAutoSearch(false);
    setSelectedQuoteId(NO_QUOTE);
    void loadQuotes(v.id, true);
  }, [loadQuotes]);

  const clearVehicle = useCallback(() => {
    quotesSeq.current += 1;
    setSelectedVehicle(null);
    setHasSearched(false);
    setPrevQuotes([]);
    setLoadingQuotes(false);
    setSelectedQuoteId(NO_QUOTE);
  }, []);

  const handleSearch = useCallback(async (isManual: boolean) => {
    const q = normalizePlate(plateQuery);
    if (q.length < 3) {
      if (isManual) toast({ title: "Ingresa al menos 3 caracteres de la placa" });
      return;
    }
    const seq = ++searchSeq.current;
    setIsSearching(true);
    setHasSearched(false);
    try {
      const found = await agendaService.searchVehiclesByPlate(plateQuery);
      if (seq !== searchSeq.current) return;
      setSearchResults(found);
      setHasSearched(true);
      if (found.length === 1 && normalizePlate(found[0].licensePlate) === q) {
        handleSelectVehicle(found[0]);
      }
    } catch (e) {
      console.error("Error buscando vehículos por placa:", e);
      if (seq === searchSeq.current) toast({ title: "Error buscando vehículos", variant: "destructive" });
    } finally {
      if (seq === searchSeq.current) setIsSearching(false);
    }
  }, [plateQuery, handleSelectVehicle, toast]);

  useEffect(() => {
    if (!autoSearch || selectedVehicle || hasSearched) return;
    if (normalizePlate(plateQuery).length < 4) return;
    const timer = setTimeout(() => {
      void handleSearch(false);
    }, 600);
    return () => clearTimeout(timer);
  }, [autoSearch, plateQuery, selectedVehicle, hasSearched, handleSearch]);

  const handleSave = async () => {
    if (savingRef.current) return;
    if (!canManage) {
      toast({ title: "No tienes permiso para gestionar la agenda", variant: "destructive" });
      return;
    }
    if (loadingVehicle) return;
    if (vehicleLoadFailed) {
      toast({ title: "No se pudo cargar el vehículo de la cita", description: "Cierra y vuelve a abrir la cita, o elige el vehículo otra vez.", variant: "destructive" });
      return;
    }

    const write = buildAppointmentWrite({
      isEdit,
      vehicle: selectedVehicle,
      plate: plateQuery,
      temp: { make: tempMake, model: tempModel, year: tempYear, ownerName: tempName, ownerPhone: tempPhone },
      dayKey: dateStr,
      time: timeStr,
      status,
      appointmentKind,
      serviceType: singleServiceType,
      notes,
      quoteId: selectedQuoteId === NO_QUOTE ? null : selectedQuoteId,
      closures,
      originalDayKey,
      originalTime,
    });
    if (!write.ok) {
      toast({ title: write.error, variant: "destructive" });
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    try {
      if (isEdit && appointment) {
        await agendaService.updateAppointment(appointment.id, write.data, write.clear);
        toast({ title: "Cita actualizada" });
      } else {
        await agendaService.createAppointment(write.data);
        toast({ title: "Cita agendada" });
      }
      onOpenChange(false);
    } catch (e) {
      console.error("Error guardando la cita:", e);
      toast({ title: "Error al guardar la cita", variant: "destructive" });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const timeOptions = originalTime && !APPOINTMENT_SLOTS.includes(originalTime)
    ? [...APPOINTMENT_SLOTS, originalTime].sort()
    : [...APPOINTMENT_SLOTS];
  const dayClosed = isDayKey(dateStr) && !isAppointmentDay(dateStr, { closures });
  const showTemporalForm =
    !selectedVehicle && !loadingVehicle && (isTemporalEdit || vehicleMissing || (hasSearched && searchResults.length === 0));
  const quoteNotListed = selectedQuoteId !== NO_QUOTE && !prevQuotes.some((q) => q.id === selectedQuoteId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-5xl w-[95vw] max-h-[90vh] overflow-hidden p-0 border-0 shadow-2xl rounded-2xl flex flex-col bg-muted"
        onCloseAutoFocus={(e) => {
          const el = returnFocusRef?.current;
          if (el && el.isConnected) {
            e.preventDefault();
            el.focus();
          }
        }}
      >
        <div className="bg-card px-6 py-4 border-b border-border flex items-center justify-between z-10 shrink-0">
          <div>
            <DialogTitle className="text-xl font-black flex items-center gap-2.5 text-foreground">
              <div className="bg-primary/10 p-2 rounded-xl">
                 <CalendarIcon className="h-5 w-5 text-primary" />
              </div>
              {isEdit ? "Editar cita" : "Nueva cita"}
            </DialogTitle>
            <DialogDescription className="text-xs font-semibold text-muted-foreground mt-1 ml-12">
              Horario de recepción en hora del taller (CDMX), una ronda por hora.
            </DialogDescription>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-muted/50 p-4 md:p-6 space-y-6">

          <div className="bg-card p-5 rounded-2xl border border-border shadow-xs grid grid-cols-1 md:grid-cols-4 gap-5">
             <div className="space-y-2">
               <Label htmlFor="appt-date" className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                 <CalendarIcon className="h-3.5 w-3.5 text-primary" /> Fecha
               </Label>
               <Input
                 id="appt-date"
                 type="date"
                 value={dateStr}
                 onChange={(e) => setDateStr(e.target.value)}
                 aria-describedby={dayClosed ? "appt-date-closed" : undefined}
                 className="h-12 cursor-pointer font-bold"
               />
               {dayClosed && (
                 <p id="appt-date-closed" className="text-[11px] font-semibold text-warning">
                   El taller no recibe citas ese día (domingo, festivo o cierre).
                 </p>
               )}
             </div>

             <div className="space-y-2">
               <Label htmlFor="appt-time" className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                 <Clock className="h-3.5 w-3.5 text-primary" /> Ronda
               </Label>
               <Select value={timeStr} onValueChange={setTimeStr}>
                 <SelectTrigger id="appt-time" className="h-12 bg-muted border-border rounded-xl font-bold text-foreground">
                   <SelectValue />
                 </SelectTrigger>
                 <SelectContent>
                   {timeOptions.map((t) => (
                     <SelectItem key={t} value={t} className="font-bold">
                       {APPOINTMENT_SLOTS.includes(t) ? slotLabel(t) : `${slotLabel(t)} (fuera del horario)`}
                     </SelectItem>
                   ))}
                 </SelectContent>
               </Select>
             </div>

             <div className="space-y-2">
               <Label htmlFor="appt-kind" className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Tipo de cita</Label>
               <Select value={appointmentKind} onValueChange={(v) => setAppointmentKind(v as AppointmentKind)}>
                 <SelectTrigger id="appt-kind" className="h-12 bg-muted border-border rounded-xl font-bold text-foreground">
                   <SelectValue />
                 </SelectTrigger>
                 <SelectContent>
                   {APPOINTMENT_KINDS.map((k) => (
                     <SelectItem key={k} value={k} className="font-semibold">{APPOINTMENT_KIND_LABELS[k]}</SelectItem>
                   ))}
                 </SelectContent>
               </Select>
             </div>

             <div className="space-y-2">
               <Label htmlFor="appt-status" className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Estado</Label>
               <Select value={status} onValueChange={(v) => setStatus(v as Appointment["status"])}>
                 <SelectTrigger id="appt-status" className="h-12 bg-muted border-border rounded-xl font-bold text-foreground">
                   <SelectValue />
                 </SelectTrigger>
                 <SelectContent>
                   {STATUS_OPTIONS.map((s) => (
                     <SelectItem key={s} value={s} className="font-semibold">{s}</SelectItem>
                   ))}
                 </SelectContent>
               </Select>
             </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">

             <div className="space-y-4">
               {loadingVehicle && (
                 <div className="flex items-center gap-2 text-sm text-muted-foreground font-medium h-14">
                   <Loader2 className="h-4 w-4 animate-spin" /> Cargando vehículo...
                 </div>
               )}

               {vehicleLoadFailed && !selectedVehicle && (
                 <p role="alert" className="text-sm font-semibold text-destructive">
                   No se pudo cargar el vehículo de la cita. Búscalo por placa o vuelve a abrir la cita.
                 </p>
               )}

               {!selectedVehicle && !loadingVehicle && (
                <div className="space-y-3">
                  <Label htmlFor="appt-plate" className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                    <Search className="h-4 w-4 text-primary" /> Buscar vehículo por placa
                  </Label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        id="appt-plate"
                        placeholder="Placa (ej. DZT59)..."
                        value={plateQuery}
                        onChange={(e) => {
                          setPlateQuery(e.target.value.toUpperCase());
                          setHasSearched(false);
                          setAutoSearch(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleSearch(true);
                          }
                        }}
                        leftIcon={<Car className="h-5 w-5 text-muted-foreground" aria-hidden />}
                        className="h-14 text-lg font-bold uppercase tabular-nums"
                        maxLength={12}
                        autoComplete="off"
                      />
                    </div>
                    <Button type="button" onClick={() => void handleSearch(true)} disabled={isSearching || normalizePlate(plateQuery).length < 3} className="h-14 px-6 rounded-xl font-bold">
                      {isSearching ? <Loader2 className="h-5 w-5 animate-spin" /> : "Buscar"}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground font-medium">Busca las placas que empiezan con lo que escribes.</p>

                  {searchResults.length > 0 && (
                    <div className="border border-border rounded-xl bg-card shadow-lg divide-y divide-border max-h-48 overflow-y-auto mt-2">
                      {searchResults.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => handleSelectVehicle(v)}
                          className="w-full text-left px-5 py-3 hover:bg-muted focus-visible:bg-muted transition-colors flex items-center justify-between group"
                        >
                          <div className="flex items-center gap-4">
                            <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                              <Car className="h-5 w-5 text-primary" aria-hidden />
                            </div>
                            <div>
                              <p className="type-figure text-foreground text-base leading-none">{v.licensePlate}</p>
                              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mt-1">{v.make} {v.model} {v.year}</p>
                            </div>
                          </div>
                          <Check className="h-5 w-5 text-primary opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden />
                        </button>
                      ))}
                    </div>
                  )}
                 </div>
               )}

               {selectedVehicle && (
                <div className="rounded-2xl border border-success/30 bg-success-soft/50 p-4 flex items-center gap-4 shadow-sm animate-in fade-in zoom-in-95">
                  <div className="bg-card p-2.5 rounded-xl border border-success/30 shadow-xs shrink-0">
                    <Car className="h-6 w-6 text-success" aria-hidden />
                  </div>
                  <div className="flex-1">
                    <p className="text-[10px] font-bold text-success/70 uppercase tracking-widest mb-1">Vehículo seleccionado</p>
                    <div className="flex items-end gap-2">
                      <p className="type-figure text-xl text-success leading-none">{selectedVehicle.licensePlate}</p>
                      <p className="text-xs font-bold text-success pb-0.5">{selectedVehicle.make} {selectedVehicle.model} {selectedVehicle.year}</p>
                    </div>
                  </div>
                  {selectedVehicle.ownerName && (
                     <div className="border-l border-success/30 pl-4 ml-2 mr-2 hidden sm:block">
                        <p className="text-[10px] font-bold text-success/70 uppercase tracking-widest mb-1">Propietario</p>
                        <p className="font-bold text-sm text-success truncate max-w-[120px]">{selectedVehicle.ownerName}</p>
                     </div>
                  )}
                  <div className="border-l border-success/30 pl-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-success hover:bg-success-soft/50 hover:text-success transition-colors"
                      onClick={clearVehicle}
                      title="Cambiar vehículo"
                      aria-label="Cambiar vehículo"
                    >
                      <XCircle className="h-5 w-5" />
                    </Button>
                  </div>
                 </div>
               )}

               {showTemporalForm && (
                <div className="rounded-2xl border border-warning/30 bg-warning-soft/50 p-5 space-y-4 animate-in fade-in zoom-in-95">
                  <div className="flex items-center gap-2 border-b border-warning/30 pb-3">
                    <AlertCircle className="h-5 w-5 text-warning" aria-hidden />
                    <p className="text-sm font-bold text-warning">
                      {isEdit ? "Vehículo sin registrar: datos capturados en la cita." : "Vehículo no encontrado. Ingresa los datos iniciales."}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="appt-temp-make" className="text-[10px] font-bold text-warning/70 uppercase tracking-widest">Marca</Label>
                      <Input id="appt-temp-make" className="h-10" placeholder="Ej. Nissan" value={tempMake} onChange={e => setTempMake(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="appt-temp-model" className="text-[10px] font-bold text-warning/70 uppercase tracking-widest">Modelo</Label>
                      <Input id="appt-temp-model" className="h-10" placeholder="Ej. Sentra" value={tempModel} onChange={e => setTempModel(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="appt-temp-year" className="text-[10px] font-bold text-warning/70 uppercase tracking-widest">Año</Label>
                      <Input id="appt-temp-year" className="h-10" placeholder="Ej. 2018" value={tempYear} onChange={e => setTempYear(e.target.value)} maxLength={4} inputMode="numeric" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="appt-temp-name" className="text-[10px] font-bold text-warning/70 uppercase tracking-widest flex items-center gap-1.5"><UserIcon className="h-3 w-3" /> Nombre del cliente</Label>
                      <Input id="appt-temp-name" className="h-10" placeholder="Nombre completo" value={tempName} onChange={e => setTempName(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="appt-temp-phone" className="text-[10px] font-bold text-warning/70 uppercase tracking-widest flex items-center gap-1.5"><Phone className="h-3 w-3" /> Teléfono</Label>
                      <Input id="appt-temp-phone" className="h-10" placeholder="10 dígitos" value={tempPhone} onChange={e => setTempPhone(e.target.value)} inputMode="tel" />
                    </div>
                  </div>
                 </div>
               )}
             </div>

             <div className="space-y-4">
               <div className="bg-card rounded-2xl border border-warning/30 p-5 shadow-xs">
                 <Label htmlFor="appt-quote" className="text-[10px] font-bold text-warning uppercase tracking-widest flex items-center gap-2 mb-3">
                   <FileText className="h-3.5 w-3.5" /> Cotización vinculada
                 </Label>
                 {loadingQuotes ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground font-medium h-12">
                       <Loader2 className="h-4 w-4 animate-spin" /> Cargando cotizaciones...
                    </div>
                 ) : prevQuotes.length > 0 || quoteNotListed ? (
                    <Select value={selectedQuoteId} onValueChange={setSelectedQuoteId}>
                       <SelectTrigger id="appt-quote" className="h-[3.25rem] bg-card border-warning/30 rounded-xl text-left">
                          <SelectValue />
                       </SelectTrigger>
                       <SelectContent>
                          <SelectItem value={NO_QUOTE} className="italic font-medium text-muted-foreground">Ninguna cotización vinculada</SelectItem>
                          {quoteNotListed && (
                            <SelectItem value={selectedQuoteId} className="py-2">
                              <span className="font-bold text-foreground">Vinculada: {displayServiceFolio({ id: selectedQuoteId })}</span>
                            </SelectItem>
                          )}
                          {prevQuotes.map((q) => (
                            <SelectItem key={q.id} value={q.id} className="py-2">
                              <QuoteOption quote={q} />
                            </SelectItem>
                          ))}
                       </SelectContent>
                    </Select>
                 ) : (
                    <p className="text-xs font-semibold text-muted-foreground italic">
                      {selectedVehicle ? "No hay cotizaciones para este vehículo." : "Elige un vehículo registrado para ver sus cotizaciones."}
                    </p>
                 )}
               </div>

               <div className="bg-card rounded-2xl border border-border p-5 shadow-xs space-y-3">
                  <Label htmlFor="appt-category" className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                     <Tag className="h-3.5 w-3.5 text-primary" /> Categoría de servicio
                  </Label>
                  <div className="flex gap-2">
                    <Select value={singleServiceType} onValueChange={setSingleServiceType}>
                       <SelectTrigger id="appt-category" className="h-12 bg-muted border-border rounded-xl font-semibold text-foreground">
                          <SelectValue placeholder="Seleccionar..." />
                       </SelectTrigger>
                       <SelectContent>
                          {singleServiceType && !serviceTypes.includes(singleServiceType) && (
                            <SelectItem value={singleServiceType} className="font-medium">{singleServiceType}</SelectItem>
                          )}
                          {serviceTypes.map((t) => (
                            <SelectItem key={t} value={t} className="font-medium">{t}</SelectItem>
                          ))}
                       </SelectContent>
                    </Select>
                    {singleServiceType && (
                      <Button type="button" variant="ghost" size="icon" className="h-12 w-12 shrink-0 text-muted-foreground hover:text-foreground" onClick={() => setSingleServiceType("")} title="Quitar categoría" aria-label="Quitar categoría">
                        <XCircle className="h-5 w-5" />
                      </Button>
                    )}
                  </div>
               </div>
             </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 bg-card rounded-2xl border border-border p-5 shadow-xs space-y-3">
               <Label htmlFor="appt-notes" className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <Edit3 className="h-3.5 w-3.5 text-primary" /> ¿Qué se le hará? (Notas)
               </Label>
               <textarea
                  id="appt-notes"
                  className="w-full h-24 rounded-xl border border-border bg-muted p-4 text-sm font-medium text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/20 resize-none transition-all"
                  placeholder="Describe brevemente el daño reportado o el trabajo solicitado..."
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
               />
            </div>

            <div className="flex flex-col justify-end gap-3 pb-2">
              <Button onClick={handleSave} disabled={isSaving || loadingVehicle || !canManage} className="h-14 rounded-xl font-black shadow-xs transition-all active:scale-[0.98] text-base">
                {isSaving ? <Loader2 className="h-5 w-5 animate-spin mr-2" /> : <Check className="h-5 w-5 mr-2" />}
                {isEdit ? "Guardar cambios" : "Agendar cita"}
              </Button>
              <Button variant="ghost" onClick={() => onOpenChange(false)} className="h-12 rounded-xl font-bold text-muted-foreground hover:text-foreground hover:bg-secondary/50">
                Cancelar
              </Button>
            </div>
          </div>

        </div>
      </DialogContent>
    </Dialog>
  );
}
