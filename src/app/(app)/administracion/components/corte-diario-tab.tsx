// src/app/(app)/administracion/components/corte-diario-tab.tsx
"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, cn } from "@/lib/utils";
import {
  ChevronLeft, ChevronRight, Scissors, CheckCircle2, Clock, RotateCcw, AlertTriangle,
  TrendingUp, TrendingDown, Minus, ArrowUpRight, ArrowDownRight,
} from "lucide-react";
import { formatDayKey, formatMx, mxDayKey, mxYesterdayKey, parseAnyDate, shiftDayKey } from "@/lib/date-mx";
import { classifyCashTx } from "@/lib/finance-metrics";
import { cashSourceLabel, cashTxText, cutDrift, summarizeCashDay } from "@/lib/finance-reports";
import { financeService, isCutClosed } from "@/lib/services/finance.service";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import { useCashDay, useDailyCut, combineMeta } from "../hooks/use-finance-data";
import { DailyCutDialog } from "./dialogs/daily-cut-dialog";
import { ReasonDialog } from "./dialogs/reason-dialog";
import { DataStatus } from "./data-status";

const METHOD_LABELS = { cash: "Efectivo", card: "Tarjeta", transfer: "Transferencia" } as const;

export function CorteDiarioTab() {
  const { currentUser } = useAuthContext();
  const permissions = usePermissions();
  const { toast } = useToast();
  const today = mxDayKey();
  const [dayKey, setDayKey] = useState<string>(today);
  const [cutDialogOpen, setCutDialogOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);

  const { txs, meta: cashMeta } = useCashDay(dayKey);
  const { cut, meta: cutMeta } = useDailyCut(dayKey);
  const meta = combineMeta(cashMeta, cutMeta);

  const dayTxs = useMemo(
    () =>
      txs
        .map((t) => ({ t, d: parseAnyDate(t.date), c: classifyCashTx(t) }))
        .filter((x) => x.c.inCashCut)
        .sort((a, b) => (b.d?.getTime() ?? 0) - (a.d?.getTime() ?? 0)),
    [txs],
  );
  const summary = useMemo(() => summarizeCashDay(txs), [txs]);

  const closed = isCutClosed(cut);
  const drift = closed && cut && meta.loaded && !meta.fromCache && !meta.error ? cutDrift(cut, summary) : null;
  const isSuperAdmin = currentUser?.role === "Superadministrador";
  const canClose = permissions.has("finances:view") && !closed && dayKey <= today;
  // El corte se cierra solo con datos confirmados por el servidor y sin errores (FIN-09): nunca en ceros por caché.
  const serverReady = meta.loaded && !meta.fromCache && !meta.error;

  const goDay = (delta: number) => setDayKey((k) => {
    const next = shiftDayKey(k, delta);
    return next > today ? k : next;
  });

  const handleReopen = async (reason: string) => {
    if (!isSuperAdmin || !currentUser) throw new Error("Solo el Superadministrador puede reabrir un corte.");
    await financeService.reopenDailyCut(dayKey, { id: currentUser.id, name: currentUser.name, role: currentUser.role }, reason);
    toast({ title: "Corte reabierto", description: "Puedes volver a cerrarlo cuando cuadre." });
  };

  return (
    <>
      <div className="space-y-5">
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-center justify-between gap-2 flex-wrap shadow-sm">
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="outline" size="icon" onClick={() => goDay(-1)} aria-label="Día anterior">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <h3 className="font-bold text-base text-center min-w-[200px] first-letter:uppercase">
              {formatDayKey(dayKey, "EEEE dd 'de' MMMM yyyy")}
            </h3>
            <Button variant="outline" size="icon" onClick={() => goDay(1)} disabled={dayKey >= today} aria-label="Día siguiente">
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDayKey(mxDayKey())}>Hoy</Button>
            <Button variant="outline" size="sm" onClick={() => setDayKey(mxYesterdayKey())}>Ayer</Button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {closed && cut ? (
              <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300">
                <CheckCircle2 className="h-3 w-3 mr-1" /> Corte cerrado por {cut.closedByName}
              </Badge>
            ) : cut ? (
              <Badge variant="outline" className="text-amber-700 border-amber-400">
                <RotateCcw className="h-3 w-3 mr-1" /> Reabierto por {cut.reopenedByName ?? "Superadmin"}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-amber-700 border-amber-400">
                <Clock className="h-3 w-3 mr-1" /> Sin corte
              </Badge>
            )}
            {canClose && (
              <Button
                size="sm"
                onClick={() => setCutDialogOpen(true)}
                disabled={!serverReady}
                title={serverReady ? undefined : "Esperando datos confirmados del servidor"}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Scissors className="mr-2 h-4 w-4" /> {serverReady ? "Cerrar corte" : "Cargando…"}
              </Button>
            )}
            {closed && isSuperAdmin && (
              <Button size="sm" variant="outline" onClick={() => setReopenOpen(true)}>
                <RotateCcw className="mr-2 h-4 w-4" /> Reabrir
              </Button>
            )}
            <Button size="sm" className="bg-zinc-800 hover:bg-zinc-700 text-white" asChild>
              <Link href="/administracion/cortes">Ver historial</Link>
            </Button>
          </div>
        </div>

        <DataStatus meta={meta} what="los movimientos de caja del día" />

        {drift?.changed && (
          <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Hay movimientos de este día que no estaban al cerrar el corte: {drift.count >= 0 ? "+" : ""}{drift.count} movimientos,
              neto {formatCurrency(drift.net)}. {isSuperAdmin ? "Reabre el corte para volver a cerrarlo con las cifras actuales." : "Avísale al Superadministrador."}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { label: "Ingresos", value: summary.income, color: "text-emerald-600", icon: TrendingUp, bg: "bg-emerald-50 border-emerald-200" },
            { label: "Egresos", value: summary.expenses, color: "text-red-600", icon: TrendingDown, bg: "bg-red-50 border-red-200" },
            { label: "Neto del día", value: summary.net, color: summary.net >= 0 ? "text-emerald-600" : "text-red-600", icon: Minus, bg: summary.net >= 0 ? "bg-emerald-50 border-emerald-200" : "bg-red-50 border-red-200" },
          ].map(({ label, value, color, icon: Icon, bg }) => (
            <Card key={label} className={`border ${bg} shadow-xs`}>
              <CardContent className="p-5 flex items-center justify-between">
                <div>
                  <p className={cn("text-2xl font-black", color)}>{meta.loaded ? formatCurrency(value) : "—"}</p>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide mt-0.5">{label}</p>
                </div>
                <Icon className={cn("h-8 w-8 opacity-20", color)} />
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Por método de pago</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(["cash", "card", "transfer"] as const).map((method) => {
              const b = summary[method];
              return (
                <div key={method} className="text-center border rounded-xl p-3 bg-muted/20">
                  <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider mb-2">{METHOD_LABELS[method]}</p>
                  <p className="text-xs text-muted-foreground">Entradas: <span className="text-emerald-700 font-bold">{formatCurrency(b.income)}</span></p>
                  <p className="text-xs text-muted-foreground">Salidas: <span className="text-red-700 font-bold">{formatCurrency(b.expenses)}</span></p>
                  <p className={cn("mt-1 text-base font-black", b.net >= 0 ? "text-emerald-600" : "text-red-600")}>{formatCurrency(b.net)}</p>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
              Movimientos del día ({dayTxs.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {dayTxs.length > 0 ? (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead className="text-xs">Hora</TableHead>
                      <TableHead className="text-xs">Concepto</TableHead>
                      <TableHead className="text-xs">Método</TableHead>
                      <TableHead className="text-xs">Fuente</TableHead>
                      <TableHead className="text-xs text-right">Monto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dayTxs.map(({ t, d, c }) => {
                      const income = c.direction === "in";
                      const method = String(t.paymentMethod ?? t.method ?? "");
                      return (
                        <TableRow key={t.id} className="hover:bg-muted/40">
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{d ? formatMx(d, "HH:mm") : "—"}</TableCell>
                          <TableCell className="text-xs max-w-[220px] truncate" title={cashTxText(t)}>{cashTxText(t) || "—"}</TableCell>
                          <TableCell className="text-xs">
                            <Badge variant="outline" className="text-[10px]">{method || "Efectivo"}</Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{cashSourceLabel(t)}</TableCell>
                          <TableCell className="text-right text-xs font-bold">
                            <span className={cn("flex items-center justify-end gap-1", income ? "text-emerald-700" : "text-red-700")}>
                              {income ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /> : <ArrowDownRight className="h-3.5 w-3.5" aria-hidden />}
                              <span className="sr-only">{income ? "Entrada" : "Salida"}</span>
                              {formatCurrency(c.amount)}
                            </span>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="h-24 flex items-center justify-center text-muted-foreground text-sm">
                {meta.loaded ? "Sin movimientos del taller en este día." : "Cargando…"}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <DailyCutDialog open={cutDialogOpen} onOpenChange={setCutDialogOpen} dayKey={dayKey} preview={summary} currentUser={currentUser} />
      <ReasonDialog
        open={reopenOpen}
        onOpenChange={setReopenOpen}
        title="Reabrir corte"
        description={<p>El corte del {formatDayKey(dayKey, "dd 'de' MMMM")} queda abierto para volver a cerrarlo con las cifras actuales. El cierre anterior se conserva en su historial.</p>}
        confirmLabel="Reabrir corte"
        onConfirm={handleReopen}
      />
    </>
  );
}
