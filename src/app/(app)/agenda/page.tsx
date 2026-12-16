"use client";
import { RequirePermission } from "@/components/auth/RequirePermission";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { withSuspense } from "@/lib/withSuspense";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Loader2, PlusCircle, Search, X, Clock, AlertTriangle, RefreshCw } from "lucide-react";
import type { Appointment, ServiceRecord } from "@/types";
import { agendaService } from "@/lib/services/agenda.service";
import { serviceService } from "@/lib/services/service.service";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { isSuperAdminRole } from "@/lib/roles";
import { inventoryService } from "@/lib/services";
import { AppointmentDialog } from "./components/AppointmentDialog";
import { AppointmentCard, ScheduledServiceCard } from "./components/AppointmentCard";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import Calendar, { type OnArgs, type TileArgs } from "react-calendar";
import "react-calendar/dist/Calendar.css";
import { APPOINTMENT_SLOTS, isAppointmentDay, slotLabel } from "@/lib/appointment-slots";
import { dayKeyFromPickerDate, formatDayKey, mxDayKey, mxDayStart, pickerDateFromDayKey } from "@/lib/date-mx";
import { displayServiceFolio } from "@/lib/service-folio";
import { APPOINTMENT_KIND_LABELS, appointmentKindOf } from "@/lib/bodywork-flow";
import {
  agendaWindow,
  buildAgendaEntries,
  countUnconfirmed,
  entryMatches,
  groupDay,
  vehiclesByDay,
  type AgendaEntry,
  type EntryGroup,
} from "./lib/agenda-entries";

const UNDATED_SHOWN = 10;

const vehiclesText = (n: number) => (n === 1 ? "1 vehículo" : `${n} vehículos`);

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const focusedElement = (): HTMLElement | null =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null;

function SlotSection({
  title,
  group,
  renderEntry,
  onAdd,
  hint,
}: {
  title: string;
  group: EntryGroup;
  renderEntry: (entry: AgendaEntry) => React.ReactNode;
  onAdd?: () => void;
  hint?: string;
}) {
  const isEmpty = group.active.length === 0 && group.inactive.length === 0;
  return (
    <section aria-label={title} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-slate-800 text-sm uppercase tracking-wider flex items-center gap-2">
          <Clock className="h-4 w-4 text-primary" aria-hidden /> {title}
        </h3>
        {group.vehicles > 0 && (
          <span className="text-[11px] font-semibold text-slate-500">{vehiclesText(group.vehicles)}</span>
        )}
      </div>
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
      {isEmpty ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-2.5">
          <span className="text-xs font-medium text-slate-400">Sin citas</span>
          {onAdd && (
            <Button type="button" variant="ghost" size="sm" onClick={onAdd} className="h-8 text-xs font-bold text-slate-500 hover:text-primary">
              <PlusCircle className="h-4 w-4 mr-1.5" aria-hidden /> Agregar cita
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-3">
          {group.active.map(renderEntry)}
          {group.inactive.map(renderEntry)}
          {onAdd && (
            <button
              type="button"
              onClick={onAdd}
              className="min-h-[72px] border-2 border-dashed border-slate-200 rounded-xl bg-slate-50 hover:bg-slate-100 hover:border-slate-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30 transition-colors flex items-center justify-center text-slate-400 hover:text-slate-600 gap-2"
            >
              <PlusCircle className="h-5 w-5" aria-hidden />
              <span className="text-xs font-bold uppercase tracking-wider">Agregar cita</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function DaySkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Cargando citas">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="space-y-2">
          <div className="h-4 w-28 rounded bg-slate-200 animate-pulse" />
          <div className="h-16 rounded-xl bg-slate-100 animate-pulse" />
        </div>
      ))}
    </div>
  );
}

function PageInner() {
  const { toast } = useToast();
  const canManage = usePermissions().has("agenda:manage");
  const { currentUser } = useAuthContext();
  // Borrar una cita es solo del Superadministrador (firestore.rules); los demás la cancelan.
  const canDelete = canManage && isSuperAdminRole(currentUser?.role);
  const { config } = useWorkshopConfig();
  const closures = config.closedDates;

  const [todayKey] = useState(() => mxDayKey());
  const [selectedDayKey, setSelectedDayKey] = useState(todayKey);
  const [visibleMonth, setVisibleMonth] = useState(() => todayKey.slice(0, 7));
  const [retryKey, setRetryKey] = useState(0);
  const windowKey = `${visibleMonth}#${retryKey}`;

  const [windowData, setWindowData] = useState<{ key: string; items: Appointment[] }>({ key: "", items: [] });
  const [upcoming, setUpcoming] = useState<{ ready: boolean; items: Appointment[] }>({ ready: false, items: [] });
  const [services, setServices] = useState<{ ready: boolean; items: ServiceRecord[] }>({ ready: false, items: [] });
  const [loadError, setLoadError] = useState(false);
  const [serviceTypeLabels, setServiceTypeLabels] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const busyRef = useRef(new Set<string>());

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);
  const [defaultTimeSlot, setDefaultTimeSlot] = useState<string>(APPOINTMENT_SLOTS[0]);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const key = `${visibleMonth}#${retryKey}`;
    const { startISO, endISO } = agendaWindow(visibleMonth);
    const unsub = agendaService.onAppointmentsInRange(
      startISO,
      endISO,
      (items) => {
        if (!cancelled) setWindowData({ key, items });
      },
      () => {
        if (cancelled) return;
        setLoadError(true);
        setWindowData((prev) => ({ key, items: prev.items }));
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [visibleMonth, retryKey]);

  useEffect(() => {
    let cancelled = false;
    const unsub = agendaService.onAppointmentsFrom(
      mxDayStart(todayKey).toISOString(),
      (items) => {
        if (!cancelled) setUpcoming({ ready: true, items });
      },
      () => {
        if (cancelled) return;
        setLoadError(true);
        setUpcoming((prev) => ({ ready: true, items: prev.items }));
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [todayKey, retryKey]);

  useEffect(() => {
    let cancelled = false;
    const unsub = agendaService.onScheduledServicesUpdate(
      (items) => {
        if (!cancelled) setServices({ ready: true, items });
      },
      () => {
        if (cancelled) return;
        setLoadError(true);
        setServices((prev) => ({ ready: true, items: prev.items }));
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [retryKey]);

  useEffect(() => {
    let cancelled = false;
    const unsub = inventoryService.onServiceTypesUpdate((types) => {
      if (!cancelled) setServiceTypeLabels(types.map((t) => t.name).filter(Boolean));
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const appointments = useMemo(() => {
    const byId = new Map<string, Appointment>();
    for (const a of windowData.items) byId.set(a.id, a);
    for (const a of upcoming.items) byId.set(a.id, a);
    return [...byId.values()];
  }, [windowData.items, upcoming.items]);

  const agenda = useMemo(() => buildAgendaEntries(appointments, services.items), [appointments, services.items]);
  const perDay = useMemo(() => vehiclesByDay(agenda.entries), [agenda.entries]);
  const todayVehicles = perDay.get(todayKey) ?? 0;
  const unconfirmedCount = useMemo(
    () => countUnconfirmed(agenda.entries, mxDayStart(todayKey)),
    [agenda.entries, todayKey]
  );
  const visibleEntries = useMemo(
    () => (search.trim() ? agenda.entries.filter((e) => entryMatches(e, search)) : agenda.entries),
    [agenda.entries, search]
  );
  const day = useMemo(() => groupDay(visibleEntries, selectedDayKey), [visibleEntries, selectedDayKey]);

  const windowLoading = windowData.key !== windowKey;
  const statsReady = upcoming.ready && services.ready;
  const dayLoading = windowLoading || !services.ready;
  const selectedDayOpen = isAppointmentDay(selectedDayKey, { closures });
  const isSearching = search.trim() !== "";

  const denied = useCallback(() => {
    toast({ title: "No tienes permiso para gestionar la agenda", variant: "destructive" });
  }, [toast]);

  const handleEdit = useCallback((appt: Appointment) => {
    if (!canManage) return denied();
    openerRef.current = focusedElement();
    setEditingAppt(appt);
    setDialogOpen(true);
  }, [canManage, denied]);

  const handleNew = useCallback((slot?: string) => {
    if (!canManage) return denied();
    openerRef.current = focusedElement();
    setEditingAppt(null);
    setDefaultTimeSlot(slot ?? APPOINTMENT_SLOTS[0]);
    setDialogOpen(true);
  }, [canManage, denied]);

  const runAction = useCallback(async (id: string, action: () => Promise<void>, okTitle: string, failTitle: string) => {
    if (busyRef.current.has(id)) return;
    busyRef.current.add(id);
    setBusyIds(new Set(busyRef.current));
    try {
      await action();
      toast({ title: okTitle });
    } catch (e) {
      console.error(failTitle, e);
      toast({ title: failTitle, variant: "destructive" });
    } finally {
      busyRef.current.delete(id);
      setBusyIds(new Set(busyRef.current));
    }
  }, [toast]);

  const handleConfirm = useCallback(async (appt: Appointment) => {
    if (!canManage) return denied();
    await runAction(appt.id, () => agendaService.updateAppointment(appt.id, { status: "Confirmada" }), "Cita confirmada", "Error al confirmar la cita");
  }, [canManage, denied, runAction]);

  const handleConfirmService = useCallback(async (service: ServiceRecord) => {
    if (!canManage) return denied();
    const actor = currentUser ? { id: currentUser.id, name: currentUser.name ?? "" } : null;
    await runAction(service.id, () => serviceService.confirmScheduledAppointment(service.id, actor), "Cita confirmada", "Error al confirmar la cita");
  }, [canManage, currentUser, denied, runAction]);

  const handleCancel = useCallback(async (appt: Appointment) => {
    if (!canManage) return denied();
    await runAction(appt.id, () => agendaService.updateAppointment(appt.id, { status: "Cancelada" }), "Cita cancelada", "Error al cancelar la cita");
  }, [canManage, denied, runAction]);

  const handleDelete = useCallback(async (appt: Appointment) => {
    if (!canDelete) return denied();
    await runAction(appt.id, () => agendaService.deleteAppointment(appt.id), "Cita eliminada", "Error al eliminar la cita");
  }, [canDelete, denied, runAction]);

  const renderEntry = useCallback((entry: AgendaEntry) => {
    if (entry.kind === "service") {
      return (
        <ScheduledServiceCard
          key={entry.key}
          entry={entry}
          canManage={canManage}
          busy={busyIds.has(entry.service.id)}
          onConfirm={() => void handleConfirmService(entry.service)}
        />
      );
    }
    const appt = entry.appointment;
    return (
      <AppointmentCard
        key={entry.key}
        entry={entry}
        canManage={canManage}
        canDelete={canDelete}
        busy={busyIds.has(appt.id)}
        onEdit={() => handleEdit(appt)}
        onConfirm={() => void handleConfirm(appt)}
        onCancel={() => handleCancel(appt)}
        onDelete={() => handleDelete(appt)}
      />
    );
  }, [canManage, canDelete, busyIds, handleEdit, handleConfirm, handleConfirmService, handleCancel, handleDelete]);

  const calendarValue = useMemo(() => pickerDateFromDayKey(selectedDayKey), [selectedDayKey]);

  const handleCalendarView = useCallback(({ activeStartDate, view }: OnArgs) => {
    if (view === "month" && activeStartDate) setVisibleMonth(dayKeyFromPickerDate(activeStartDate).slice(0, 7));
  }, []);

  const tileContent = useCallback(({ date, view }: TileArgs) => {
    if (view !== "month") return null;
    const n = perDay.get(dayKeyFromPickerDate(date));
    if (!n) return null;
    return (
      <span className="flex justify-center mt-1">
        <span aria-hidden className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-black/5 leading-none bg-emerald-100 text-emerald-800">
          {n} veh.
        </span>
        <span className="sr-only">{vehiclesText(n)}</span>
      </span>
    );
  }, [perDay]);

  const tileClassName = useCallback(({ date, view }: TileArgs) => {
    if (view !== "month") return null;
    return isAppointmentDay(dayKeyFromPickerDate(date), { closures }) ? null : "agenda-closed-day";
  }, [closures]);

  const retry = () => {
    setLoadError(false);
    setRetryKey((k) => k + 1);
  };

  const hasAnyInDay = day.total > 0;
  const slotsToShow = isSearching ? day.slots.filter((g) => g.active.length + g.inactive.length > 0) : day.slots;
  const othersCount = day.others.active.length + day.others.inactive.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Agenda</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Citas del taller y órdenes agendadas, por ronda y en hora del taller.
          </p>
        </div>
      </div>

      {loadError && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            No se pudo actualizar la agenda; se muestran los últimos datos recibidos.
          </span>
          <Button type="button" variant="outline" size="sm" onClick={retry} className="h-8">
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" aria-hidden /> Reintentar
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] xl:grid-cols-[400px_1fr] gap-6 items-start">
        <div className="space-y-4 lg:sticky lg:top-24">
          <Card className="flex flex-col items-center justify-center p-3 sm:p-5 overflow-hidden border shadow-xs">
            <style>{`
              .react-calendar {
                width: 100%;
                border: none;
                font-family: inherit;
                background: transparent;
              }
              .react-calendar__navigation {
                margin-bottom: 1rem;
              }
              .react-calendar__navigation button {
                min-width: 44px;
                background: none;
                font-size: 1rem;
                font-weight: 500;
                color: hsl(var(--foreground));
                border-radius: var(--radius);
                padding: 8px;
              }
              .react-calendar__navigation button:enabled:hover,
              .react-calendar__navigation button:enabled:focus {
                background-color: hsl(var(--accent));
              }
              .react-calendar__month-view__weekdays {
                text-align: center;
                text-transform: uppercase;
                font-weight: 600;
                font-size: 0.75rem;
                color: hsl(var(--muted-foreground));
                text-decoration: none;
                abbr { text-decoration: none; }
              }
              .react-calendar__tile {
                text-align: center;
                padding: 0.75em 0.5em;
                background: none;
                border-radius: var(--radius);
                color: hsl(var(--foreground));
                font-size: 0.875rem;
                font-weight: 500;
                margin-bottom: 4px;
                display: flex;
                flex-direction: column;
                align-items: center;
                min-height: 54px;
              }
              .react-calendar__month-view__days__day--weekend {
                color: hsl(var(--foreground));
              }
              .react-calendar__month-view__days__day--neighboringMonth {
                color: hsl(var(--muted-foreground));
              }
              .react-calendar__tile.agenda-closed-day abbr {
                opacity: 0.4;
              }
              .react-calendar__tile:enabled:hover,
              .react-calendar__tile:enabled:focus {
                background-color: hsl(var(--accent));
                color: hsl(var(--accent-foreground));
              }
              .react-calendar__tile--now {
                background: hsl(var(--secondary));
                color: hsl(var(--secondary-foreground));
              }
              .react-calendar__tile--now:enabled:hover,
              .react-calendar__tile--now:enabled:focus {
                background: hsl(var(--secondary)/0.8);
              }
              .react-calendar__tile--active {
                background: hsl(var(--primary)) !important;
                color: hsl(var(--primary-foreground)) !important;
                font-weight: bold;
              }
              .react-calendar__tile--active:enabled:hover,
              .react-calendar__tile--active:enabled:focus {
                background: hsl(var(--primary)/0.9) !important;
              }
            `}</style>
            <Calendar
              onChange={(v) => v instanceof Date && setSelectedDayKey(dayKeyFromPickerDate(v))}
              value={calendarValue}
              onActiveStartDateChange={handleCalendarView}
              onViewChange={handleCalendarView}
              locale="es-MX"
              tileContent={tileContent}
              tileClassName={tileClassName}
              next2Label={null}
              prev2Label={null}
            />
            <p className="mt-2 text-[11px] text-slate-500 text-center">
              Cada día muestra cuántos vehículos tiene agendados (sin canceladas ni «No se presentó»).
            </p>
          </Card>
        </div>

        <div className="space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b">
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
                {capitalize(formatDayKey(selectedDayKey, "EEEE, dd 'de' MMMM yyyy"))}
                {dayLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label="Cargando" />}
              </h2>
              <div className="flex flex-wrap gap-2 mt-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] bg-primary/10 text-primary border border-primary/20 rounded-full px-2.5 py-0.5 font-medium">
                  Vehículos hoy: <strong>{statsReady ? todayVehicles : "…"}</strong>
                </span>
                {statsReady && unconfirmedCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] bg-amber-100 text-amber-700 border border-amber-300 rounded-full px-2.5 py-0.5 font-medium">
                    Sin confirmar: <strong>{unconfirmedCount}</strong>
                  </span>
                )}
                {!dayLoading && hasAnyInDay && (
                  <span className="inline-flex items-center text-[11px] text-slate-500 font-medium px-1">
                    Este día: {vehiclesText(day.vehicles)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative max-w-sm flex-1 sm:w-[250px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" aria-hidden />
                <Input
                  placeholder="Buscar (ej. DZT-59)..."
                  aria-label="Buscar en las citas del día"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  containerClassName="pl-9 h-11 rounded-xl bg-slate-50 border-slate-200 focus-visible:ring-primary/20 transition-all"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {canManage && (
                <Button
                  onClick={() => handleNew()}
                  className="shrink-0 h-11 px-5 rounded-xl bg-linear-to-b from-primary to-primary/80 hover:from-primary/90 hover:to-primary/70 text-white font-bold shadow-md shadow-primary/20 transition-all active:scale-[0.98] group flex items-center gap-2"
                >
                  <PlusCircle className="h-5 w-5 transition-transform group-hover:rotate-90" aria-hidden />
                  <span className="hidden sm:inline">Nueva cita</span>
                  <span className="sr-only sm:hidden">Nueva cita</span>
                </Button>
              )}
            </div>
          </div>

          {!selectedDayOpen && (
            <p className="text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
              El taller no recibe citas este día (domingo, festivo o cierre del taller).
            </p>
          )}

          {dayLoading && !hasAnyInDay ? (
            <DaySkeleton />
          ) : isSearching && !hasAnyInDay ? (
            <p className="text-sm text-slate-500 py-8 text-center">Ninguna cita de este día coincide con «{search.trim()}».</p>
          ) : (
            <div className="space-y-5 pt-1">
              {(selectedDayOpen || hasAnyInDay) &&
                slotsToShow.map((group) => (
                  <SlotSection
                    key={group.slot}
                    title={slotLabel(group.slot)}
                    group={group}
                    renderEntry={renderEntry}
                    onAdd={canManage && selectedDayOpen ? () => handleNew(group.slot) : undefined}
                  />
                ))}
              {othersCount > 0 && (
                <SlotSection
                  title="Otros horarios"
                  hint="Citas fuera de las rondas del horario actual (por ejemplo, las de antes del cambio de horario)."
                  group={day.others}
                  renderEntry={renderEntry}
                />
              )}
            </div>
          )}

          {agenda.undatedServices.length > 0 && !isSearching && (
            <Card className="p-4 space-y-2 border-sky-200 bg-sky-50/40">
              <h3 className="text-sm font-bold text-slate-800">
                Órdenes agendadas sin fecha de cita ({agenda.undatedServices.length})
              </h3>
              <p className="text-[11px] text-slate-500">Están en estado Agendado pero no tienen una fecha válida; ábrelas para ponerla.</p>
              <ul className="divide-y divide-sky-100">
                {agenda.undatedServices.slice(0, UNDATED_SHOWN).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <span className="min-w-0 truncate">
                      <strong>{displayServiceFolio(s)}</strong>
                      {` · ${APPOINTMENT_KIND_LABELS[appointmentKindOf(s)]}`}
                      {typeof s.vehicleIdentifier === "string" && s.vehicleIdentifier ? ` · ${s.vehicleIdentifier}` : ""}
                    </span>
                    <Link href={`/servicios/${encodeURIComponent(s.id)}`} className="shrink-0 text-xs font-bold text-primary hover:underline">
                      Ver orden
                    </Link>
                  </li>
                ))}
              </ul>
              {agenda.undatedServices.length > UNDATED_SHOWN && (
                <p className="text-[11px] text-slate-500">y {agenda.undatedServices.length - UNDATED_SHOWN} más.</p>
              )}
            </Card>
          )}
        </div>
      </div>

      <AppointmentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        appointment={editingAppt}
        defaultDayKey={selectedDayKey}
        defaultTime={defaultTimeSlot}
        serviceTypes={serviceTypeLabels}
        returnFocusRef={openerRef}
      />
    </div>
  );
}

const AgendaWithSuspense = withSuspense(PageInner, null);
export default function AgendaPage() {
  return (
    <RequirePermission permission={["services:view", "services:create", "agenda:view"]}>
      <AgendaWithSuspense />
    </RequirePermission>
  );
}
