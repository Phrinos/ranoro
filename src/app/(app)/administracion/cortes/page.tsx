// src/app/(app)/administracion/cortes/page.tsx
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { withSuspense } from "@/lib/withSuspense";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency, cn } from "@/lib/utils";
import { ArrowLeft, CheckCircle2, RotateCcw } from "lucide-react";
import { formatDayKey, formatMx, monthOptions, parseAnyDate } from "@/lib/date-mx";
import { round2 } from "@/lib/money";
import { isCutClosed, type DailyCut } from "@/lib/services/finance.service";
import { useDailyCutsInMonth } from "@/hooks/use-finance-data";
import { DataStatus } from "../components/data-status";
import { NetAmount, StatCard, signTone } from "@/components/finance/figures";

const METHOD_LABELS = { cash: "Efectivo", card: "Tarjeta", transfer: "Transf." } as const;

function CutCard({ cut }: { cut: DailyCut }) {
  const [expanded, setExpanded] = useState(false);
  const closed = isCutClosed(cut);
  const closedAt = parseAnyDate(cut.closedAt);
  const detailId = `corte-${cut.id}`;

  return (
    <Card className={cn(!closed && "border-warning/40")}>
      <button
        type="button"
        className="w-full rounded-lg p-4 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={expanded}
        aria-controls={detailId}
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {closed ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
              ) : (
                <RotateCcw className="h-4 w-4 shrink-0 text-warning" aria-hidden />
              )}
              <p className="font-semibold first-letter:uppercase">{formatDayKey(cut.date, "EEEE dd 'de' MMMM")}</p>
              {!closed && (
                <Badge variant="waiting" className="px-2 text-[11px]">
                  Reabierto · no suma
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Cerrado por <span className="font-medium text-foreground">{cut.closedByName}</span>
              {closedAt ? ` · ${formatMx(closedAt, "HH:mm")}` : ""}
            </p>
            {!closed && cut.reopenedByName && (
              <p className="text-xs text-warning">
                Reabierto por {cut.reopenedByName}
                {cut.reopenReason ? `: ${cut.reopenReason}` : ""}
              </p>
            )}
            <p className="text-xs text-muted-foreground">{cut.transactionCount} movimientos</p>
          </div>
          <div className="shrink-0 text-right">
            <NetAmount value={cut.netBalance} className="type-figure text-lg" />
            <p className="text-xs tabular-nums text-muted-foreground">
              <span className="text-success">+{formatCurrency(cut.income)}</span>
              {" / "}
              <span className="text-destructive">-{formatCurrency(cut.expenses)}</span>
            </p>
          </div>
        </div>
      </button>

      {expanded && (
        <div id={detailId} className="space-y-3 border-t px-4 pb-4 pt-4">
          <div className="grid grid-cols-3 gap-2 text-xs">
            {(["cash", "card", "transfer"] as const).map((m) => {
              const b = cut.breakdown?.[m];
              if (!b) return null;
              return (
                <div key={m} className="rounded-md bg-muted p-2 text-center">
                  <p className="type-eyebrow">{METHOD_LABELS[m]}</p>
                  <NetAmount value={b.net} className="font-semibold" />
                </div>
              );
            })}
          </div>
          {(cut.expectedCash != null || cut.openingFloat != null) && (
            <div className="grid grid-cols-2 gap-2 rounded-md border bg-background p-2.5 text-xs sm:grid-cols-4">
              <div>
                <p className="type-eyebrow">Fondo inicial</p>
                <p className="font-semibold tabular-nums">{formatCurrency(cut.openingFloat ?? 0)}</p>
              </div>
              <div>
                <p className="type-eyebrow">Efectivo esperado</p>
                <p className="font-semibold tabular-nums">{formatCurrency(cut.expectedCash ?? 0)}</p>
              </div>
              {cut.countedCash != null && (
                <div>
                  <p className="type-eyebrow">Contado</p>
                  <p className="font-semibold tabular-nums">{formatCurrency(cut.countedCash)}</p>
                </div>
              )}
              {cut.cashDifference != null && (
                <div>
                  <p className="type-eyebrow">Diferencia</p>
                  <p className={cn("font-semibold tabular-nums", cut.cashDifference === 0 ? "text-success" : cut.cashDifference > 0 ? "text-info" : "text-destructive")}>
                    {cut.cashDifference === 0
                      ? "Cuadrado"
                      : cut.cashDifference > 0
                        ? `+${formatCurrency(cut.cashDifference)}`
                        : `−${formatCurrency(Math.abs(cut.cashDifference))}`}
                  </p>
                </div>
              )}
            </div>
          )}
          {cut.bySource && Object.keys(cut.bySource).length > 0 && (
            <div className="space-y-1">
              <p className="type-eyebrow">Por concepto</p>
              {Object.entries(cut.bySource).map(([src, data]) => (
                <div key={src} className="flex justify-between gap-3 text-xs">
                  <span className="text-muted-foreground">{src}</span>
                  <span className="tabular-nums">
                    <NetAmount value={data.total} className="font-semibold" /> ({data.count} mov.)
                  </span>
                </div>
              ))}
            </div>
          )}
          {(cut.history?.length ?? 0) > 0 && (
            <p className="text-xs text-muted-foreground">Cerrado {(cut.history?.length ?? 0) + 1} veces; los cierres anteriores quedan en el historial del corte.</p>
          )}
          {cut.notes && <p className="text-xs italic text-muted-foreground">Nota: {cut.notes}</p>}
        </div>
      )}
    </Card>
  );
}

function CortesHistorialPage() {
  const options = useMemo(() => monthOptions(12), []);
  const [month, setMonth] = useState(options[0].value);
  // Consulta por rango del mes (FIN-V02): un limit fijo dejaba vacíos los meses viejos.
  const { cuts, meta } = useDailyCutsInMonth(month);

  const summary = useMemo(() => {
    const closed = cuts.filter((c) => isCutClosed(c));
    return {
      totalIncome: round2(closed.reduce((s, c) => s + c.income, 0)),
      totalExpenses: round2(closed.reduce((s, c) => s + c.expenses, 0)),
      netBalance: round2(closed.reduce((s, c) => s + c.netBalance, 0)),
      closedCount: closed.length,
      reopenedCount: cuts.length - closed.length,
    };
  }, [cuts]);

  return (
    <div className="space-y-6">
      <header>
        <Link
          href="/administracion"
          className="mb-3 flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a Caja
        </Link>
        <p className="type-eyebrow">Caja</p>
        <h1 className="type-display mt-2 text-3xl md:text-4xl">Historial de cortes</h1>
        <p className="mt-1 text-sm text-muted-foreground">Cortes de caja del taller, por mes.</p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger className="w-[200px]" aria-label="Mes"><SelectValue placeholder="Filtrar por mes…" /></SelectTrigger>
          <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
        <p className="text-sm text-muted-foreground">
          {summary.closedCount} corte{summary.closedCount !== 1 ? "s" : ""} cerrado{summary.closedCount !== 1 ? "s" : ""}
          {summary.reopenedCount > 0 ? ` · ${summary.reopenedCount} reabierto${summary.reopenedCount !== 1 ? "s" : ""}` : ""}
        </p>
      </div>

      <DataStatus meta={meta} what="los cortes del mes" />

      {summary.closedCount > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard label="Total ingresos" tone="success" value={formatCurrency(summary.totalIncome)} />
          <StatCard label="Total egresos" tone="destructive" value={formatCurrency(summary.totalExpenses)} />
          <StatCard label="Balance neto" tone={signTone(summary.netBalance)} value={formatCurrency(summary.netBalance)} />
        </div>
      )}

      <div className="space-y-3">
        {cuts.length > 0 ? (
          cuts.map((cut) => <CutCard key={cut.id} cut={cut} />)
        ) : meta.loaded ? (
          <div className="rounded-lg border-2 border-dashed py-16 text-center text-muted-foreground">
            <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-subtle-foreground" aria-hidden />
            <p>No hay cortes en este mes.</p>
            <Button asChild variant="link" className="mt-2">
              <Link href="/administracion">Ir al corte de caja</Link>
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const CortesHistorialWithSuspense = withSuspense(CortesHistorialPage, null);
export default function CortesPage() {
  return (
    <RequirePermission permission="finances:view">
      <CortesHistorialWithSuspense />
    </RequirePermission>
  );
}
