// src/app/(app)/servicios/components/shared/history-summary.tsx
"use client";

import React, { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Wrench, DollarSign, TrendingUp, Wallet, CreditCard, Landmark } from "lucide-react";
import { formatCurrency, getPaymentMethodVariant } from "@/lib/utils";
import { serviceMetrics } from "@/lib/finance-metrics";
import { toNumber } from "@/lib/money";
import type { ServiceRecord, PaymentMethod } from "@/types";

const PAYMENT_ICONS: Partial<Record<PaymentMethod, React.ElementType>> = {
  Efectivo: Wallet,
  Tarjeta: CreditCard,
  "Tarjeta 3 MSI": CreditCard,
  "Tarjeta 6 MSI": CreditCard,
  Transferencia: Landmark,
  "Transferencia/Contadora": Landmark,
};

interface HistorySummaryProps {
  filteredServices: ServiceRecord[];
  /** services:view_profits: sin él no se muestra la utilidad. */
  showProfit: boolean;
}

/** Ingreso y utilidad con la misma fuente que Finanzas y el resumen diario (serviceMetrics, SRV-22). */
export function HistorySummary({ filteredServices, showProfit }: HistorySummaryProps) {
  const stats = useMemo(() => {
    const delivered = filteredServices.filter((s) => s.status === "Entregado");
    const count = delivered.length;

    let totalRevenue = 0;
    let totalProfit = 0;
    const byMethod = new Map<PaymentMethod, { count: number; total: number }>();

    delivered.forEach((s) => {
      const m = serviceMetrics(s);
      const rev = m.revenue;
      totalRevenue += rev;
      totalProfit += m.profit;

      if (s.payments && s.payments.length > 0) {
        s.payments.forEach((p) => {
          const key = p.method as PaymentMethod;
          const cur = byMethod.get(key) || { count: 0, total: 0 };
          byMethod.set(key, { count: cur.count + 1, total: cur.total + toNumber(p.amount) });
        });
      } else if (s.paymentMethod) {
        const key = s.paymentMethod;
        const cur = byMethod.get(key) || { count: 0, total: 0 };
        byMethod.set(key, { count: cur.count + 1, total: cur.total + rev });
      }
    });

    return { count, totalRevenue, totalProfit, byMethod };
  }, [filteredServices]);

  const methods = Array.from(stats.byMethod.entries());

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="space-y-2 rounded-lg border bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="type-eyebrow">Servicios en Periodo</p>
          <Wrench className="h-4 w-4 text-subtle-foreground" aria-hidden />
        </div>
        <p className="type-figure text-2xl text-foreground">{stats.count}</p>
      </div>

      <div className="space-y-2 rounded-lg border bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="type-eyebrow">Ingresos Totales</p>
          <DollarSign className="h-4 w-4 text-subtle-foreground" aria-hidden />
        </div>
        <p className="type-figure text-2xl text-foreground">{formatCurrency(stats.totalRevenue)}</p>
        {showProfit && (
          <p className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
            <TrendingUp className="h-3.5 w-3.5 text-success" aria-hidden />
            Utilidad (sin IVA):{" "}
            <span className="font-semibold text-success">{formatCurrency(stats.totalProfit)}</span>
          </p>
        )}
      </div>

      <div className="space-y-3 rounded-lg border bg-card p-4 sm:col-span-2 sm:p-5">
        <p className="type-eyebrow">Por Método de Pago</p>
        {methods.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {methods.map(([method, data]) => {
              const Ico = PAYMENT_ICONS[method] ?? Wallet;
              return (
                <Badge key={method} variant={getPaymentMethodVariant(method)} className="gap-1 text-sm">
                  <Ico className="h-3.5 w-3.5" aria-hidden />
                  {method}: <span className="font-semibold tabular-nums">{formatCurrency(data.total)}</span>
                </Badge>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Sin pagos registrados.</p>
        )}
      </div>
    </div>
  );
}
