// src/app/(app)/servicios/components/cards/service-list-card.tsx
"use client";

import React, { useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRouter } from "next/navigation";
import type { ServiceRecord, Vehicle, User, Payment, PaymentMethod } from "@/types";
import { format, isValid } from "date-fns";
import { es } from "date-fns/locale";
import { parseDate } from "@/lib/forms";
import { formatCurrency, getStatusInfo, getPaymentMethodVariant, cn } from "@/lib/utils";
import {
  User as UserIcon,
  Wrench,
  Edit,
  Printer,
  Wallet,
  CreditCard,
  Landmark,
  TrendingUp,
  CheckCircle2,
  Clock,
  Link2,
  Phone,
  CalendarClock,
  AlertTriangle,
} from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { serviceMetrics } from "@/lib/finance-metrics";
import { displayServiceFolio } from "@/lib/service-folio";
import { serviceAbilities } from "@/lib/service-permissions";
import { BODYWORK_STAGES, serviceLineOf, stageNumber } from "@/lib/bodywork";
import { BODYWORK_PHASE_LABELS, balancePaymentsOf, bodyworkPhase } from "@/lib/bodywork-flow";
import { promiseStatus, type PromiseTone } from "@/lib/service-promise";
import { formatDayKey } from "@/lib/date-mx";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import { PROMISE_TONE_CLASSES } from "./bodywork-summary";

export interface ServiceListCardProps {
  service: ServiceRecord;
  vehicle?: Vehicle;
  personnel?: User[];
  currentUser?: User | null;
  onEdit?: () => void;
  onView?: () => void;
  onShowTicket?: () => void;
}

const PAYMENT_ICON: Record<string, React.ElementType> = {
  Efectivo: Wallet,
  Tarjeta: CreditCard,
  "Tarjeta 3 MSI": CreditCard,
  "Tarjeta 6 MSI": CreditCard,
  Transferencia: Landmark,
  "Transferencia/Contadora": Landmark,
};

const PRE_INTAKE_STATUSES: ReadonlySet<string> = new Set(["Cotizacion", "Agendado", "Autorizado"]);

const PROMISE_TONE_ICON: Record<PromiseTone, React.ElementType> = {
  "on-track": CalendarClock,
  "due-soon": CalendarClock,
  today: CalendarClock,
  late: AlertTriangle,
  "delivered-on-time": CheckCircle2,
  "delivered-late": AlertTriangle,
};

function ServicePromiseChip({ service }: { service: ServiceRecord }) {
  const { config } = useWorkshopConfig();
  const promise = promiseStatus(service, new Date(), { closures: config.closedDates });
  if (!promise || !service.promisedDeliveryDate) return null;
  const ToneIcon = PROMISE_TONE_ICON[promise.tone];
  const day = formatDayKey(service.promisedDeliveryDate, "d MMM");
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full items-start gap-1 rounded-xl border px-2 py-0.5 text-[10px] font-semibold leading-tight",
        PROMISE_TONE_CLASSES[promise.tone]
      )}
      title={`Fecha compromiso: ${formatDayKey(service.promisedDeliveryDate, "EEEE d 'de' MMMM")}`}
    >
      <ToneIcon className="mt-px h-3 w-3 shrink-0" aria-hidden />
      <span>
        Entrega {day} · {promise.label}
      </span>
    </span>
  );
}

function BodyworkStageProgress({ stage }: { stage: number }) {
  return (
    <div
      role="progressbar"
      aria-label="Avance de la orden"
      aria-valuemin={0}
      aria-valuemax={BODYWORK_STAGES.length}
      aria-valuenow={stage}
      aria-valuetext={`Etapa ${stage} de ${BODYWORK_STAGES.length}`}
      className="flex w-full max-w-[160px] gap-0.5"
    >
      {BODYWORK_STAGES.map((s, index) => (
        <span
          key={s.id}
          className={cn("h-1 flex-1 rounded-full", index < stage ? "bg-primary" : "bg-muted")}
        />
      ))}
    </div>
  );
}

export function ServiceListCard({
  service,
  vehicle,
  personnel = [],
  currentUser,
  onEdit,
  onView,
  onShowTicket,
}: ServiceListCardProps) {
  const router = useRouter();
  const userPermissions = usePermissions();
  const abilities = serviceAbilities(userPermissions, currentUser?.role);
  const isBodywork = serviceLineOf(service) === "bodywork";
  const { color, icon: StatusIcon, label } = getStatusInfo(
    service.status,
    service.status === "Agendado" ? service.appointmentStatus ?? service.subStatus : service.subStatus,
    isBodywork ? service.bodyworkStage : null
  );
  const stage = isBodywork && service.status === "En Taller" ? stageNumber(service.bodyworkStage) : 0;
  // Carrocería antes del ingreso: en qué paso del camino va (valoración, anticipo, materiales, ingreso propuesto).
  const phase = PRE_INTAKE_STATUSES.has(String(service.status)) ? bodyworkPhase(service) : null;

  const technician = useMemo(
    () => personnel.find((u) => u.id === service.technicianId),
    [personnel, service.technicianId]
  );

  const displayDate =
    service.appointmentDateTime ||
    service.receptionDateTime ||
    service.deliveryDateTime ||
    service.serviceDate;
  const parsedDate = displayDate ? parseDate(displayDate) : null;

  // Misma fuente que Finanzas: total de la orden y utilidad sin IVA (D25).
  const totals = useMemo(() => {
    const m = serviceMetrics(service);
    return { totalCost: m.revenue, profit: m.profit };
  }, [service]);

  const primaryPayment: Payment | undefined = useMemo(() => {
    if (service.payments && service.payments.length > 0) {
      if (service.payments.length === 1) return service.payments[0];
      return service.payments.reduce((prev, cur) =>
        (prev.amount ?? 0) > (cur.amount ?? 0) ? prev : cur
      );
    }
    if (service.paymentMethod) {
      return { method: service.paymentMethod as PaymentMethod, amount: totals.totalCost };
    }
    return undefined;
  }, [service, totals.totalCost]);

  const isCobrado = service.status === "Entregado";
  // Por cobrar: el vehículo ya está en el taller y aún no hay cobro (SRV-41); ni cotizaciones ni citas. El anticipo no
  // cuenta como cobro: el saldo se cobra al entregar.
  const isPorCobrar = service.status === "En Taller" && balancePaymentsOf(service.payments).length === 0;

  const handleEdit = () => {
    if (onEdit) return onEdit();
    router.push(`/servicios/${service.id}`);
  };

  return (
    <Card
      className={cn(
        "shadow-xs overflow-hidden border transition-shadow hover:shadow-md",
        service.status === "Cancelado" ? "bg-muted/60 opacity-80" : "bg-card"
      )}
    >
      <CardContent className="p-0">
        <div className="flex flex-col md:flex-row text-sm divide-y md:divide-y-0 md:divide-x divide-border">

          {/* ── BLOQUE 1: Fecha / Hora / Folio ─────────────────────── */}
          <div className="p-4 flex flex-col justify-center items-center text-center w-full md:w-30 shrink-0 bg-muted/20">
            <p className="text-muted-foreground text-[11px] font-medium uppercase tracking-wider">
              {parsedDate && isValid(parsedDate)
                ? format(parsedDate, "HH:mm 'hrs'", { locale: es })
                : "—"}
            </p>
            <p className="font-bold text-lg text-foreground leading-tight mt-0.5">
              {parsedDate && isValid(parsedDate) ? format(parsedDate, "dd MMM", { locale: es }) : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {parsedDate && isValid(parsedDate) ? format(parsedDate, "yyyy") : ""}
            </p>
            <p className="text-[10px] text-muted-foreground/70 mt-1 font-mono">
              #{displayServiceFolio(service)}
            </p>
          </div>

          {/* ── BLOQUE 2: Vehículo / Propietario ─────────────────── */}
          <div className="p-4 flex flex-col justify-center flex-2 min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-base text-foreground leading-tight truncate">
                {vehicle?.ownerName || service.customerName || "Cliente no registrado"}
              </span>
              {service.customerPhone && (
                <span className="text-xs text-muted-foreground flex items-center gap-0.5 shrink-0">
                  <Phone className="h-3 w-3" />
                  {service.customerPhone}
                </span>
              )}
            </div>
            <p className="font-bold text-xl text-foreground leading-tight tracking-tight">
              {vehicle
                ? `${vehicle.licensePlate} — ${vehicle.make} ${vehicle.model}${vehicle.year ? ` ${vehicle.year}` : ""}`
                : service.vehicleIdentifier || "—"}
            </p>
            {service.notes && (
              <p className="text-[11px] text-muted-foreground line-clamp-1">{service.notes}</p>
            )}
          </div>

          {/* ── BLOQUE 3: Trabajos + Asesor ───────────────────────── */}
          <div className="p-4 flex flex-col justify-center flex-2 min-w-0 space-y-2">
            <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">
              Trabajos
            </span>
            {service.serviceItems && service.serviceItems.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {service.serviceItems.slice(0, 4).map((item, i) => (
                  <span
                    key={i}
                    className="inline-block text-[10px] bg-muted px-2 py-0.5 rounded-full text-foreground/90 font-medium border border-border/50 truncate max-w-[150px]"
                    title={item.name}
                  >
                    {item.itemName || item.name}
                  </span>
                ))}
                {service.serviceItems.length > 4 && (
                  <span className="inline-block text-[10px] bg-muted px-2 py-0.5 rounded-full text-muted-foreground border border-border/50">
                    +{service.serviceItems.length - 4}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-xs text-muted-foreground italic">Sin trabajos asignados</span>
            )}

            <div className="mt-auto pt-2 border-t border-border/30">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <UserIcon className="h-3 w-3 shrink-0" />
                <span className="font-medium truncate">
                  {service.serviceAdvisorName || "Sin asesor"}
                </span>
              </p>
            </div>
          </div>

          {/* ── BLOQUE 4: Estado / Técnico / Cobro ───────────────── */}
          <div className="p-4 flex flex-col justify-center flex-[1.5] min-w-0 space-y-2 bg-muted/5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={color} className="w-fit text-[11px]">
                <StatusIcon className="mr-1 h-3.5 w-3.5" aria-hidden />
                {stage > 0 && (
                  <>
                    <span className="sr-only">Etapa {stage} de {BODYWORK_STAGES.length}:</span>
                    <span className="mr-1 tabular-nums" aria-hidden>{stage}/{BODYWORK_STAGES.length} ·</span>
                  </>
                )}
                {label}
              </Badge>
            </div>
            {stage > 0 && <BodyworkStageProgress stage={stage} />}
            {phase && (
              <span className="inline-flex w-fit max-w-full rounded-xl border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-semibold leading-tight text-foreground/80">
                {BODYWORK_PHASE_LABELS[phase]}
              </span>
            )}
            {isBodywork && <ServicePromiseChip service={service} />}

            {technician || service.technicianName ? (
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Wrench className="h-3 w-3 shrink-0" />
                <span className="font-medium truncate">
                  {technician?.name || service.technicianName}
                </span>
              </p>
            ) : (
              <p className="text-[11px] text-orange-500/90 flex items-center gap-1.5">
                <Wrench className="h-3 w-3 shrink-0" />
                <span>Sin técnico</span>
              </p>
            )}

            <div className="mt-auto">
              {isCobrado ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-green-700 bg-green-100 border border-green-300 px-2 py-0.5 rounded-full">
                  <CheckCircle2 className="h-3 w-3" /> Cobrado
                </span>
              ) : isPorCobrar ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full">
                  <Clock className="h-3 w-3" /> Por cobrar
                </span>
              ) : null}
            </div>
          </div>

          {/* ── BLOQUE 5: Total / Ganancia / Método pago ─────────── */}
          <div className="p-4 flex flex-col justify-center items-end text-right w-full md:w-36 shrink-0 space-y-1.5">
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Total</p>
              <p className="font-bold text-xl md:text-2xl text-primary leading-tight">
                {formatCurrency(totals.totalCost)}
              </p>
            </div>
            {abilities.viewProfits && (
              <p
                className="text-xs text-green-600 flex items-center gap-1 justify-end font-semibold"
                title="Utilidad sin IVA: ingreso sin IVA − insumos − comisión"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                <span className="sr-only">Utilidad (sin IVA):</span>
                {formatCurrency(totals.profit)}
              </p>
            )}
            {primaryPayment && (
              <Badge
                variant={getPaymentMethodVariant(primaryPayment.method)}
                className="text-[10px]"
              >
                {React.createElement(PAYMENT_ICON[primaryPayment.method] ?? Wallet, {
                  className: "h-3 w-3 mr-1",
                })}
                {primaryPayment.method}
              </Badge>
            )}
          </div>

          {/* ── BLOQUE 6: Acciones ───────────────────────────────── */}
          <div className="p-3 flex flex-row md:flex-col justify-center items-center gap-1 w-full md:w-14 shrink-0 bg-muted/10">
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={onView}
              title="Compartir enlace"
            >
              <Link2 className="h-4 w-4" />
            </Button>
            {abilities.edit && (
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                onClick={handleEdit}
                title="Editar"
              >
                <Edit className="h-4 w-4" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              title="Imprimir ticket"
              onClick={onShowTicket}
            >
              <Printer className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
