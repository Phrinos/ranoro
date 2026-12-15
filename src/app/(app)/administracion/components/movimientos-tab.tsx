// src/app/(app)/administracion/components/movimientos-tab.tsx
"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { TrendingUp, TrendingDown } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import {
  dayKeyFromPickerDate, mxDayKeysRange, mxMonthKey, pickerDateFromDayKey, shiftDayKey, shiftMonthKey,
} from "@/lib/date-mx";
import { buildMovementRows } from "@/lib/finance-reports";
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

  const openDialog = (type: "Entrada" | "Salida") => {
    setCashDialogType(type);
    setCashDialogOpen(true);
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex gap-2 justify-end">
          <Button
            variant="outline"
            size="sm"
            className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:border-emerald-400 gap-1.5"
            onClick={() => openDialog("Entrada")}
          >
            <TrendingUp className="h-4 w-4" />
            Registrar Ingreso
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-red-300 text-red-700 hover:bg-red-50 hover:border-red-400 gap-1.5"
            onClick={() => openDialog("Salida")}
          >
            <TrendingDown className="h-4 w-4" />
            Registrar Salida
          </Button>
        </div>
      )}

      <DetallesReporteContent rows={rows} meta={meta} dateRange={picker} onDateRangeChange={setPicker} costs={costs} />

      {canManage && <ManualCashDialog open={cashDialogOpen} defaultType={cashDialogType} onOpenChange={setCashDialogOpen} />}
    </div>
  );
}
