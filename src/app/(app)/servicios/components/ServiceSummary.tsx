// src/app/(app)/servicios/components/ServiceSummary.tsx
"use client";

import React, { useMemo } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";
import { Separator } from "@/components/ui/separator";
import type { Payment } from "@/types";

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
 */
export function ServiceSummary() {
  const { control } = useFormContext();
  const items = useWatch({ control, name: "serviceItems" }) as any[] | undefined;
  const watchedPayments = useWatch({ control, name: "payments" }) as Payment[] | undefined;

  const totalAmount = useMemo(
    () => (items ?? []).reduce((s, i) => s + toNumber(i?.sellingPrice), 0),
    [items]
  );

  const { costOfSupplies, workProfit } = useMemo(() => {
    const suppliesCost = (items ?? [])
      .flatMap((i) => (Array.isArray(i?.suppliesUsed) ? i.suppliesUsed : []))
      .reduce(
        (s, su) =>
          s + toNumber(su?.unitCost ?? su?.unitPrice) * toNumber(su?.quantity),
        0
      );

    // Ganancia = precio cliente directo menos costo de insumos (sin IVA)
    const profit = totalAmount - suppliesCost;

    return {
        costOfSupplies: suppliesCost,
        workProfit: profit
    };
  }, [totalAmount, items]);

  const payments = (watchedPayments ?? []).filter((p) => toNumber(p?.amount) !== 0);
  const totalPaid = payments.reduce((sum, p) => sum + toNumber(p.amount), 0);

  return (
    <Card className="h-full flex flex-col">
      <CardHeader>
        <CardTitle>Resumen y Pago</CardTitle>
      </CardHeader>

      <CardContent className="pt-0 flex flex-col space-y-4 grow">
        <div className="space-y-2 text-sm">
          <p className="font-medium">Pagos registrados</p>
          {payments.length > 0 ? (
            <ul className="space-y-1">
              {payments.map((p, index) => (
                <li key={p.id ?? index} className="flex justify-between gap-2">
                  <span className="text-muted-foreground">
                    {p.method || p.paymentMethod || "Pago"}
                    {p.folio ? ` · ${p.folio}` : ""}
                  </span>
                  <span className="font-medium">{formatCurrency(toNumber(p.amount))}</span>
                </li>
              ))}
              <li className="flex justify-between gap-2 border-t pt-1 font-semibold">
                <span>Total pagado</span>
                <span>{formatCurrency(totalPaid)}</span>
              </li>
            </ul>
          ) : (
            <p className="text-muted-foreground">Sin pagos registrados.</p>
          )}
          <p className="text-xs text-muted-foreground">
            Los pagos se capturan al cobrar, con «Entregar y Cobrar». Aquí solo se consultan.
          </p>
        </div>

        <div className="w-full mt-auto space-y-2 text-sm border-t pt-4">
          <div className="flex justify-between items-center text-lg font-bold">
            <span>Total del Servicio:</span>
            <span className="text-primary">{formatCurrency(totalAmount)}</span>
          </div>

          <Separator className="my-2" />

          <div className="flex justify-between items-center">
            <span className="text-muted-foreground">Costo Insumos:</span>
            <span className="font-medium text-red-600">-{formatCurrency(costOfSupplies)}</span>
          </div>

          <div className="flex justify-between items-center">
            <span className="font-semibold text-green-700">Ganancia:</span>
            <span className="font-medium text-green-600">{formatCurrency(workProfit)}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
