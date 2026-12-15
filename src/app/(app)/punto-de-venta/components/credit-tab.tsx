// src/app/(app)/punto-de-venta/components/credit-tab.tsx
"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, HandCoins, Users, Receipt, Wallet } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, cn } from "@/lib/utils";
import { round2, toNumber } from "@/lib/money";
import { formatMx, parseAnyDate } from "@/lib/date-mx";
import { formatPhoneDisplay } from "@/lib/constants/business";
import { saleCreditState, summarizeCustomerCredit, type CreditPaymentRecord, type CustomerCreditSummary } from "@/lib/pos/sale-math";
import { usePermissions } from "@/hooks/usePermissions";
import { useOpenCreditSales } from "../hooks/use-pos-data";
import { CreditPaymentDialog, type CreditPaymentTarget } from "./dialogs/credit-payment-dialog";

/** Tope de la consulta de créditos abiertos en `saleService.onOpenCreditSales`. */
const OPEN_CREDIT_LIMIT = 500;

type CreditSale = CustomerCreditSummary["sales"][number];

const saleFolio = (id: string) => (id.startsWith("RNR-") ? id : id.slice(-6).toUpperCase());

const dateLabel = (value: unknown, pattern = "dd/MM/yy"): string => {
  const d = parseAnyDate(value);
  return d ? formatMx(d, pattern) : "—";
};

const creditPaymentsOf = (sale: CreditSale): CreditPaymentRecord[] =>
  Array.isArray(sale.creditPayments) ? (sale.creditPayments as CreditPaymentRecord[]) : [];

function CustomerSales({
  summary,
  canCollect,
  onCollect,
}: {
  summary: CustomerCreditSummary;
  canCollect: boolean;
  onCollect: (sale: CreditSale) => void;
}) {
  return (
    <div className="space-y-3 bg-muted/20 px-4 py-3">
      {summary.sales.map((sale) => {
        const credit = saleCreditState(sale);
        const payments = creditPaymentsOf(sale);
        return (
          <div key={sale.id} className="rounded-xl border bg-white p-3 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-x-4 gap-y-1 text-sm flex-1 min-w-0">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Folio</p>
                  <p className="font-mono text-xs">{saleFolio(sale.id)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Fecha</p>
                  <p>{dateLabel(sale.saleDate)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Total</p>
                  <p className="tabular-nums">{formatCurrency(toNumber(sale.totalAmount))}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">A crédito</p>
                  <p className="tabular-nums">{formatCurrency(credit.credit)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Abonado</p>
                  <p className="tabular-nums">{formatCurrency(credit.paid)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Pendiente</p>
                  <p className="tabular-nums font-bold text-amber-700">{formatCurrency(credit.pending)}</p>
                </div>
              </div>
              {canCollect && (
                <Button size="sm" className="gap-1.5 shrink-0" onClick={() => onCollect(sale)}>
                  <HandCoins className="h-4 w-4" /> Registrar abono
                </Button>
              )}
            </div>
            {payments.length > 0 ? (
              <ul className="border-t pt-2 space-y-1 text-xs text-muted-foreground">
                {payments.map((p, i) => (
                  <li key={p.id || i} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {dateLabel(p.date, "dd/MM/yy HH:mm")} · {p.method}
                      {p.folio ? ` · Folio ${p.folio}` : ""}
                      {p.userName ? ` · ${p.userName}` : ""}
                      {p.note ? ` · ${p.note}` : ""}
                    </span>
                    <span className="tabular-nums font-semibold text-foreground">{formatCurrency(toNumber(p.amount))}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-t pt-2 text-xs text-muted-foreground">Sin abonos todavía.</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function CreditTab() {
  const permissions = usePermissions();
  const canView = permissions.has("pos:view_sales");
  const canCollect = permissions.has("pos:create_sale");
  const { sales, loaded, error } = useOpenCreditSales(canView);

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [target, setTarget] = useState<CreditPaymentTarget | null>(null);
  const [payOpen, setPayOpen] = useState(false);

  const summaries = useMemo(() => summarizeCustomerCredit(sales), [sales]);
  const kpis = useMemo(
    () => ({
      pending: round2(summaries.reduce((s, c) => s + c.pending, 0)),
      customers: summaries.length,
      openSales: summaries.reduce((s, c) => s + c.sales.length, 0),
    }),
    [summaries],
  );

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const openPayment = (summary: CustomerCreditSummary, sale: CreditSale) => {
    setTarget({ saleId: sale.id, folio: saleFolio(sale.id), customerName: summary.name, pending: sale.pending });
    setPayOpen(true);
  };

  if (!canView) {
    return <p className="py-12 text-center text-muted-foreground">No tienes permiso para ver las ventas a crédito.</p>;
  }

  const kpiCards = [
    { label: "Crédito pendiente", value: formatCurrency(kpis.pending), icon: Wallet, color: "text-amber-700" },
    { label: "Clientes con saldo", value: String(kpis.customers), icon: Users },
    { label: "Ventas abiertas", value: String(kpis.openSales), icon: Receipt },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {kpiCards.map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="shadow-xs">
            <CardContent className="p-4 flex items-center gap-3">
              <Icon className="h-5 w-5 text-muted-foreground shrink-0" />
              <div>
                {loaded ? <p className={cn("text-xl font-black", color)}>{value}</p> : <Skeleton className="h-7 w-24" />}
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide mt-0.5">{label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">Las ventas a crédito no se facturan en línea.</p>
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {loaded && sales.length >= OPEN_CREDIT_LIMIT && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Se muestran las primeras {OPEN_CREDIT_LIMIT} ventas con saldo; puede haber más.
        </p>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="w-10"><span className="sr-only">Desplegar</span></TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Teléfono</TableHead>
                  <TableHead className="text-center">Ventas</TableHead>
                  <TableHead className="text-right">Vendido a crédito</TableHead>
                  <TableHead className="text-right">Abonado</TableHead>
                  <TableHead className="text-right">Pendiente</TableHead>
                  <TableHead>Venta más vieja</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!loaded ? (
                  Array.from({ length: 4 }, (_, i) => (
                    <TableRow key={`skeleton-${i}`}>
                      <TableCell colSpan={8}><Skeleton className="h-6 w-full" /></TableCell>
                    </TableRow>
                  ))
                ) : summaries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                      <HandCoins className="mx-auto h-8 w-8 mb-2 opacity-20" />
                      {error ? "No se pudo cargar la lista." : "Nadie tiene saldo pendiente."}
                    </TableCell>
                  </TableRow>
                ) : (
                  summaries.map((summary) => {
                    const isOpen = expanded.has(summary.key);
                    const panelId = `credit-${summary.key.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
                    return (
                      <React.Fragment key={summary.key}>
                        <TableRow className="hover:bg-muted/40">
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => toggle(summary.key)}
                              aria-expanded={isOpen}
                              aria-controls={panelId}
                              aria-label={`${isOpen ? "Ocultar" : "Ver"} las ventas de ${summary.name}`}
                            >
                              {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </Button>
                          </TableCell>
                          <TableCell className="font-semibold">{summary.name}</TableCell>
                          <TableCell className="text-sm text-muted-foreground whitespace-nowrap">{formatPhoneDisplay(summary.phone) || "—"}</TableCell>
                          <TableCell className="text-center">{summary.sales.length}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCurrency(summary.credit)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCurrency(summary.paid)}</TableCell>
                          <TableCell className="text-right tabular-nums font-bold text-amber-700">{formatCurrency(summary.pending)}</TableCell>
                          <TableCell className="text-sm whitespace-nowrap">{dateLabel(summary.sales[0]?.saleDate)}</TableCell>
                        </TableRow>
                        {isOpen && (
                          <TableRow id={panelId} className="hover:bg-transparent">
                            <TableCell colSpan={8} className="p-0">
                              <CustomerSales summary={summary} canCollect={canCollect} onCollect={(sale) => openPayment(summary, sale)} />
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <CreditPaymentDialog open={payOpen} onOpenChange={setPayOpen} target={target} />
    </div>
  );
}
