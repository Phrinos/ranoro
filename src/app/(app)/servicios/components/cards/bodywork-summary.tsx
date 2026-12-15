// src/app/(app)/servicios/components/cards/bodywork-summary.tsx
"use client";

import React from "react";
import { useFormContext } from "react-hook-form";
import { CalendarClock, Paintbrush } from "lucide-react";
import { getBodyworkStage } from "@/lib/bodywork";
import { formatDayKey } from "@/lib/date-mx";
import { hasPromise, promiseStatus, type PromiseLogEntry } from "@/lib/service-promise";
import { PROMISE_TONE_CLASSES, PromiseChip } from "@/components/orders/promise";
import { StageMeter } from "@/components/orders/stage-rail";
import type { StageLogEntry } from "@/lib/bodywork-order";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import type { ServiceFormValues } from "@/schemas/service-form";

/** Lo que el guardado escribe fuera del formulario (promesa y bitácoras) y la pestaña muestra. */
export interface BodyworkOrderMeta {
  status?: string | null;
  promisedDeliveryDate?: string | null;
  promiseStartedAt?: string | null;
  promisedBusinessDays?: number | null;
  promiseLog?: PromiseLogEntry[];
  stageLog?: StageLogEntry[];
  deliveryDateTime?: unknown;
}

export function pickBodyworkMeta(record: object | null | undefined): BodyworkOrderMeta {
  const r = (record ?? {}) as Record<string, unknown>;
  return {
    status: typeof r.status === "string" ? r.status : null,
    promisedDeliveryDate: typeof r.promisedDeliveryDate === "string" ? r.promisedDeliveryDate : null,
    promiseStartedAt: typeof r.promiseStartedAt === "string" ? r.promiseStartedAt : null,
    promisedBusinessDays: typeof r.promisedBusinessDays === "number" ? r.promisedBusinessDays : null,
    promiseLog: Array.isArray(r.promiseLog) ? (r.promiseLog as PromiseLogEntry[]) : [],
    stageLog: Array.isArray(r.stageLog) ? (r.stageLog as StageLogEntry[]) : [],
    deliveryDateTime: r.deliveryDateTime,
  };
}

export { PROMISE_TONE_CLASSES };

/** Cabecera del editor en una orden de carrocería: etapa actual y cuánto falta para la fecha compromiso. */
export function BodyworkHeaderSummary({ meta }: { meta: BodyworkOrderMeta }) {
  const { watch } = useFormContext<ServiceFormValues>();
  const { config } = useWorkshopConfig();
  const stageId = watch("bodyworkStage");
  const status = watch("status");
  const stage = getBodyworkStage(stageId);
  const promise = promiseStatus({ ...meta, status: meta.status ?? status }, new Date(), { closures: config.closedDates });

  return (
    <div className="grid h-full grid-cols-1 content-center items-start gap-4 sm:grid-cols-2 md:grid-cols-1">
      <div className="min-w-0 space-y-2">
        <p className="type-eyebrow flex items-center gap-1.5">
          <Paintbrush className="h-3.5 w-3.5" aria-hidden /> Etapa
        </p>
        {stage ? (
          <StageMeter stageId={stage.id} />
        ) : (
          <p className="text-sm font-semibold">{status === "Cotizacion" ? "Cotización" : "Sin iniciar"}</p>
        )}
      </div>
      <div className="min-w-0 space-y-2">
        <p className="type-eyebrow flex items-center gap-1.5">
          <CalendarClock className="h-3.5 w-3.5" aria-hidden /> Fecha compromiso
        </p>
        {hasPromise(meta) ? (
          promise ? (
            <PromiseChip status={promise} dateKey={meta.promisedDeliveryDate} />
          ) : (
            <p className="text-sm font-semibold first-letter:uppercase">{formatDayKey(meta.promisedDeliveryDate as string, "EEE d 'de' MMM")}</p>
          )
        ) : (
          <p className="text-sm text-muted-foreground">Se fija al ingresar el vehículo al taller.</p>
        )}
      </div>
    </div>
  );
}
