// src/app/(app)/servicios/components/ServiceSummary.tsx
"use client";

import React, { useMemo } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";
import type { Payment } from "@/types";
import { serviceMetrics } from "@/lib/finance-metrics";
import { round2, splitIva } from "@/lib/money";
import { depositPaid } from "@/lib/bodywork-flow";

const toNumber = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

/**
 * Total, costo y pagos de la orden. Los pagos son de solo lectura: el editor no los guarda (saveService nunca escribe
 * `payments`) y se capturan al cobrar, en el diálogo de «Entregar y Cobrar»; editables aquí se perderían sin aviso.
 * `savedPayments` son los de la orden en Firestore (en vivo): el formulario se hidrata una vez y no ve un anticipo
 * registrado después.
 */
export function ServiceSummary({ showProfit = false, savedPayments }: { showProfit?: boolean; savedPayments?: Payment[] }) {
  const { control } = useFormContext();
  const items = useWatch({ control, name: "serviceItems" }) as any[] | undefined;
  const formPayments = useWatch({ control, name: "payments" }) as Payment[] | undefined;
  const watchedPayments = savedPayments ?? formPayments;
  const status = useWatch({ control, name: "status" }) as string | undefined;

  const totalAmount = useMemo(
    () => (items ?? []).reduce((s, i) => s + toNumber(i?.sellingPrice), 0),
    [items]
  );

  // La misma utilidad que caja y reportes (D25): ingreso sin IVA − insumos − comisión de los pagos registrados.
  const { cost: costOfSupplies, profit: workProfit } = useMemo(
    () => serviceMetrics({ totalCost: totalAmount, serviceItems: items ?? [], payments: watchedPayments ?? [] }),
    [totalAmount, items, watchedPayments]
  );

  const payments = (watchedPayments ?? []).filter((p) => toNumber(p?.amount) !== 0);
  const totalPaid = payments.reduce((sum, p) => sum + toNumber(p.amount), 0);

  const { net, iva } = splitIva(totalAmount);
  // Antes de entregar, con anticipo: lo que falta cobrar (D30). Entregada o cancelada, el total a secas.
  const deposit = status !== "Entregado" && status !== "Cancelado" ? depositPaid({ payments: watchedPayments }) : 0;
  const showDeposit = deposit > 0;
  const balance = round2(totalAmount - deposit);

  return (
    <Card className="p-4 sm:p-5">
      <p className="type-eyebrow">Cobro</p>

      <dl className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm text-muted-foreground">
        {showDeposit && (
          <>
            <dt>Total de la orden</dt>
            <dd className="text-right font-medium tabular-nums text-foreground">{formatCurrency(totalAmount)}</dd>
          </>
        )}
        <dt>Base (sin IVA)</dt>
        <dd className="text-right tabular-nums">{formatCurrency(net)}</dd>
        <dt>IVA incluido</dt>
        <dd className="text-right tabular-nums">{formatCurrency(iva)}</dd>
        {showDeposit && (
          <>
            <dt>Anticipo recibido</dt>
            <dd className="text-right tabular-nums">−{formatCurrency(deposit)}</dd>
          </>
        )}
      </dl>

      <div className="mt-4 flex items-baseline justify-between gap-3 border-t pt-3">
        <span className="text-sm font-semibold">{showDeposit ? "Por cobrar al entregar" : "Total de la orden"}</span>
        <span className="type-figure text-2xl">{formatCurrency(showDeposit ? balance : totalAmount)}</span>
      </div>
      {showDeposit && balance < 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-warning">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          El anticipo es mayor que el total: corrige las piezas antes de entregar.
        </p>
      )}

      {showProfit && (
        <dl className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 border-t pt-3 text-sm">
          <dt className="text-muted-foreground">Costo de insumos</dt>
          <dd className="text-right tabular-nums text-muted-foreground">−{formatCurrency(costOfSupplies)}</dd>
          <dt className="font-semibold text-success">Utilidad (sin IVA)</dt>
          <dd className="text-right font-semibold tabular-nums text-success">{formatCurrency(workProfit)}</dd>
        </dl>
      )}

      <div className="mt-3 space-y-2 border-t pt-3 text-sm">
        <p className="font-medium">Pagos registrados</p>
        {payments.length > 0 ? (
          <ul className="space-y-1">
            {payments.map((p, index) => (
              <li key={p.id ?? index} className="flex justify-between gap-2">
                <span className="min-w-0 text-muted-foreground">
                  {p.method || p.paymentMethod || "Pago"}
                  {p.folio ? ` · ${p.folio}` : ""}
                </span>
                <span className="font-medium tabular-nums">{formatCurrency(toNumber(p.amount))}</span>
              </li>
            ))}
            <li className="flex justify-between gap-2 border-t pt-1 font-semibold">
              <span>Total pagado</span>
              <span className="tabular-nums">{formatCurrency(totalPaid)}</span>
            </li>
          </ul>
        ) : (
          <p className="text-muted-foreground">Sin pagos registrados.</p>
        )}
        <p className="text-xs text-subtle-foreground">
          Los pagos se capturan al cobrar, con «Entregar y Cobrar». Aquí solo se consultan.
        </p>
      </div>
    </Card>
  );
}
