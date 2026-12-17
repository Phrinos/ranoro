// src/app/(app)/punto-de-venta/components/dialogs/purchase-detail-dialog.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Ban, Receipt, RotateCw } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { purchaseService } from "@/lib/services/purchase.service";
import { purchaseAmounts } from "@/lib/finance-metrics";
import { dueDayKey, isCreditPurchaseMethod, payableState, type PayableState } from "@/lib/pos/purchase-math";
import { formatDayKey, formatMx, parseAnyDate } from "@/lib/date-mx";
import { toNumber } from "@/lib/money";
import { formatCurrency } from "@/lib/utils";
import type { PosPurchase } from "../../hooks/use-pos-data";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  purchase: PosPurchase | null;
}

interface PaymentRow {
  amount: number;
  method: string;
  date: Date | null;
  userName: string;
  note: string;
}

type PayableLoad =
  | { status: "none" }
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error" }
  | { status: "ready"; state: PayableState; payments: PaymentRow[] };

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function nameOf(v: unknown): string {
  if (v && typeof v === "object" && "userName" in v) return text(v.userName);
  return "";
}

function paymentRows(raw: unknown): PaymentRow[] {
  const list: unknown[] = Array.isArray(raw) ? raw : [];
  return list.flatMap((p) => {
    if (!p || typeof p !== "object") return [];
    const r = p as Record<string, unknown>;
    return [{ amount: toNumber(r.amount), method: text(r.method), date: parseAnyDate(r.date), userName: text(r.userName), note: text(r.note) }];
  });
}

const formatInstant = (v: unknown, pattern = "dd/MM/yyyy HH:mm"): string => {
  const d = parseAnyDate(v);
  return d ? formatMx(d, pattern) : "—";
};

const PAYABLE_LABEL: Record<PayableState["status"], string> = {
  Pendiente: "Por pagar",
  "Pagado Parcialmente": "Pago parcial",
  Pagado: "Pagada",
  Cancelado: "Cancelada",
};

/** POS-22: todo lo que se capturó en la compra y, si es a crédito, su cuenta por pagar con los abonos. */
export function PurchaseDetailDialog({ open, onOpenChange, purchase }: Props) {
  const [retry, setRetry] = useState(0);
  const payableId = purchase && typeof purchase.payableAccountId === "string" && purchase.payableAccountId ? purchase.payableAccountId : null;
  const loadKey = open && payableId ? `${payableId}:${retry}` : "";
  const [loaded, setLoaded] = useState<{ key: string; state: PayableLoad }>({ key: "", state: { status: "none" } });

  useEffect(() => {
    if (!loadKey || !payableId) return;
    let cancelled = false;
    purchaseService
      .getPayable(payableId)
      .then((account) => {
        if (cancelled) return;
        setLoaded({
          key: loadKey,
          state: account ? { status: "ready", state: payableState(account), payments: paymentRows(account.payments) } : { status: "missing" },
        });
      })
      .catch((err: unknown) => {
        console.warn("[compras] no se pudo leer la cuenta por pagar:", err);
        if (!cancelled) setLoaded({ key: loadKey, state: { status: "error" } });
      });
    return () => {
      cancelled = true;
    };
  }, [loadKey, payableId]);

  const payable: PayableLoad = !loadKey ? { status: "none" } : loaded.key === loadKey ? loaded.state : { status: "loading" };

  if (!purchase) return null;

  const amounts = purchaseAmounts(purchase);
  const isVoided = purchase.status === "Cancelado";
  const isCredit = isCreditPurchaseMethod(purchase.paymentMethod);
  const dueKey = dueDayKey(purchase.dueDate);
  const author = nameOf(purchase.createdBy);
  const note = text(purchase.note);
  const lines = Array.isArray(purchase.items) ? purchase.items : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <Receipt className="h-5 w-5 text-primary" />
            Compra {purchase.invoiceId || purchase.id.slice(-6).toUpperCase()}
            {isVoided ? (
              <Badge variant="lightRed">Anulada</Badge>
            ) : (
              <Badge variant="success">Registrada</Badge>
            )}
          </DialogTitle>
          <DialogDescription>{purchase.supplierName || "Proveedor sin nombre"}</DialogDescription>
        </DialogHeader>

        {isVoided && (
          <div role="note" className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            <Ban className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-0.5">
              <p className="font-semibold">Compra anulada</p>
              <p>Motivo: {text(purchase.voidReason) || "—"}</p>
              <p className="text-xs">
                {text(purchase.voidedByName) || "—"} · {formatInstant(purchase.voidedAt)}
              </p>
              <p className="text-xs">No cuenta en reportes; su stock se restó y sus salidas de caja tienen contra-asiento.</p>
            </div>
          </div>
        )}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Fecha</dt>
            <dd className="font-medium">{formatInstant(purchase.invoiceDate)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Método</dt>
            <dd className="font-medium">{purchase.paymentMethod || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Vencimiento</dt>
            <dd className="font-medium">{isCredit && dueKey ? formatDayKey(dueKey, "dd/MM/yyyy") : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Registró</dt>
            <dd className="font-medium">{author || "—"}</dd>
          </div>
        </dl>

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>Artículo</TableHead>
                <TableHead className="text-right">Cantidad</TableHead>
                <TableHead className="text-right">Costo</TableHead>
                <TableHead className="text-right">P. venta capturado</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-16 text-center text-muted-foreground">La compra no tiene artículos.</TableCell>
                </TableRow>
              ) : (
                lines.map((line, i) => {
                  const qty = toNumber(line.quantity);
                  const cost = toNumber(line.purchasePrice);
                  const sale = toNumber(line.sellingPrice);
                  return (
                    <TableRow key={`${line.inventoryItemId ?? "linea"}-${i}`}>
                      <TableCell className="font-medium">{line.itemName || "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{qty}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCurrency(cost)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {sale > 0 ? formatCurrency(sale) : <span className="text-xs text-muted-foreground">Sin cambio</span>}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatCurrency(line.subtotal !== undefined ? toNumber(line.subtotal) : qty * cost)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 text-sm">
            <p className="text-xs text-muted-foreground">Nota</p>
            <p className="whitespace-pre-wrap">{note || "—"}</p>
          </div>
          <dl className="grid w-full grid-cols-2 gap-x-4 gap-y-1 text-sm sm:w-64">
            <dt className="text-muted-foreground">IVA de la factura</dt>
            <dd className="text-right tabular-nums">{amounts.taxes > 0 ? formatCurrency(amounts.taxes) : "—"}</dd>
            <dt className="font-semibold">Total</dt>
            <dd className={`text-right text-lg font-black tabular-nums ${isVoided ? "line-through text-muted-foreground" : ""}`}>
              {formatCurrency(amounts.total)}
            </dd>
          </dl>
        </div>

        {payableId && (
          <section aria-labelledby="payable-title" className="space-y-2 rounded-lg border p-3">
            <h3 id="payable-title" className="text-sm font-bold">Cuenta por pagar</h3>
            {payable.status === "loading" && (
              <div className="space-y-2">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-5 w-1/2" />
              </div>
            )}
            {payable.status === "missing" && <p className="text-sm text-muted-foreground">La cuenta por pagar de esta compra ya no existe.</p>}
            {payable.status === "error" && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <p className="text-destructive">No se pudo cargar la cuenta por pagar.</p>
                <Button type="button" variant="outline" size="sm" onClick={() => setRetry((n) => n + 1)}>
                  <RotateCw className="mr-1.5 h-3.5 w-3.5" /> Reintentar
                </Button>
              </div>
            )}
            {payable.status === "ready" && (
              <>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
                  <span>Total: <strong className="tabular-nums">{formatCurrency(payable.state.total)}</strong></span>
                  <span>Pagado: <strong className="tabular-nums">{formatCurrency(payable.state.paid)}</strong></span>
                  <span>Pendiente: <strong className="tabular-nums text-amber-700">{formatCurrency(payable.state.pending)}</strong></span>
                  <Badge variant={payable.state.status === "Pagado" ? "success" : payable.state.status === "Cancelado" ? "lightRed" : "waiting"}>
                    {PAYABLE_LABEL[payable.state.status]}
                  </Badge>
                  {payable.state.overdue && <Badge variant="lightRed">Vencida</Badge>}
                </div>
                {payable.payments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin pagos registrados.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fecha</TableHead>
                          <TableHead>Método</TableHead>
                          <TableHead>Registró</TableHead>
                          <TableHead>Nota</TableHead>
                          <TableHead className="text-right">Monto</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {payable.payments.map((p, i) => (
                          <TableRow key={i}>
                            <TableCell className="whitespace-nowrap text-xs">{p.date ? formatMx(p.date, "dd/MM/yyyy HH:mm") : "—"}</TableCell>
                            <TableCell className="text-xs">{p.method || "—"}</TableCell>
                            <TableCell className="text-xs">{p.userName || "—"}</TableCell>
                            <TableCell className="text-xs">{p.note || "—"}</TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">{formatCurrency(p.amount)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
