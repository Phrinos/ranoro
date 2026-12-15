// src/app/(app)/servicios/components/lists/active-services-list.tsx
"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { ServiceRecord, Vehicle, User } from "@/types";
import { ServiceListCard } from "../cards/service-list-card";
import { DailyEarnings } from "../shared/daily-earnings";
import { serviceService } from "@/lib/services";
import { dayQueryBounds, isActiveOnDay } from "@/lib/services/service-search.service";
import { mxDayKey, parseAnyDate } from "@/lib/date-mx";
import { Loader2 } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { serviceAbilities } from "@/lib/service-permissions";

/** Cada cuánto se revisa si ya cambió el día de CDMX (y se reintenta un listener caído). */
const DAY_CHECK_MS = 60_000;

interface ActiveServicesListProps {
  vehicles: Vehicle[];
  personnel: User[];
  currentUser: User | null;
  onView: (service: ServiceRecord) => void;
  onShowTicket: (service: ServiceRecord) => void;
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
}: ActiveServicesListProps) {
  const router = useRouter();
  const showProfit = serviceAbilities(usePermissions(), currentUser?.role).viewProfits;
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
        const pa = STATUS_ORDER[a.status] ?? 9;
        const pb = STATUS_ORDER[b.status] ?? 9;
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
    <>
      <DailyEarnings services={allServices} showProfit={showProfit} />
      <Card>
        <CardHeader>
          <CardTitle>Servicios Activos del Día</CardTitle>
          <CardDescription>En taller, agendados para hoy, autorizados (esperando pintura y piezas) y entregados hoy.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {listenFailed && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
              <span>
                {hasData
                  ? "No se pudo actualizar la lista; se muestran los últimos datos."
                  : "No se pudo cargar la lista de órdenes."}{" "}
                Se reintentará en un momento.
              </span>
              <Button type="button" size="sm" variant="outline" onClick={retryListeners} className="bg-background">
                Reintentar
              </Button>
            </div>
          )}
          {sorted.length > 0 ? (
            sorted.map((s) => (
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
            ))
          ) : (
            !(listenFailed && !hasData) && (
              <p className="text-center text-muted-foreground py-10">
                No hay servicios activos para hoy.
              </p>
            )
          )}
        </CardContent>
      </Card>
    </>
  );
}
