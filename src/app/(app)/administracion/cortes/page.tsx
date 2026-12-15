// src/app/(app)/administracion/cortes/page.tsx
"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { withSuspense } from "@/lib/withSuspense";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency, cn } from "@/lib/utils";
import { ArrowLeft, CheckCircle2, RotateCcw } from "lucide-react";
import { formatDayKey, formatMx, monthOptions, parseAnyDate } from "@/lib/date-mx";
import { round2 } from "@/lib/money";
import { isCutClosed, type DailyCut } from "@/lib/services/finance.service";
import { useDailyCutsInMonth } from "../hooks/use-finance-data";
import { DataStatus } from "../components/data-status";

const METHOD_LABELS = { cash: "Efectivo", card: "Tarjeta", transfer: "Transf." } as const;

function CutCard({ cut }: { cut: DailyCut }) {
  const [expanded, setExpanded] = useState(false);
  const closed = isCutClosed(cut);
  const closedAt = parseAnyDate(cut.closedAt);

  return (
    <Card className={cn("cursor-pointer hover:shadow-md transition-shadow", !closed && "border-amber-300")} onClick={() => setExpanded(!expanded)}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {closed ? <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" /> : <RotateCcw className="h-4 w-4 text-amber-600 shrink-0" />}
              <p className="font-semibold first-letter:uppercase">{formatDayKey(cut.date, "EEEE dd 'de' MMMM")}</p>
              {!closed && (
                <Badge variant="outline" className="text-amber-700 border-amber-400 text-[10px]">
                  Reabierto · no suma
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cerrado por <span className="font-medium">{cut.closedByName}</span>
              {closedAt ? ` · ${formatMx(closedAt, "HH:mm")}` : ""}
            </p>
            {!closed && cut.reopenedByName && (
              <p className="text-xs text-amber-700">
                Reabierto por {cut.reopenedByName}
                {cut.reopenReason ? `: ${cut.reopenReason}` : ""}
              </p>
            )}
            <p className="text-xs text-muted-foreground">{cut.transactionCount} movimientos</p>
          </div>
          <div className="text-right shrink-0">
            <p className={`text-lg font-black ${cut.netBalance >= 0 ? "text-emerald-600" : "text-red-600"}`}>{formatCurrency(cut.netBalance)}</p>
            <p className="text-[11px] text-muted-foreground">
              <span className="text-emerald-600">+{formatCurrency(cut.income)}</span>
              {" / "}
              <span className="text-red-600">-{formatCurrency(cut.expenses)}</span>
            </p>
          </div>
        </div>

        {expanded && (
          <div className="mt-4 pt-4 border-t space-y-2">
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(["cash", "card", "transfer"] as const).map((m) => {
                const b = cut.breakdown?.[m];
                if (!b) return null;
                return (
                  <div key={m} className="bg-muted/40 rounded-lg p-2 text-center">
                    <p className="text-muted-foreground text-[10px] uppercase">{METHOD_LABELS[m]}</p>
                    <p className={`font-bold ${b.net >= 0 ? "text-emerald-600" : "text-red-600"}`}>{formatCurrency(b.net)}</p>
                  </div>
                );
              })}
            </div>
            {cut.bySource && Object.keys(cut.bySource).length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Por fuente</p>
                {Object.entries(cut.bySource).map(([src, data]) => (
                  <div key={src} className="flex justify-between text-xs">
                    <span className="text-muted-foreground">{src}</span>
                    <span className={`font-bold ${data.total >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                      {formatCurrency(Math.abs(data.total))} ({data.count} mov.)
                    </span>
                  </div>
                ))}
              </div>
            )}
            {(cut.history?.length ?? 0) > 0 && (
              <p className="text-[11px] text-muted-foreground">Cerrado {(cut.history?.length ?? 0) + 1} veces; los cierres anteriores quedan en el historial del corte.</p>
            )}
            {cut.notes && <p className="text-xs text-muted-foreground italic mt-1">Nota: {cut.notes}</p>}
          </div>
        )}
      </CardContent>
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
      <div className="mb-6 pl-4 border-l-[3px] border-primary">
        <Link href="/administracion" className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1 mb-2 transition-colors w-fit">
          <ArrowLeft className="h-4 w-4" /> Volver a Administración
        </Link>
        <h1 className="text-2xl font-black">Historial de Cortes</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Cortes de caja del taller, por mes.</p>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-3">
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
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Total ingresos", value: summary.totalIncome, color: "text-emerald-600" },
            { label: "Total egresos", value: summary.totalExpenses, color: "text-red-600" },
            { label: "Balance neto", value: summary.netBalance, color: summary.netBalance >= 0 ? "text-emerald-600" : "text-red-600" },
          ].map(({ label, value, color }) => (
            <Card key={label}>
              <CardContent className="p-4">
                <p className={`font-black text-xl ${color}`}>{formatCurrency(value)}</p>
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide mt-0.5">{label}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="space-y-3">
        {cuts.length > 0 ? (
          cuts.map((cut) => <CutCard key={cut.id} cut={cut} />)
        ) : meta.loaded ? (
          <div className="text-center text-muted-foreground py-16 border-2 border-dashed rounded-2xl">
            <CheckCircle2 className="mx-auto h-10 w-10 mb-3 opacity-20" />
            <p>No hay cortes en este mes.</p>
            <Button asChild variant="link" className="mt-2">
              <Link href="/administracion">Ir a Corte de Caja</Link>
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
