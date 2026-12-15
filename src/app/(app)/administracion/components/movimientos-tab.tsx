// src/app/(app)/administracion/components/movimientos-tab.tsx
"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { TrendingUp, TrendingDown } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import {
  dayKeyFromPickerDate, mxDayKeysRange, mxMonthKey, pickerDateFromDayKey, shiftDayKey, shiftMonthKey,
} from "@/lib/date-mx";
import { buildMovementRows, summarizeDepositCash } from "@/lib/finance-reports";
import { round2 } from "@/lib/money";
import { inventoryCostsFrom } from "@/lib/services/finance.service";
import { combineMeta, useInventoryDocs, useRangeDocs, useReportServices } from "../hooks/use-finance-data";
import { ManualCashDialog } from "./dialogs/manual-cash-dialog";
import { DetallesReporteContent, type PickerRange } from "./detalles-reporte-content";

function currentMonthPickerRange(): PickerRange {
  const month = mxMonthKey();
  return {
    from: pickerDateFromDayKey(`${month}-01`),
    to: pickerDateFromDayKey(shiftDayKey(`${shiftMonthKey(month, 1)}-01`, -1)),
  };
}

export function MovimientosTab() {
  const permissions = usePermissions();
  const canManage = permissions.has("finances:manage_manual_entries");
  const [cashDialogOpen, setCashDialogOpen] = useState(false);
  const [cashDialogType, setCashDialogType] = useState<"Entrada" | "Salida">("Entrada");
  const [picker, setPicker] = useState<PickerRange | undefined>(currentMonthPickerRange);

  // El selector pinta días de calendario; el rango se arma con esos días en hora de CDMX (FIN-11).
  const range = useMemo(() => {
    if (!picker?.from) return null;
    const fromKey = dayKeyFromPickerDate(picker.from);
    return mxDayKeysRange(fromKey, picker.to ? dayKeyFromPickerDate(picker.to) : fromKey);
  }, [picker]);

  const services = useReportServices(range);
  const sales = useRangeDocs("sales", range);
  const purchases = useRangeDocs("purchases", range);
  const cash = useRangeDocs("cashDrawerTransactions", range);
  const inventory = useInventoryDocs();
  const meta = combineMeta(services.meta, sales.meta, purchases.meta, cash.meta, inventory.meta);

  const costs = useMemo(() => inventoryCostsFrom(inventory.items), [inventory.items]);
  const rows = useMemo(
    () =>
      range
        ? buildMovementRows({ services: services.docs, sales: sales.docs, purchases: purchases.docs, cash: cash.docs }, range, costs)
        : [],
    [range, services.docs, sales.docs, purchases.docs, cash.docs, costs],
  );

  const deposits = useMemo(() => {
    const cashSide = summarizeDepositCash(cash.docs);
    const retained = rows.filter((r) => r.retainedDeposit);
    return { ...cashSide, retained: round2(retained.reduce((sum, r) => sum + r.amount, 0)), retainedCount: retained.length };
  }, [cash.docs, rows]);

  const openDialog = (type: "Entrada" | "Salida") => {
    setCashDialogType(type);
    setCashDialogOpen(true);
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => openDialog("Entrada")}>
            <TrendingUp className="mr-1.5 h-4 w-4 text-success" aria-hidden />
            Registrar ingreso
          </Button>
          <Button variant="outline" size="sm" onClick={() => openDialog("Salida")}>
            <TrendingDown className="mr-1.5 h-4 w-4 text-destructive" aria-hidden />
            Registrar salida
          </Button>
        </div>
      )}

      <DetallesReporteContent rows={rows} meta={meta} dateRange={picker} onDateRangeChange={setPicker} costs={costs} deposits={deposits} />

      {canManage && <ManualCashDialog open={cashDialogOpen} defaultType={cashDialogType} onOpenChange={setCashDialogOpen} />}
    </div>
  );
}
