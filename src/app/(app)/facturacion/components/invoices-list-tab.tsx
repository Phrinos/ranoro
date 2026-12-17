"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Code, FileText, Loader2, RefreshCw } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { es } from "date-fns/locale";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { authedFetch, getIdTokenOrThrow } from "@/lib/client-auth";
import { MX_TZ } from "@/lib/date-mx";
import { formatMXN } from "@/lib/money";
import {
  CANCEL_MOTIVES,
  canRequestCancellation,
  invoiceStatusInfo,
  type CancelMotive,
  type InvoiceRow,
  type InvoiceTone,
} from "@/lib/billing/invoice-row";
import { cancelInvoiceAction, listInvoicesAction, reconcileInvoiceAttemptsAction, refreshInvoiceStatusAction } from "../actions";

const TONE_VARIANT: Record<InvoiceTone, "success" | "waiting" | "secondary" | "destructive"> = {
  ok: "success",
  warning: "waiting",
  muted: "secondary",
  danger: "destructive",
};

const formatDate = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : formatInTimeZone(d, MX_TZ, "d MMM yyyy, HH:mm", { locale: es });
};

function StatusBadge({ row }: { row: InvoiceRow }) {
  const info = invoiceStatusInfo(row.status, row.cancellationStatus);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={TONE_VARIANT[info.tone]}>{info.label}</Badge>
      {!row.livemode && <Badge variant="blue">Prueba</Badge>}
    </div>
  );
}

interface RowActionsProps {
  row: InvoiceRow;
  isSuperAdmin: boolean;
  busyKey: string | null;
  onDownload: (row: InvoiceRow, type: "pdf" | "xml") => void;
  onRefresh: (row: InvoiceRow) => void;
  onCancel: (row: InvoiceRow) => void;
}

function RowActions({ row, isSuperAdmin, busyKey, onDownload, onRefresh, onCancel }: RowActionsProps) {
  const busy = (kind: string) => busyKey === `${row.invoiceId}:${kind}`;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button size="sm" variant="outline" disabled={busy("pdf")} onClick={() => onDownload(row, "pdf")}>
        {busy("pdf") ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <FileText className="mr-1.5 h-4 w-4" aria-hidden="true" />}
        PDF
      </Button>
      <Button size="sm" variant="outline" disabled={busy("xml")} onClick={() => onDownload(row, "xml")}>
        {busy("xml") ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <Code className="mr-1.5 h-4 w-4" aria-hidden="true" />}
        XML
      </Button>
      {isSuperAdmin && (
        <>
          <Button size="sm" variant="ghost" disabled={busy("refresh")} onClick={() => onRefresh(row)}>
            {busy("refresh") ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />}
            Actualizar estado
          </Button>
          {canRequestCancellation(row) && (
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => onCancel(row)}>
              <Ban className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Cancelar CFDI
            </Button>
          )}
        </>
      )}
    </div>
  );
}

interface CancelDialogProps {
  row: InvoiceRow | null;
  onClose: () => void;
  onDone: (row: InvoiceRow) => void;
}

function CancelDialog({ row, onClose, onDone }: CancelDialogProps) {
  const { toast } = useToast();
  const rowId = row?.invoiceId ?? null;
  const [motiveState, setMotiveState] = useState<{ id: string | null; value: CancelMotive }>({ id: rowId, value: "02" });
  const motive: CancelMotive = motiveState.id === rowId ? motiveState.value : "02";
  const setMotive = (value: CancelMotive) => setMotiveState({ id: rowId, value });
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!row || submitting) return;
    setSubmitting(true);
    try {
      const res = await cancelInvoiceAction(await getIdTokenOrThrow(), { invoiceId: row.invoiceId, motive });
      if (res.success) {
        onDone(res.row);
        toast({ title: "Cancelación solicitada", description: `Factura ${row.folio}.` });
        onClose();
      } else {
        toast({ title: "No se pudo cancelar", description: res.error, variant: "destructive" });
      }
    } catch (e) {
      toast({
        title: "Error",
        description: e instanceof Error ? e.message : "No se pudo solicitar la cancelación.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AlertDialog open={row !== null} onOpenChange={(open) => { if (!open && !submitting) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancelar la factura {row?.folio}</AlertDialogTitle>
          <AlertDialogDescription>
            El SAT puede pedir que el receptor acepte la cancelación; mientras tanto la factura sigue vigente y la orden
            o venta no se puede cancelar.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <fieldset className="space-y-2" disabled={submitting}>
          <legend className="mb-2 text-sm font-medium">Motivo de cancelación</legend>
          {(Object.keys(CANCEL_MOTIVES) as CancelMotive[]).map((key) => (
            <div key={key} className="flex items-center gap-2">
              <input
                type="radio"
                id={`cancel-motive-${key}`}
                name="cancel-motive"
                value={key}
                checked={motive === key}
                onChange={() => setMotive(key)}
                className="h-4 w-4 accent-primary"
              />
              <Label htmlFor={`cancel-motive-${key}`} className="font-normal">
                {key} · {CANCEL_MOTIVES[key]}
              </Label>
            </div>
          ))}
        </fieldset>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Volver</AlertDialogCancel>
          <Button variant="destructive" disabled={submitting} onClick={() => void submit()}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            Solicitar cancelación
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function InvoicesListTab({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const { toast } = useToast();
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<InvoiceRow | null>(null);

  const fail = useCallback(
    (e: unknown, fallback: string) =>
      toast({ title: "Error", description: e instanceof Error ? e.message : fallback, variant: "destructive" }),
    [toast]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await listInvoicesAction(await getIdTokenOrThrow(), null);
        if (cancelled) return;
        if (res.success) {
          setRows(res.rows);
          setCursor(res.nextCursor);
        } else {
          toast({ title: "Error", description: res.error, variant: "destructive" });
        }
      } catch (e) {
        if (!cancelled) fail(e, "No se pudieron cargar las facturas.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast, fail]);

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await listInvoicesAction(await getIdTokenOrThrow(), cursor);
      if (res.success) {
        setRows((prev) => {
          const seen = new Set(prev.map((r) => r.invoiceId));
          return [...prev, ...res.rows.filter((r) => !seen.has(r.invoiceId))];
        });
        setCursor(res.nextCursor);
      } else {
        toast({ title: "Error", description: res.error, variant: "destructive" });
      }
    } catch (e) {
      fail(e, "No se pudieron cargar más facturas.");
    } finally {
      setLoadingMore(false);
    }
  };

  const replaceRow = (row: InvoiceRow) => setRows((prev) => prev.map((r) => (r.invoiceId === row.invoiceId ? row : r)));

  const handleDownload = async (row: InvoiceRow, type: "pdf" | "xml") => {
    const key = `${row.invoiceId}:${type}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const res = await authedFetch(`/api/invoices/${encodeURIComponent(row.invoiceId)}/download?type=${type}`);
      if (!res.ok) throw new Error("No se pudo descargar el comprobante.");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `factura_${row.folio}.${type}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      fail(e, "Falló la descarga.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleRefresh = async (row: InvoiceRow) => {
    if (busyKey) return;
    setBusyKey(`${row.invoiceId}:refresh`);
    try {
      const res = await refreshInvoiceStatusAction(await getIdTokenOrThrow(), row.invoiceId);
      if (res.success) {
        replaceRow(res.row);
        toast({ title: "Estado actualizado", description: `Factura ${row.folio}.` });
      } else {
        toast({ title: "Error", description: res.error, variant: "destructive" });
      }
    } catch (e) {
      fail(e, "No se pudo actualizar el estado.");
    } finally {
      setBusyKey(null);
    }
  };

  // Intentos de timbrado que no se pudieron confirmar (timeout o falla de Facturapi): bloquean cancelar la orden o venta
  // hasta resolverlos aquí (acta 014).
  const handleReconcile = async () => {
    if (busyKey) return;
    setBusyKey("reconcile");
    try {
      const token = await getIdTokenOrThrow();
      const res = await reconcileInvoiceAttemptsAction(token);
      if (!res.success) {
        toast({ title: "Error", description: res.error, variant: "destructive" });
        return;
      }
      const pending = res.unresolved ? ` ${res.unresolved} siguen sin resolver: inténtalo en unos minutos.` : "";
      toast({
        title: "Intentos revisados",
        description: `${res.registered} facturas registradas, ${res.cleared} intentos sin factura liberados y ${res.refreshed} facturas en proceso resueltas.${pending}`,
      });
      if (res.registered || res.refreshed) {
        const list = await listInvoicesAction(token, null);
        if (list.success) {
          setRows(list.rows);
          setCursor(list.nextCursor);
        }
      }
    } catch (e) {
      fail(e, "No se pudieron revisar los intentos.");
    } finally {
      setBusyKey(null);
    }
  };

  const actionProps = { isSuperAdmin, busyKey, onDownload: handleDownload, onRefresh: handleRefresh, onCancel: setCancelTarget };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle className="text-xl">Facturas emitidas</CardTitle>
          <CardDescription>Facturas de órdenes y ventas, incluidas las de prueba.</CardDescription>
        </div>
        {isSuperAdmin && (
          <Button type="button" variant="outline" size="sm" onClick={handleReconcile} disabled={busyKey !== null}>
            {busyKey === "reconcile" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
            Revisar facturas en proceso
          </Button>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="space-y-3 p-6" role="status">
            <span className="sr-only">Cargando facturas…</span>
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">Aún no hay facturas emitidas.</p>
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Folio</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.invoiceId}>
                      <TableCell className="whitespace-nowrap align-top text-sm">{formatDate(row.invoicedAt)}</TableCell>
                      <TableCell className="align-top">
                        <div className="font-medium">{row.folio}</div>
                        <div className="text-xs text-muted-foreground">{row.ticketCollection === "sales" ? "Venta" : "Orden"}</div>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="text-sm">{row.customerName ?? row.billing?.name ?? "—"}</div>
                        {row.billing && <div className="text-xs text-muted-foreground">{row.billing.rfc}</div>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right align-top font-medium">{formatMXN(row.total)}</TableCell>
                      <TableCell className="align-top"><StatusBadge row={row} /></TableCell>
                      <TableCell className="align-top"><RowActions row={row} {...actionProps} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {rows.map((row) => (
                <li key={row.invoiceId} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium">
                        {row.folio} <span className="text-xs font-normal text-muted-foreground">· {row.ticketCollection === "sales" ? "Venta" : "Orden"}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{formatDate(row.invoicedAt)}</div>
                    </div>
                    <div className="font-medium">{formatMXN(row.total)}</div>
                  </div>
                  <div className="text-sm">
                    {row.customerName ?? row.billing?.name ?? "—"}
                    {row.billing && <span className="ml-2 text-xs text-muted-foreground">{row.billing.rfc}</span>}
                  </div>
                  <StatusBadge row={row} />
                  <RowActions row={row} {...actionProps} />
                </li>
              ))}
            </ul>

            {cursor && (
              <div className="flex justify-center border-t border-border p-4">
                <Button variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
                  {loadingMore && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  Cargar más
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>

      <CancelDialog row={cancelTarget} onClose={() => setCancelTarget(null)} onDone={replaceRow} />
    </Card>
  );
}
