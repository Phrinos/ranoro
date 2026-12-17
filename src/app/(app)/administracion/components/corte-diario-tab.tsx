// src/app/(app)/administracion/components/corte-diario-tab.tsx
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NetAmount, SignedAmount, StatCard, signTone } from "@/components/finance/figures";
import { formatCurrency } from "@/lib/utils";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock, History, RotateCcw, Scissors } from "lucide-react";
import { formatDayKey, formatMx, mxDayKey, mxYesterdayKey, parseAnyDate, shiftDayKey } from "@/lib/date-mx";
import { classifyCashTx } from "@/lib/finance-metrics";
import { cashSourceLabel, cashTxText, cutDrift, summarizeCashDay, summarizeDepositCash } from "@/lib/finance-reports";
import { financeService, isCutClosed } from "@/lib/services/finance.service";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import { useCashDay, useDailyCut, combineMeta } from "@/hooks/use-finance-data";
import { DailyCutDialog } from "./dialogs/daily-cut-dialog";
import { ReasonDialog } from "./dialogs/reason-dialog";
import { DataStatus } from "./data-status";

const METHOD_LABELS = { cash: "Efectivo", card: "Tarjeta", transfer: "Transferencia" } as const;

/** Insignia de la fuente del movimiento: el anticipo y su devolución van rotulados aparte (D30–D31). */
const SOURCE_BADGE: Record<string, BadgeProps["variant"]> = {
  "Anticipo de orden": "blue",
  "Devolución de anticipo": "waiting",
  "Devolución de excedente": "waiting",
  Reversa: "waiting",
};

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
  const deposits = useMemo(() => summarizeDepositCash(txs), [txs]);
  const sources = useMemo(
    () => Object.entries(summary.bySource).sort(([, a], [, b]) => Math.abs(b.total) - Math.abs(a.total)),
    [summary.bySource],
  );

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
        <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="icon" onClick={() => goDay(-1)} aria-label="Día anterior">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <h2 className="min-w-[13rem] text-center text-base font-bold first-letter:uppercase">
              {formatDayKey(dayKey, "EEEE dd 'de' MMMM yyyy")}
            </h2>
            <Button variant="outline" size="icon" onClick={() => goDay(1)} disabled={dayKey >= today} aria-label="Día siguiente">
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDayKey(mxDayKey())} aria-pressed={dayKey === today}>Hoy</Button>
            <Button variant="ghost" size="sm" onClick={() => setDayKey(mxYesterdayKey())} aria-pressed={dayKey === mxYesterdayKey()}>Ayer</Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {closed && cut ? (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="h-3 w-3" aria-hidden /> Corte cerrado por {cut.closedByName}
              </Badge>
            ) : cut ? (
              <Badge variant="waiting" className="gap-1">
                <RotateCcw className="h-3 w-3" aria-hidden /> Reabierto por {cut.reopenedByName ?? "Superadmin"}
              </Badge>
            ) : (
              <Badge variant="waiting" className="gap-1">
                <Clock className="h-3 w-3" aria-hidden /> Sin corte
              </Badge>
            )}
            {canClose && (
              <Button
                size="sm"
                onClick={() => setCutDialogOpen(true)}
                disabled={!serverReady}
                title={serverReady ? undefined : "Esperando datos confirmados del servidor"}
              >
                <Scissors className="mr-2 h-4 w-4" aria-hidden /> {serverReady ? "Cerrar corte" : "Cargando…"}
              </Button>
            )}
            {closed && isSuperAdmin && (
              <Button size="sm" variant="outline" onClick={() => setReopenOpen(true)}>
                <RotateCcw className="mr-2 h-4 w-4" aria-hidden /> Reabrir
              </Button>
            )}
            <Button size="sm" variant="outline" asChild>
              <Link href="/administracion/cortes"><History className="mr-2 h-4 w-4" aria-hidden /> Ver historial</Link>
            </Button>
          </div>
        </Card>

        <DataStatus meta={meta} what="los movimientos de caja del día" />

        {drift?.changed && (
          <Alert variant="warning" role="status">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            <AlertDescription>
              Hay movimientos de este día que no estaban al cerrar el corte: {drift.count >= 0 ? "+" : ""}{drift.count} movimientos,
              neto {formatCurrency(drift.net)}. {isSuperAdmin ? "Reabre el corte para volver a cerrarlo con las cifras actuales." : "Avísale al Superadministrador."}
            </AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label="Ingresos"
            tone="success"
            loading={!meta.loaded}
            value={formatCurrency(summary.income)}
            caption={deposits.collectedCount > 0 ? <>Incluye <span className="font-semibold text-foreground tabular-nums">{formatCurrency(deposits.collected)}</span> de anticipos</> : "Entradas de caja del día"}
          />
          <StatCard
            label="Egresos"
            tone="destructive"
            loading={!meta.loaded}
            value={formatCurrency(summary.expenses)}
            caption={deposits.refundedCount > 0 ? <>Incluye <span className="font-semibold text-foreground tabular-nums">{formatCurrency(deposits.refunded)}</span> de anticipos devueltos</> : "Salidas de caja del día"}
          />
          <StatCard
            label="Neto del día"
            tone={signTone(summary.net)}
            loading={!meta.loaded}
            value={formatCurrency(summary.net)}
            caption="Ingresos menos egresos"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Por método de pago</CardTitle>
              <CardDescription>Entradas menos salidas del día, por método. El fondo inicial se captura al cerrar el corte.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {(["cash", "card", "transfer"] as const).map((method) => {
                  const b = summary[method];
                  return (
                    <div key={method} className="rounded-md border bg-background p-3">
                      <p className="type-eyebrow">{METHOD_LABELS[method]}</p>
                      <NetAmount value={b.net} className="type-figure mt-2 block text-xl" />
                      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-2 text-xs text-muted-foreground">
                        <dt>Entradas</dt>
                        <dd className="text-right tabular-nums text-foreground">{formatCurrency(b.income)}</dd>
                        <dt>Salidas</dt>
                        <dd className="text-right tabular-nums text-foreground">{formatCurrency(b.expenses)}</dd>
                      </dl>
                    </div>
                  );
                })}
              </div>
              {closed && cut && (cut.expectedCash != null || cut.openingFloat != null) && (
                <dl className="grid grid-cols-2 gap-3 rounded-md border bg-muted p-3 text-xs sm:grid-cols-4">
                  <div>
                    <dt className="type-eyebrow">Fondo inicial</dt>
                    <dd className="mt-1 font-semibold tabular-nums text-foreground">{formatCurrency(cut.openingFloat ?? 0)}</dd>
                  </div>
                  <div>
                    <dt className="type-eyebrow">Efectivo esperado</dt>
                    <dd className="mt-1 font-semibold tabular-nums text-foreground">{formatCurrency(cut.expectedCash ?? summary.cash.net)}</dd>
                  </div>
                  {cut.countedCash != null && (
                    <div>
                      <dt className="type-eyebrow">Efectivo contado</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-foreground">{formatCurrency(cut.countedCash)}</dd>
                    </div>
                  )}
                  {cut.cashDifference != null && (
                    <div>
                      <dt className="type-eyebrow">Diferencia</dt>
                      <dd className={cut.cashDifference === 0 ? "mt-1 font-semibold tabular-nums text-success" : cut.cashDifference > 0 ? "mt-1 font-semibold tabular-nums text-info" : "mt-1 font-semibold tabular-nums text-destructive"}>
                        {cut.cashDifference === 0
                          ? "Cuadrado"
                          : cut.cashDifference > 0
                            ? `+${formatCurrency(cut.cashDifference)}`
                            : `−${formatCurrency(Math.abs(cut.cashDifference))}`}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Por concepto</CardTitle>
              <CardDescription>Así se guarda en el corte. Los anticipos van aparte del cobro final de la orden.</CardDescription>
            </CardHeader>
            <CardContent>
              {sources.length === 0 ? (
                <p className="text-sm text-muted-foreground">{meta.loaded ? "Sin movimientos." : "Cargando…"}</p>
              ) : (
                <ul className="divide-y text-sm">
                  {sources.map(([label, data]) => (
                    <li key={label} className="flex items-center justify-between gap-3 py-2">
                      <span>
                        {label} <span className="text-subtle-foreground">· {data.count}</span>
                      </span>
                      <NetAmount value={data.total} className="font-semibold" />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Movimientos del día <span className="font-normal text-subtle-foreground">({dayTxs.length})</span></CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {dayTxs.length > 0 ? (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Hora</TableHead>
                      <TableHead>Concepto</TableHead>
                      <TableHead className="hidden md:table-cell">Método</TableHead>
                      <TableHead className="hidden md:table-cell">Fuente</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dayTxs.map(({ t, d, c }) => {
                      const method = String(t.paymentMethod ?? t.method ?? "");
                      const source = cashSourceLabel(t);
                      const badge = SOURCE_BADGE[source];
                      return (
                        <TableRow key={t.id}>
                          <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{d ? formatMx(d, "HH:mm") : "—"}</TableCell>
                          <TableCell className="text-sm" title={cashTxText(t)}>
                            <p className="max-w-[36vw] truncate md:max-w-[260px]">{cashTxText(t) || "—"}</p>
                            <p className="max-w-[36vw] truncate text-[11px] text-muted-foreground md:hidden">{method || "Efectivo"} · {source}</p>
                          </TableCell>
                          <TableCell className="hidden md:table-cell">
                            <Badge variant="outline" className="whitespace-nowrap text-[11px] font-medium">{method || "Efectivo"}</Badge>
                          </TableCell>
                          <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                            {badge ? <Badge variant={badge} className="whitespace-nowrap text-[11px]">{source}</Badge> : source}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right text-sm font-semibold">
                            <SignedAmount amount={c.amount} income={c.direction === "in"} />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="flex h-24 items-center justify-center text-sm text-muted-foreground">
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
