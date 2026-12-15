// src/app/(app)/servicios/components/lists/orders-board.tsx
"use client";

// Tablero por etapa de las órdenes del día. Solo presentación: recibe la misma lista que pinta la vista de lista
// (ActiveServicesList) y la reparte en columnas; cada orden cae en exactamente una.
import React, { useMemo } from "react";
import Link from "next/link";
import { CalendarClock, Wrench } from "lucide-react";
import type { ServiceRecord, User, Vehicle } from "@/types";
import { cn, formatCurrency } from "@/lib/utils";
import {
  BODYWORK_STAGES,
  getBodyworkStage,
  legacyStageFor,
  serviceLineOf,
  stageNumber,
  type BodyworkStageId,
} from "@/lib/bodywork";
import { BODYWORK_PHASE_LABELS, bodyworkPhase } from "@/lib/bodywork-flow";
import { serviceMetrics } from "@/lib/finance-metrics";
import { displayServiceFolio } from "@/lib/service-folio";
import { formatMx, parseAnyDate } from "@/lib/date-mx";
import { StageMeter } from "@/components/orders/stage-rail";
import { OrderPromiseChip, orderVehicleLabel } from "../cards/service-list-card";

type ColumnKind = "pre-intake" | "stage" | "mechanical" | "delivered" | "other";

interface BoardColumn {
  id: string;
  kind: ColumnKind;
  title: string;
  /** Número de la etapa (1..10) en las columnas de carrocería. */
  number?: number;
  services: ServiceRecord[];
}

/** Etapa de una orden de carrocería en el taller: la guardada, la equivalente de una orden vieja o la primera. */
function boardStageOf(service: ServiceRecord): BodyworkStageId {
  return (
    getBodyworkStage(service.bodyworkStage)?.id ??
    legacyStageFor(service.status, service.subStatus) ??
    BODYWORK_STAGES[0].id
  );
}

function buildColumns(services: ServiceRecord[]): BoardColumn[] {
  const preIntake: ServiceRecord[] = [];
  const byStage: ServiceRecord[][] = BODYWORK_STAGES.map(() => []);
  const mechanical: ServiceRecord[] = [];
  const delivered: ServiceRecord[] = [];
  const other: ServiceRecord[] = [];

  for (const service of services) {
    if (service.status === "Agendado" || service.status === "Autorizado") {
      preIntake.push(service);
    } else if (service.status === "En Taller") {
      if (serviceLineOf(service) === "bodywork") byStage[stageNumber(boardStageOf(service)) - 1].push(service);
      else mechanical.push(service);
    } else if (service.status === "Entregado") {
      delivered.push(service);
    } else {
      other.push(service);
    }
  }

  return [
    { id: "pre-intake", kind: "pre-intake", title: "Por ingresar", services: preIntake },
    ...BODYWORK_STAGES.map(
      (stage, index): BoardColumn => ({
        id: `stage-${stage.id}`,
        kind: "stage",
        title: stage.label,
        number: index + 1,
        services: byStage[index],
      })
    ),
    ...(mechanical.length > 0
      ? [{ id: "mechanical", kind: "mechanical" as const, title: "Mecánica", services: mechanical }]
      : []),
    { id: "delivered", kind: "delivered", title: "Entregadas hoy", services: delivered },
    ...(other.length > 0 ? [{ id: "other", kind: "other" as const, title: "Otras", services: other }] : []),
  ];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function BoardCard({
  service,
  vehicle,
  personnel,
  kind,
}: {
  service: ServiceRecord;
  vehicle?: Vehicle;
  personnel: User[];
  kind: ColumnKind;
}) {
  const isBodywork = serviceLineOf(service) === "bodywork";
  const items = service.serviceItems?.length ?? 0;
  const technicianName = personnel.find((u) => u.id === service.technicianId)?.name || service.technicianName;
  const total = serviceMetrics(service).revenue;
  const appointment = kind === "pre-intake" ? parseAnyDate(service.appointmentDateTime) : null;
  const phase = kind === "pre-intake" && isBodywork ? bodyworkPhase(service) : null;

  return (
    <Link
      href={`/servicios/${service.id}`}
      className="block rounded-lg border bg-card p-3 text-sm ring-offset-background transition-colors hover:border-border-strong focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <div className="flex items-baseline justify-between gap-2 text-xs text-subtle-foreground">
        <span className="font-semibold tabular-nums text-muted-foreground">{displayServiceFolio(service)}</span>
        <span className="shrink-0 tabular-nums">
          {isBodywork ? plural(items, "pieza", "piezas") : plural(items, "trabajo", "trabajos")}
        </span>
      </div>
      <p className="mt-1 line-clamp-2 font-semibold leading-snug text-foreground">{orderVehicleLabel(service, vehicle)}</p>
      <p className="truncate text-muted-foreground">
        {vehicle?.ownerName || service.customerName || "Cliente no registrado"}
      </p>

      {kind === "pre-intake" && (
        <div className="mt-2 flex flex-col gap-1">
          <span className="inline-flex w-fit max-w-full rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium leading-tight text-muted-foreground">
            {phase ? BODYWORK_PHASE_LABELS[phase] : "Cita"}
          </span>
          {appointment && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="inline-block tabular-nums first-letter:uppercase">
                {formatMx(appointment, "EEE d MMM · HH:mm")}
              </span>
            </span>
          )}
        </div>
      )}

      {kind === "stage" && <StageMeter stageId={boardStageOf(service)} showLabel={false} className="mt-3" />}
      {/* En la columna angosta el chip ocupa dos renglones: esquinas de 6 px en vez de píldora. */}
      {isBodywork && <OrderPromiseChip service={service} className="mt-2 rounded-md" />}

      <div className="mt-3 flex items-end justify-between gap-2 border-t border-border pt-2">
        {technicianName ? (
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">{technicianName}</span>
          </span>
        ) : (
          <span className="flex items-center gap-1 text-xs font-medium text-warning">
            <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Sin técnico
          </span>
        )}
        <span className="type-figure shrink-0 text-base text-foreground">{formatCurrency(total)}</span>
      </div>
    </Link>
  );
}

interface OrdersBoardProps {
  services: ServiceRecord[];
  vehicles: Vehicle[];
  personnel: User[];
}

export function OrdersBoard({ services, vehicles, personnel }: OrdersBoardProps) {
  const columns = useMemo(() => buildColumns(services), [services]);

  // w-0 + min-w-full: el ancho del tablero no empuja a los contenedores de la página. `relative`: los textos sr-only de
  // las columnas lejanas se recortan aquí y no estiran el documento.
  return (
    <div
      role="region"
      aria-label="Tablero de órdenes por etapa"
      tabIndex={0}
      className="relative w-0 min-w-full snap-x overflow-x-auto rounded-lg pb-3 ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <div className="flex gap-3">
        {columns.map((column) => {
          const count = column.services.length;
          const titleId = `orders-board-${column.id}`;
          return (
            <section
              key={column.id}
              aria-labelledby={titleId}
              className="flex w-[82vw] shrink-0 snap-start flex-col rounded-lg bg-muted sm:w-[17rem]"
            >
              <h3
                id={titleId}
                className="flex items-center justify-between gap-2 px-3 pb-2 pt-3 text-sm font-semibold text-foreground"
              >
                <span className="min-w-0 truncate">
                  {column.number !== undefined && (
                    <span className="tabular-nums text-subtle-foreground">{column.number} · </span>
                  )}
                  {column.title}
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                    count > 0 ? "border-border-strong bg-card text-foreground" : "border-border text-subtle-foreground"
                  )}
                >
                  <span className="sr-only">: </span>
                  {count}
                  <span className="sr-only"> {count === 1 ? "orden" : "órdenes"}</span>
                </span>
              </h3>
              {count > 0 ? (
                <ol className="flex flex-col gap-2 px-2 pb-2">
                  {column.services.map((service) => (
                    <li key={service.id}>
                      <BoardCard
                        service={service}
                        vehicle={vehicles.find((v) => v.id === service.vehicleId)}
                        personnel={personnel}
                        kind={column.kind}
                      />
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="px-3 pb-6 pt-4 text-center text-sm text-subtle-foreground">Sin órdenes</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
