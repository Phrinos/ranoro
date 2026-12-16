// src/app/(app)/servicios/components/shared/daily-earnings.tsx
"use client";

import React, { useMemo } from "react";
import { TrendingUp, Wrench, DollarSign, CheckCircle2, type LucideIcon } from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import type { ServiceRecord } from "@/types";
import { serviceMetrics } from "@/lib/finance-metrics";

interface DailyEarningsProps {
  services: ServiceRecord[];
  /** services:view_profits: sin él la tarjeta de utilidad no se muestra. */
  showProfit: boolean;
  /** finances:view del personal: sin él no se ve «Cobrado hoy» (el Técnico no ve dinero). */
  showRevenue: boolean;
}

function Kpi({ label, value, icon: Icon }: { label: string; value: React.ReactNode; icon: LucideIcon }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:p-5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 space-y-1">
        <p className="type-eyebrow">{label}</p>
        <p className="type-figure break-words text-xl text-foreground sm:text-2xl">{value}</p>
      </div>
    </div>
  );
}

export function DailyEarnings({ services, showProfit, showRevenue }: DailyEarningsProps) {
  const stats = useMemo(() => {
    const delivered = services.filter((s) => s.status === "Entregado");
    let totalRevenue = 0;
    let totalProfit = 0;
    for (const s of delivered) {
      const m = serviceMetrics(s);
      totalRevenue += m.revenue;
      totalProfit += m.profit;
    }
    const inShop = services.filter((s) => s.status === "En Taller").length;
    const scheduled = services.filter((s) => s.status === "Agendado").length;
    return { totalRevenue, totalProfit, inShop, scheduled, deliveredCount: delivered.length };
  }, [services]);

  return (
    <div className={cn("grid grid-cols-2 gap-3", ["md:grid-cols-2", "md:grid-cols-3", "md:grid-cols-4"][Number(showRevenue) + Number(showProfit)])}>
      {showRevenue && <Kpi label="Cobrado hoy" value={formatCurrency(stats.totalRevenue)} icon={DollarSign} />}
      {showProfit && <Kpi label="Utilidad (sin IVA)" value={formatCurrency(stats.totalProfit)} icon={TrendingUp} />}
      <Kpi label="En Taller" value={stats.inShop} icon={Wrench} />
      <Kpi label="Entregados" value={stats.deliveredCount} icon={CheckCircle2} />
    </div>
  );
}
