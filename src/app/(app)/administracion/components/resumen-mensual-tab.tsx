// src/app/(app)/administracion/components/resumen-mensual-tab.tsx
"use client";

import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertTriangle, HandCoins } from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import { monthOptions, mxMonthRange } from "@/lib/date-mx";
import { summarizeDepositCash, summarizeMonth } from "@/lib/finance-reports";
import { StatCard, signTone } from "@/components/finance/figures";
import { combineMeta, useFixedExpenses, usePayrollRows, useRangeDocs, useReportServices } from "@/hooks/use-finance-data";
import { DataStatus } from "./data-status";

interface Line {
  label: string;
  value: number;
  note?: string;
  tone: "income" | "expense" | "muted" | "total";
}

export function ResumenMensualTab() {
  const options = useMemo(() => monthOptions(12), []);
  const [month, setMonth] = useState(options[0].value);
  const range = useMemo(() => mxMonthRange(month), [month]);

  const services = useReportServices(range);
  const sales = useRangeDocs("sales", range);
  const purchases = useRangeDocs("purchases", range);
  const cash = useRangeDocs("cashDrawerTransactions", range);
  const { users, meta: usersMeta } = usePayrollRows();
  const { expenses, meta: expensesMeta } = useFixedExpenses();
  const meta = combineMeta(services.meta, sales.meta, purchases.meta, cash.meta, usersMeta, expensesMeta);

  const k = useMemo(
    () =>
      summarizeMonth(
        { services: services.docs, sales: sales.docs, purchases: purchases.docs, cash: cash.docs, fixedExpenses: expenses, users },
        range,
      ),
    [services.docs, sales.docs, purchases.docs, cash.docs, expenses, users, range],
  );
  const deposits = useMemo(() => summarizeDepositCash(cash.docs), [cash.docs]);

  const lines: Line[] = [
    { label: "Ingresos por servicios (con IVA)", value: k.serviceRevenue, note: `${k.serviceCount} órdenes entregadas`, tone: "income" },
    {
      label: "Anticipos retenidos (cancelaciones)",
      value: k.retainedDeposits,
      note: `${k.retainedDepositCount === 1 ? "1 orden cancelada" : `${k.retainedDepositCount} órdenes canceladas`} con la pintura ya pedida · con IVA; la utilidad lo cuenta sin IVA`,
      tone: "income",
    },
    { label: "Ingresos por ventas PDV (con IVA)", value: k.saleRevenue, note: `${k.saleCount} ventas`, tone: "income" },
    { label: "Ingresos manuales", value: k.manualIncome, note: "Entradas de caja que no vienen de una orden o venta", tone: "income" },
    { label: "Total de ingresos (con IVA)", value: k.totalRevenue, note: "Las ventas a crédito cuentan completas el día de la venta; su saldo pendiente está en Crédito de clientes", tone: "total" },
    { label: "IVA trasladado (16%)", value: -k.ivaTrasladado, note: "Se cobra por cuenta del SAT: no es ingreso del taller", tone: "muted" },
    { label: "Ingresos sin IVA", value: k.revenueNet, tone: "total" },
    { label: "Compras / insumos", value: -k.purchaseCost, note: `${k.purchaseCount} compras · se resta su IVA solo si la compra lo trae desglosado`, tone: "expense" },
    { label: "Comisiones de tarjeta", value: -k.cardFees, tone: "expense" },
    { label: "Sueldos / nómina", value: -k.payroll, note: `${k.staffCount} personas con sueldo · sueldos vigentes hoy`, tone: "expense" },
    { label: "Gastos fijos (equivalente mensual)", value: -k.fixedTotal, note: "Gastos fijos activos hoy", tone: "expense" },
    { label: "Salidas manuales", value: -k.manualExpenses, tone: "expense" },
  ];

  const margin = k.revenueNet > 0 ? ((k.netProfit / k.revenueNet) * 100).toFixed(1) : "0";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Resumen del mes</h2>
          <p className="text-sm text-muted-foreground">Estado de resultados estimado del mes, sin IVA.</p>
        </div>
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger className="w-[200px]" aria-label="Mes"><SelectValue /></SelectTrigger>
          <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      <DataStatus meta={meta} what="los datos del mes" />

      {k.payrollOverlap && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertTitle>La nómina puede estar contándose dos veces</AlertTitle>
          <AlertDescription>
            Hay sueldos registrados en Personal y además nómina en Gastos Fijos o en salidas de caja («Pago de nómina»).
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Ingresos sin IVA" tone="success" loading={!meta.loaded} value={formatCurrency(k.revenueNet)} caption="Total de ingresos menos el IVA trasladado" />
        <StatCard label="Total egresos" tone="destructive" loading={!meta.loaded} value={formatCurrency(k.totalExpenses)} caption="Compras, comisiones, nómina, gastos fijos y salidas" />
        <StatCard
          label="Utilidad neta · sin IVA"
          tone={signTone(k.netProfit)}
          loading={!meta.loaded}
          value={formatCurrency(k.netProfit)}
          caption={`Margen sobre ingresos sin IVA: ${margin}%`}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Desglose</CardTitle>
          <CardDescription>
            Cada peso cuenta una vez: los cobros de órdenes y ventas ya van en sus líneas; el IVA trasladado se resta antes de la utilidad.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="space-y-1">
            {lines.map(({ label, value, note, tone }) => (
              <div key={label} className={cn("flex items-center justify-between gap-3 border-b py-2.5 last:border-0", tone === "total" && "rounded-md bg-muted px-3")}>
                <dt>
                  <span className={cn("block text-sm", tone === "total" ? "font-semibold" : "font-medium")}>{label}</span>
                  {note && <span className="block text-xs text-muted-foreground">{note}</span>}
                </dt>
                <dd
                  className={cn(
                    "text-sm font-semibold tabular-nums",
                    tone === "income" && "text-success",
                    tone === "expense" && "text-destructive",
                    tone === "muted" && "text-muted-foreground",
                  )}
                >
                  {value < 0 ? "-" : ""}
                  {formatCurrency(Math.abs(value))}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-2 flex items-center justify-between gap-3 border-t-2 pt-3">
            <p className="text-base font-semibold">Utilidad neta del mes (sin IVA)</p>
            <p className={cn("type-figure text-xl", k.netProfit >= 0 ? "text-success" : "text-destructive")}>{formatCurrency(k.netProfit)}</p>
          </div>
        </CardContent>
      </Card>

      {deposits.collectedCount + deposits.refundedCount > 0 && (
        <Alert variant="info">
          <HandCoins className="h-4 w-4" aria-hidden />
          <AlertTitle>Anticipos del mes, aparte del resultado</AlertTitle>
          <AlertDescription>
            {deposits.collectedCount === 0
              ? "No entraron anticipos"
              : `Entraron ${formatCurrency(deposits.collected)} de ${deposits.collectedCount === 1 ? "1 anticipo" : `${deposits.collectedCount} anticipos`}`}
            {deposits.refundedCount > 0
              ? ` y se devolvieron ${formatCurrency(deposits.refunded)} (${deposits.refundedCount === 1 ? "1 devolución" : `${deposits.refundedCount} devoluciones`})`
              : ""}
            . No suman aquí: el anticipo cuenta como ingreso cuando la orden se entrega, o como anticipo retenido si se cancela con la pintura pedida.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
