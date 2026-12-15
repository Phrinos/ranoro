// Fecha compromiso con la línea visual A (D11): el avance va en el rojo de marca; el estado (a tiempo, por vencer,
// atrasada) sale de los tokens de estado y siempre lleva ícono y texto, nunca solo color.
import { AlertTriangle, CalendarClock, CheckCircle2, type LucideIcon } from "lucide-react";
import { formatDayKey } from "@/lib/date-mx";
import { PROMO } from "@/lib/constants/business";
import type { PromiseStatus, PromiseTone } from "@/lib/service-promise";
import { cn } from "@/lib/utils";

export const PROMISE_TONE_CLASSES: Record<PromiseTone, string> = {
  "on-track": "border-success/25 bg-success-soft text-success",
  "due-soon": "border-warning/25 bg-warning-soft text-warning",
  today: "border-warning/50 bg-warning-soft text-warning",
  late: "border-destructive/25 bg-destructive-soft text-destructive",
  "delivered-on-time": "border-success/25 bg-success-soft text-success",
  "delivered-late": "border-destructive/25 bg-destructive-soft text-destructive",
};

export const PROMISE_TONE_ICON: Record<PromiseTone, LucideIcon> = {
  "on-track": CalendarClock,
  "due-soon": CalendarClock,
  today: CalendarClock,
  late: AlertTriangle,
  "delivered-on-time": CheckCircle2,
  "delivered-late": AlertTriangle,
};

/** Chip del estado de la promesa: «Entrega 21 dic · Faltan 5 días hábiles». */
export function PromiseChip({
  status,
  dateKey,
  className,
}: {
  status: PromiseStatus;
  /** Día de la promesa (yyyy-MM-dd); sin él solo se muestra el estado. */
  dateKey?: string | null;
  className?: string;
}) {
  const Icon = PROMISE_TONE_ICON[status.tone];
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full items-start gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold leading-tight",
        PROMISE_TONE_CLASSES[status.tone],
        className,
      )}
      title={dateKey ? `Fecha compromiso: ${formatDayKey(dateKey, "EEEE d 'de' MMMM")}` : undefined}
    >
      <Icon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{dateKey ? `Entrega ${formatDayKey(dateKey, "d MMM")} · ${status.label}` : status.label}</span>
    </span>
  );
}

/** Hábiles ya corridos de la promesa (0 el día del ingreso) y el total con que se calculó. */
export function promiseProgress(status: PromiseStatus | null, businessDays: number | null | undefined): { elapsed: number; total: number } {
  const total = businessDays && businessDays > 0 ? businessDays : PROMO.maxBusinessDays;
  if (!status) return { elapsed: 0, total };
  if (status.daysLeft === null || status.daysLeft <= 0) return { elapsed: total, total };
  return { elapsed: Math.min(total, Math.max(0, total - status.daysLeft)), total };
}

/**
 * Tarjeta «Fecha compromiso» de la maqueta clara: el día en cifra grande, desde cuándo cuenta, la barra de avance en
 * hábiles y el estado. `status` lo calcula quien la usa (con la hora actual y los cierres del taller); sin él (portal,
 * que se pinta en el servidor) solo se muestran la fecha y la regla.
 */
export function PromiseMeter({
  dateKey,
  startedLabel,
  businessDays,
  status,
  note,
  className,
}: {
  dateKey: string;
  /** «Ingresó el jue 17 dic», ya formateado. */
  startedLabel?: string | null;
  businessDays?: number | null;
  status?: PromiseStatus | null;
  note?: string | null;
  className?: string;
}) {
  const { elapsed, total } = promiseProgress(status ?? null, businessDays);
  const delivered = status?.tone === "delivered-on-time" || status?.tone === "delivered-late";
  const dayText = !status || delivered ? null : elapsed === 0 ? "Día del ingreso" : `Día hábil ${elapsed} de ${total}`;
  const subtitle = [startedLabel, dayText].filter(Boolean).join(" · ");
  return (
    <div className={cn("space-y-2", className)}>
      <p className="type-eyebrow">Fecha compromiso</p>
      <p className="type-figure text-2xl first-letter:uppercase sm:text-3xl">{formatDayKey(dateKey, "EEE d 'de' MMM")}</p>
      {subtitle && <p className="text-sm text-muted-foreground first-letter:uppercase">{subtitle}</p>}
      {status && (
        <div
          role="progressbar"
          aria-label="Avance de la fecha compromiso"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={elapsed}
          aria-valuetext={delivered ? status.label : `${elapsed} de ${total} días hábiles`}
          className="h-1.5 w-full overflow-hidden rounded-full bg-border print:hidden"
        >
          <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((elapsed / total) * 100)}%` }} />
        </div>
      )}
      {status && <PromiseChip status={status} />}
      {note && <p className="text-xs text-subtle-foreground">{note}</p>}
    </div>
  );
}
