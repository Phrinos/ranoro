// src/app/(app)/dashboard/components/workshop-panels.tsx
"use client";

import Link from "next/link";
import { AlertTriangle, CalendarClock, CheckCircle2, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { PromiseItem, StageCount } from "@/lib/dashboard-metrics";
import { formatDayKey } from "@/lib/date-mx";
import { cn } from "@/lib/utils";

const PROMISES_SHOWN = 6;

/** Vehículos del taller por etapa (D27), en el orden del proceso. */
export function StagePanel({ stages, vehicles, loading, className }: { stages: StageCount[]; vehicles: number; loading: boolean; className?: string }) {
  const max = Math.max(1, ...stages.map((s) => s.vehicles));
  return (
    <Card className={className}>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Taller por etapa</CardTitle>
        <CardDescription>Vehículos de enderezado y pintura dentro del taller, por la etapa en que van.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="py-6 text-sm text-muted-foreground" aria-live="polite">Cargando el taller…</p>
        ) : vehicles === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">No hay vehículos de carrocería dentro del taller.</p>
        ) : (
          <ol className="space-y-2">
            {stages.map((stage, i) => (
              <li key={stage.id} className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                <span className={cn("truncate", stage.vehicles > 0 ? "font-semibold text-foreground" : "text-subtle-foreground")}>
                  <span className="mr-1.5 tabular-nums text-subtle-foreground">{i + 1}.</span>
                  {stage.label}
                </span>
                <span className="h-2 rounded-full bg-muted" aria-hidden>
                  {stage.vehicles > 0 && (
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${(stage.vehicles / max) * 100}%` }} />
                  )}
                </span>
                <span className={cn("min-w-[7.5rem] text-right tabular-nums", stage.vehicles > 0 ? "text-foreground" : "text-subtle-foreground")}>
                  {stage.vehicles} {stage.vehicles === 1 ? "vehículo" : "vehículos"}
                  {stage.vehicles > 0 && <span className="text-muted-foreground"> · {stage.pieces} pz</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

const TONE: Record<PromiseItem["tone"], { variant: "lightRed" | "waiting" | "success"; icon: typeof AlertTriangle }> = {
  late: { variant: "lightRed", icon: AlertTriangle },
  today: { variant: "waiting", icon: Clock },
  "due-soon": { variant: "waiting", icon: Clock },
  "on-track": { variant: "success", icon: CheckCircle2 },
};

/** Fechas compromiso de lo que está en el taller, de la más urgente a la más lejana. */
export function PromisesPanel({ promises, loading, className }: { promises: PromiseItem[]; loading: boolean; className?: string }) {
  const shown = promises.slice(0, PROMISES_SHOWN);
  return (
    <Card className={className}>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Fechas compromiso</CardTitle>
        <CardDescription>7 días hábiles desde que el vehículo ingresa.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="py-6 text-sm text-muted-foreground" aria-live="polite">Cargando fechas…</p>
        ) : shown.length === 0 ? (
          <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <CalendarClock className="h-4 w-4 shrink-0" aria-hidden /> Ningún vehículo de carrocería tiene fecha compromiso.
          </p>
        ) : (
          <ul className="divide-y">
            {shown.map((p) => {
              const tone = TONE[p.tone];
              const Icon = tone.icon;
              return (
                <li key={p.id}>
                  <Link href={`/servicios/${p.id}`} className="flex items-center justify-between gap-3 rounded-md py-2.5 hover:bg-muted/60">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{p.vehicle}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.folio ? `#${p.folio} · ` : ""}
                        <span className="inline-block first-letter:uppercase">{formatDayKey(p.promisedDeliveryDate, "EEE d 'de' MMM")}</span>
                      </p>
                    </div>
                    <Badge variant={tone.variant} className="shrink-0 gap-1 whitespace-nowrap">
                      <Icon className="h-3 w-3" aria-hidden />
                      {p.label}
                    </Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {promises.length > PROMISES_SHOWN && (
          <Link href="/servicios" className="mt-3 inline-block text-sm font-semibold underline-offset-4 hover:underline">
            Ver las {promises.length} órdenes →
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
