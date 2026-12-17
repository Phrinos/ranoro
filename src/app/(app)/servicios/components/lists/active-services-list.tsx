// src/app/(app)/servicios/components/lists/active-services-list.tsx
"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { ServiceRecord, Vehicle, User } from "@/types";
import { ServiceListCard } from "../cards/service-list-card";
import { DailyEarnings } from "../shared/daily-earnings";
import { OrdersBoard } from "./orders-board";
import { serviceService } from "@/lib/services";
import { dayQueryBounds, isActiveOnDay } from "@/lib/services/service-search.service";
import { mxDayKey, parseAnyDate } from "@/lib/date-mx";
import { AlertTriangle, LayoutList, Loader2, SquareKanban, type LucideIcon } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { serviceAbilities } from "@/lib/service-permissions";
import { cn } from "@/lib/utils";

/** Cada cuánto se revisa si ya cambió el día de CDMX (y se reintenta un listener caído). */
const DAY_CHECK_MS = 60_000;

export type ActiveOrdersView = "lista" | "tablero";

const VIEWS: { value: ActiveOrdersView; label: string; icon: LucideIcon }[] = [
  { value: "lista", label: "Lista", icon: LayoutList },
  { value: "tablero", label: "Tablero", icon: SquareKanban },
];

interface ActiveServicesListProps {
  vehicles: Vehicle[];
  personnel: User[];
  currentUser: User | null;
  onView: (service: ServiceRecord) => void;
  onShowTicket: (service: ServiceRecord) => void;
  /** Vista elegida (vive en `?vista=` de la página). */
  view: ActiveOrdersView;
  onViewChange: (view: ActiveOrdersView) => void;
}

function ViewToggle({ view, onChange }: { view: ActiveOrdersView; onChange: (view: ActiveOrdersView) => void }) {
  return (
    <div role="group" aria-label="Vista de las órdenes" className="inline-flex shrink-0 self-start rounded-md bg-muted p-1 sm:self-auto">
      {VIEWS.map(({ value, label, icon: Icon }) => {
        const active = view === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(value)}
            className={cn(
              "inline-flex h-touch items-center gap-1.5 rounded-sm px-3.5 text-sm ring-offset-background transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:h-8",
              active ? "bg-card font-semibold text-foreground shadow-sm" : "font-medium text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {label}
          </button>
        );
      })}
    </div>
  );
}

const STATUS_ORDER: Record<string, number> = {
  "En Taller": 1,
  "Agendado": 2,
  "Autorizado": 3,
  "Entregado": 4,
};

function getServiceDate(service: ServiceRecord): Date | null {
  switch (service.status) {
    case "Agendado": return parseAnyDate(service.appointmentDateTime);
    case "Autorizado": return parseAnyDate(service.depositPaidAt) ?? parseAnyDate(service.serviceDate);
    case "En Taller": return parseAnyDate(service.receptionDateTime);
    case "Entregado": return parseAnyDate(service.deliveryDateTime);
    default: return parseAnyDate(service.serviceDate);
  }
}

type ListenerKey = "active" | "delivered";

export function ActiveServicesList({
  vehicles,
  personnel,
  currentUser,
  onView,
  onShowTicket,
  view,
  onViewChange,
}: ActiveServicesListProps) {
  const router = useRouter();
  const { viewProfits: showProfit, viewRevenue: showRevenue } = serviceAbilities(usePermissions(), currentUser?.role);
  const [dayKey, setDayKey] = useState(() => mxDayKey());
  const [activeData, setActiveData] = useState<ServiceRecord[]>([]);
  const [todayDelivered, setTodayDelivered] = useState<ServiceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [listenFailed, setListenFailed] = useState(false);
  const [listenAttempt, setListenAttempt] = useState(0);
  const failures = useRef<Record<ListenerKey, boolean>>({ active: false, delivered: false });

  // SRV-29: un listener caído (p. ej. permission-denied al refrescar el token) no borra lo que ya se ve.
  const markListener = useCallback((key: ListenerKey, failed: boolean) => {
    failures.current[key] = failed;
    setListenFailed(failures.current.active || failures.current.delivered);
  }, []);

  const retryListeners = useCallback(() => setListenAttempt((n) => n + 1), []);

  useEffect(() => {
    const check = () => {
      setDayKey(mxDayKey());
      if (failures.current.active || failures.current.delivered) retryListeners();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") check();
    };
    const timer = window.setInterval(check, DAY_CHECK_MS);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [retryListeners]);

  useEffect(() => {
    return serviceService.onActiveServicesUpdate(
      (data) => {
        setActiveData(data);
        setIsLoading(false);
        markListener("active", false);
      },
      (error) => {
        console.error("Error al escuchar las órdenes activas:", error);
        setIsLoading(false);
        markListener("active", true);
      }
    );
  }, [listenAttempt, markListener]);

  useEffect(() => {
    const { startIso, endIso } = dayQueryBounds(dayKey);
    return serviceService.onHistoricalServicesUpdate(
      startIso,
      endIso,
      (data) => {
        setTodayDelivered(data.filter((s) => s.status === "Entregado"));
        markListener("delivered", false);
      },
      "deliveryDateTime",
      () => markListener("delivered", true)
    );
  }, [dayKey, listenAttempt, markListener]);

  const allServices = useMemo(
    () => [...activeData, ...todayDelivered],
    [activeData, todayDelivered]
  );

  const sorted = useMemo(() => {
    return allServices
      .filter((s) => isActiveOnDay(s, dayKey))
      .sort((a, b) => {
        const pa = (a.status ? STATUS_ORDER[a.status] : undefined) ?? 9;
        const pb = (b.status ? STATUS_ORDER[b.status] : undefined) ?? 9;
        if (pa !== pb) return pa - pb;
        const da = getServiceDate(a);
        const db2 = getServiceDate(b);
        if (da && db2) return db2.getTime() - da.getTime();
        return 0;
      });
  }, [allServices, dayKey]);

  const handleEdit = useCallback(
    (serviceId: string) => router.push(`/servicios/${serviceId}`),
    [router]
  );

  if (isLoading) {
    return (
      <div className="flex justify-center py-16" role="status" aria-label="Cargando órdenes del día">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const hasData = allServices.length > 0;

  return (
    <div className="space-y-6">
      <DailyEarnings services={allServices} showProfit={showProfit} showRevenue={showRevenue} />
      <section aria-labelledby="active-orders-title" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-1">
            <h2 id="active-orders-title" className="text-2xl font-bold tracking-tight text-foreground">
              Órdenes del día
            </h2>
            <p className="text-sm text-muted-foreground">
              En taller, agendadas para hoy, autorizadas (esperando pintura y piezas) y entregadas hoy.
            </p>
          </div>
          <ViewToggle view={view} onChange={onViewChange} />
        </div>
        {listenFailed && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
            role="status"
          >
            <span className="flex min-w-0 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                {hasData
                  ? "No se pudo actualizar la lista; se muestran los últimos datos."
                  : "No se pudo cargar la lista de órdenes."}{" "}
                Se reintentará en un momento.
              </span>
            </span>
            <Button type="button" size="sm" variant="outline" onClick={retryListeners}>
              Reintentar
            </Button>
          </div>
        )}
        {sorted.length > 0 ? (
          view === "tablero" ? (
            <OrdersBoard services={sorted} vehicles={vehicles} personnel={personnel} />
          ) : (
            <div className="space-y-3">
              {sorted.map((s) => (
                <ServiceListCard
                  key={s.id}
                  service={s}
                  vehicle={vehicles.find((v) => v.id === s.vehicleId)}
                  personnel={personnel}
                  currentUser={currentUser}
                  onEdit={() => handleEdit(s.id)}
                  onView={() => onView(s)}
                  onShowTicket={() => onShowTicket(s)}
                />
              ))}
            </div>
          )
        ) : (
          !(listenFailed && !hasData) && (
            <p className="rounded-lg border border-dashed border-border-strong py-10 text-center text-sm text-muted-foreground">
              No hay servicios activos para hoy.
            </p>
          )
        )}
      </section>
    </div>
  );
}
