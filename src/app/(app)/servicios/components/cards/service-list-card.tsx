// src/app/(app)/servicios/components/cards/service-list-card.tsx
"use client";

import React, { useMemo } from "react";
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
} from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { serviceMetrics } from "@/lib/finance-metrics";
import { displayServiceFolio } from "@/lib/service-folio";
import { serviceAbilities } from "@/lib/service-permissions";
import { BODYWORK_STAGES, serviceLineOf, stageNumber } from "@/lib/bodywork";
import { BODYWORK_PHASE_LABELS, balancePaymentsOf, bodyworkPhase } from "@/lib/bodywork-flow";
import { promiseStatus } from "@/lib/service-promise";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import { StageMeter } from "@/components/orders/stage-rail";
import { PromiseChip } from "@/components/orders/promise";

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

/** «PLACA — Marca Modelo Año» (la lista y el tablero lo escriben igual). */
export function orderVehicleLabel(service: ServiceRecord, vehicle?: Vehicle): string {
  return vehicle
    ? `${vehicle.licensePlate} — ${vehicle.make} ${vehicle.model}${vehicle.year ? ` ${vehicle.year}` : ""}`
    : service.vehicleIdentifier || "—";
}

/** Chip de la fecha compromiso con los cierres del taller; nada si la orden no tiene promesa. */
export function OrderPromiseChip({ service, className }: { service: ServiceRecord; className?: string }) {
  const { config } = useWorkshopConfig();
  const promise = promiseStatus(service, new Date(), { closures: config.closedDates });
  if (!promise || !service.promisedDeliveryDate) return null;
  return <PromiseChip status={promise} dateKey={service.promisedDeliveryDate} className={className} />;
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

  // La fecha que corresponde a la fase: una orden entregada o en taller no muestra una cita que quedó atrás o que nunca
  // ocurrió (la cita propuesta puede ser posterior al ingreso real).
  const phaseDate =
    service.status === "Entregado"
      ? service.deliveryDateTime
      : service.status === "En Taller"
        ? service.receptionDateTime
        : service.status === "Agendado" || service.status === "Autorizado"
          ? service.appointmentDateTime
          : String(service.status) === "Cotizacion"
            ? service.serviceDate
            : null;
  const displayDate =
    phaseDate ||
    service.appointmentDateTime ||
    service.receptionDateTime ||
    service.deliveryDateTime ||
    service.serviceDate;
  const parsedDate = displayDate ? parseDate(displayDate) : null;
  const shownDate = parsedDate && isValid(parsedDate) ? parsedDate : null;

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

  const iconButton = "size-touch text-muted-foreground hover:text-foreground md:size-control lg:size-9";

  return (
    <article
      className={cn(
        "rounded-lg border text-sm transition-colors hover:border-border-strong",
        service.status === "Cancelado" ? "bg-muted" : "bg-card"
      )}
    >
      <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-2 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(8.5rem,auto)_auto] lg:gap-6">
        {/* Folio, fecha, vehículo y cliente */}
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-subtle-foreground">
            <span className="font-semibold tabular-nums text-muted-foreground">{displayServiceFolio(service)}</span>
            {shownDate && (
              <>
                <span aria-hidden>·</span>
                <span className="tabular-nums">{format(shownDate, "dd MMM yyyy · HH:mm", { locale: es })}</span>
              </>
            )}
          </p>
          <p className="text-base font-bold leading-snug text-foreground sm:text-lg">
            {orderVehicleLabel(service, vehicle)}
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground">
            <span className="min-w-0 truncate">
              {vehicle?.ownerName || service.customerName || "Cliente no registrado"}
            </span>
            {service.customerPhone && (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs tabular-nums">
                <Phone className="h-3 w-3" aria-hidden />
                {service.customerPhone}
              </span>
            )}
          </p>
          {service.notes && <p className="line-clamp-1 text-xs text-subtle-foreground">{service.notes}</p>}
        </div>

        {/* Trabajos y asesor */}
        <div className="min-w-0 space-y-2">
          <p className="type-eyebrow">Trabajos</p>
          {service.serviceItems && service.serviceItems.length > 0 ? (
            <ul className="flex flex-wrap gap-1">
              {service.serviceItems.slice(0, 4).map((item, i) => (
                <li
                  key={i}
                  className="max-w-[11rem] truncate rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-foreground"
                  title={item.name}
                >
                  {item.itemName || item.name}
                </li>
              ))}
              {service.serviceItems.length > 4 && (
                <li className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                  +{service.serviceItems.length - 4}
                </li>
              )}
            </ul>
          ) : (
            <p className="text-xs text-subtle-foreground">Sin trabajos asignados</p>
          )}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <UserIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">{service.serviceAdvisorName || "Sin asesor"}</span>
          </p>
        </div>

        {/* Estado, etapa, promesa, técnico y cobro */}
        <div className="flex min-w-0 flex-col items-start gap-2">
          <Badge variant={color} className="w-fit">
            <StatusIcon className="mr-1 h-3.5 w-3.5" aria-hidden />
            {stage > 0 && (
              <>
                <span className="sr-only">Etapa {stage} de {BODYWORK_STAGES.length}:</span>
                <span className="mr-1 tabular-nums" aria-hidden>{stage}/{BODYWORK_STAGES.length} ·</span>
              </>
            )}
            {label}
          </Badge>
          {stage > 0 && <StageMeter stageId={service.bodyworkStage} showLabel={false} className="w-full max-w-[11rem]" />}
          {phase && (
            <span className="inline-flex w-fit max-w-full rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium leading-tight text-muted-foreground">
              {BODYWORK_PHASE_LABELS[phase]}
            </span>
          )}
          {isBodywork && <OrderPromiseChip service={service} />}

          {technician || service.technicianName ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">{technician?.name || service.technicianName}</span>
            </p>
          ) : (
            <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
              <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Sin técnico</span>
            </p>
          )}

          {isCobrado ? (
            <Badge variant="success" className="w-fit gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Cobrado
            </Badge>
          ) : isPorCobrar ? (
            <Badge variant="waiting" className="w-fit gap-1">
              <Clock className="h-3.5 w-3.5" aria-hidden /> Por cobrar
            </Badge>
          ) : null}
        </div>

        {/* Total y acciones: una fila en móvil, dos columnas en escritorio */}
        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-3 md:border-t-0 md:pt-0 lg:contents">
          <div className="flex min-w-0 flex-col gap-1 lg:items-end lg:text-right">
            <p className="type-eyebrow">Total</p>
            <p className="type-figure text-2xl text-foreground">{formatCurrency(totals.totalCost)}</p>
            {abilities.viewProfits && (
              <p
                className="flex items-center gap-1 text-xs font-semibold tabular-nums text-success lg:justify-end"
                title="Utilidad sin IVA: ingreso sin IVA − insumos − comisión"
              >
                <TrendingUp className="h-3.5 w-3.5" aria-hidden />
                <span className="sr-only">Utilidad (sin IVA):</span>
                {formatCurrency(totals.profit)}
              </p>
            )}
            {primaryPayment && (
              <Badge variant={getPaymentMethodVariant(primaryPayment.method)} className="w-fit gap-1">
                {React.createElement(PAYMENT_ICON[primaryPayment.method] ?? Wallet, {
                  className: "h-3.5 w-3.5",
                  "aria-hidden": true,
                })}
                {primaryPayment.method}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1 lg:flex-col lg:justify-center lg:gap-0.5 lg:border-l lg:border-border lg:pl-3">
            <Button
              variant="ghost"
              size="icon"
              className={iconButton}
              onClick={onView}
              title="Compartir enlace"
              aria-label="Compartir enlace"
            >
              <Link2 className="h-4 w-4" aria-hidden />
            </Button>
            {abilities.edit && (
              <Button
                variant="ghost"
                size="icon"
                className={iconButton}
                onClick={handleEdit}
                title="Editar"
                aria-label="Editar"
              >
                <Edit className="h-4 w-4" aria-hidden />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className={iconButton}
              title="Imprimir ticket"
              aria-label="Imprimir ticket"
              onClick={onShowTicket}
            >
              <Printer className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
