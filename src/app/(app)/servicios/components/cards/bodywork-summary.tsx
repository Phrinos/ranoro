// src/app/(app)/servicios/components/cards/bodywork-summary.tsx
"use client";

import React from "react";
import { useFormContext } from "react-hook-form";
import { CalendarClock, Paintbrush } from "lucide-react";
import { cn } from "@/lib/utils";
import { BODYWORK_STAGES, getBodyworkStage, stageNumber } from "@/lib/bodywork";
import { formatDayKey } from "@/lib/date-mx";
import { hasPromise, promiseStatus, type PromiseLogEntry, type PromiseTone } from "@/lib/service-promise";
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

export const PROMISE_TONE_CLASSES: Record<PromiseTone, string> = {
  "on-track": "bg-emerald-50 text-emerald-800 border-emerald-200",
  "due-soon": "bg-amber-50 text-amber-900 border-amber-300",
  today: "bg-amber-100 text-amber-900 border-amber-400",
  late: "bg-red-50 text-red-800 border-red-300",
  "delivered-on-time": "bg-emerald-50 text-emerald-800 border-emerald-200",
  "delivered-late": "bg-red-50 text-red-800 border-red-200",
};

/** Cabecera del editor en una orden de carrocería: etapa actual y cuánto falta para la fecha compromiso. */
export function BodyworkHeaderSummary({ meta }: { meta: BodyworkOrderMeta }) {
  const { watch } = useFormContext<ServiceFormValues>();
  const { config } = useWorkshopConfig();
  const stageId = watch("bodyworkStage");
  const status = watch("status");
  const stage = getBodyworkStage(stageId);
  const promise = promiseStatus({ ...meta, status: meta.status ?? status }, new Date(), { closures: config.closedDates });

  return (
    <div className="flex flex-col h-full justify-center gap-3">
      <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Carrocería y pintura</span>
      <div className="grid grid-cols-2 gap-4 items-start">
        <div className="space-y-1">
          <span className="flex items-center gap-1 text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">
            <Paintbrush className="h-3 w-3" aria-hidden /> Etapa
          </span>
          <p className="text-sm font-bold">
            {stage ? `${stageNumber(stage.id)}/${BODYWORK_STAGES.length} · ${stage.label}` : status === "Cotizacion" ? "Cotización" : "Sin iniciar"}
          </p>
        </div>
        <div className="space-y-1">
          <span className="flex items-center gap-1 text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">
            <CalendarClock className="h-3 w-3" aria-hidden /> Fecha compromiso
          </span>
          {hasPromise(meta) ? (
            <>
              <p className="text-sm font-bold first-letter:uppercase">{formatDayKey(meta.promisedDeliveryDate as string, "EEE d 'de' MMM")}</p>
              {promise && (
                <span className={cn("inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-semibold", PROMISE_TONE_CLASSES[promise.tone])}>
                  {promise.label}
                </span>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Se fija al ingresar el vehículo al taller.</p>
          )}
        </div>
      </div>
    </div>
  );
}
