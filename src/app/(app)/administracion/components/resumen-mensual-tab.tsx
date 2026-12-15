// src/app/(app)/administracion/components/resumen-mensual-tab.tsx
"use client";

import React, { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle } from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import { monthOptions, mxMonthRange } from "@/lib/date-mx";
import { summarizeMonth } from "@/lib/finance-reports";
import { combineMeta, useFixedExpenses, useRangeDocs, useReportServices, useUsers } from "../hooks/use-finance-data";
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
  const { users, meta: usersMeta } = useUsers();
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
    { label: "Total cobrado", value: k.totalRevenue, tone: "total" },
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
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h3 className="text-lg font-bold">Resumen Financiero</h3>
          <p className="text-sm text-muted-foreground">Estado de resultados estimado del mes, sin IVA.</p>
        </div>
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger className="w-[200px] bg-white border-slate-200" aria-label="Mes"><SelectValue /></SelectTrigger>
          <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      <DataStatus meta={meta} what="los datos del mes" />

      {k.payrollOverlap && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Hay sueldos registrados en Personal y además nómina en Gastos Fijos o en salidas de caja («Pago de nómina»): la nómina
            puede estar contándose dos veces.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: "Ingresos sin IVA", value: k.revenueNet, color: "text-emerald-600", bg: "bg-emerald-50 border-emerald-200" },
          { label: "Total egresos", value: k.totalExpenses, color: "text-red-600", bg: "bg-red-50 border-red-200" },
          {
            label: "Utilidad neta (sin IVA)",
            value: k.netProfit,
            color: k.netProfit >= 0 ? "text-emerald-600" : "text-red-600",
            bg: k.netProfit >= 0 ? "bg-emerald-50 border-emerald-200" : "bg-red-50 border-red-200",
          },
        ].map(({ label, value, color, bg }) => (
          <Card key={label} className={`border ${bg}`}>
            <CardContent className="p-5">
              <p className={`text-2xl font-black ${color}`}>{meta.loaded ? formatCurrency(value) : "—"}</p>
              <p className="text-xs text-muted-foreground uppercase tracking-wide mt-0.5">{label}</p>
              {label === "Utilidad neta (sin IVA)" && <p className="text-xs text-muted-foreground mt-1">Margen sobre ingresos sin IVA: {margin}%</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Desglose</CardTitle>
          <CardDescription>
            Cada peso cuenta una vez: los cobros de órdenes y ventas ya van en sus líneas; el IVA trasladado se resta antes de la utilidad.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {lines.map(({ label, value, note, tone }) => (
              <div key={label} className={cn("flex items-center justify-between gap-2 py-2 border-b last:border-0", tone === "total" && "bg-muted/30 px-2 rounded")}>
                <div>
                  <p className={cn("text-sm", tone === "total" ? "font-bold" : "font-medium")}>{label}</p>
                  {note && <p className="text-[11px] text-muted-foreground">{note}</p>}
                </div>
                <p
                  className={cn(
                    "font-bold text-sm tabular-nums",
                    tone === "income" && "text-emerald-600",
                    tone === "expense" && "text-red-600",
                    tone === "muted" && "text-muted-foreground",
                  )}
                >
                  {value < 0 ? "-" : ""}
                  {formatCurrency(Math.abs(value))}
                </p>
              </div>
            ))}
            <div className="flex items-center justify-between gap-2 pt-3 border-t-2 border-foreground/10">
              <p className="font-black text-base">Utilidad neta del mes (sin IVA)</p>
              <p className={cn("font-black text-xl tabular-nums", k.netProfit >= 0 ? "text-emerald-600" : "text-red-600")}>{formatCurrency(k.netProfit)}</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
