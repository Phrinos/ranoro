// src/app/(app)/punto-de-venta/components/pos-kpis.tsx
"use client";

import React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Package, Wrench, AlertTriangle, XCircle, DollarSign, type LucideIcon } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";

interface PosKpisProps {
  kpis: {
    totalProducts: number;
    totalServices: number;
    lowStock: number;
    outOfStock: number;
    inventoryValue: number;
    inventorySaleValue: number;
  };
}

// Misma norma que el Tablero y Caja: tarjeta blanca, eyebrow y cifra en foreground; color solo cuando hay que actuar.
function KpiCard({ icon: Icon, label, value, tone, className }: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  tone?: string;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardContent className="space-y-2 p-4">
        <p className="type-eyebrow flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden /> {label}
        </p>
        <p className={cn("type-figure text-2xl text-foreground", tone)}>{value}</p>
      </CardContent>
    </Card>
  );
}

export function PosKpis({ kpis }: PosKpisProps) {
  const canViewCosts = usePermissions().has("inventory:view_costs");
  return (
    <div className={`grid grid-cols-2 sm:grid-cols-3 gap-3 ${canViewCosts ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
      <KpiCard icon={Package} label="Productos" value={kpis.totalProducts} />
      <KpiCard icon={Wrench} label="Servicios" value={kpis.totalServices} />
      <KpiCard icon={AlertTriangle} label="Stock bajo" value={kpis.lowStock} tone={kpis.lowStock > 0 ? "text-warning" : undefined} />
      <KpiCard icon={XCircle} label="Sin stock (≤ 0)" value={kpis.outOfStock} tone={kpis.outOfStock > 0 ? "text-destructive" : undefined} />
      <Card className="col-span-2 sm:col-span-1">
        <CardContent className="space-y-2 p-4">
          <p className="type-eyebrow flex items-center gap-1.5">
            <DollarSign className="h-3.5 w-3.5 text-muted-foreground" aria-hidden /> Inventario
          </p>
          {canViewCosts && (
            <div>
              <p className="type-figure text-2xl text-foreground">{formatCurrency(kpis.inventoryValue)}</p>
              <p className="text-xs text-muted-foreground">Valor a costo</p>
            </div>
          )}
          <div className={canViewCosts ? "border-t pt-2" : ""}>
            <p className={cn("type-figure text-foreground", canViewCosts ? "text-lg" : "text-2xl")}>{formatCurrency(kpis.inventorySaleValue)}</p>
            <p className="text-xs text-muted-foreground">Valor a venta</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
