// src/app/(app)/administracion/components/dialogs/daily-cut-dialog.tsx
"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { formatCurrency, cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { Scissors, CheckCircle2 } from "lucide-react";
import { NetAmount } from "@/components/finance/figures";
import { formatDayKey } from "@/lib/date-mx";
import { cashCutExpectation, type CashDaySummary } from "@/lib/finance-reports";
import { financeService, FinanceError } from "@/lib/services/finance.service";
import type { User } from "@/types";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  dayKey: string;
  /** Lo que se ve en pantalla; al guardar se recalcula con los datos del servidor. */
  preview: CashDaySummary;
  currentUser: User | null;
}

const METHOD_LABELS = { cash: "Efectivo", card: "Tarjeta", transfer: "Transferencia" } as const;

export function DailyCutDialog({ open, onOpenChange, dayKey, preview, currentUser }: Props) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const [openingFloatRaw, setOpeningFloatRaw] = useState("");
  const [countedCashRaw, setCountedCashRaw] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const parsedFloat = openingFloatRaw.trim() === "" ? 0 : Number(openingFloatRaw);
  const parsedCounted = countedCashRaw.trim() === "" ? null : Number(countedCashRaw);
  const invalidFloat = !Number.isFinite(parsedFloat) || parsedFloat < 0;
  const invalidCounted = parsedCounted !== null && (!Number.isFinite(parsedCounted) || parsedCounted < 0);
  const expectation = cashCutExpectation({
    openingFloat: invalidFloat ? 0 : parsedFloat,
    cashNet: preview.cash.net,
    countedCash: invalidCounted ? null : parsedCounted,
  });

  const handleSave = async () => {
    if (!currentUser) {
      toast({ title: "No hay sesión activa", variant: "destructive" });
      return;
    }
    if (!permissions.has("finances:view")) {
      toast({ title: "Sin permiso", description: "No puedes cerrar el corte de caja.", variant: "destructive" });
      return;
    }
    if (invalidFloat || invalidCounted) {
      toast({ title: "Revisa los montos del arqueo", description: "El fondo y el efectivo contado deben ser mayores o iguales a $0.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const saved = await financeService.closeDailyCut(
        dayKey,
        { id: currentUser.id, name: currentUser.name, role: currentUser.role },
        { notes, openingFloat: parsedFloat, countedCash: parsedCounted },
      );
      const changed = saved.income !== preview.income || saved.expenses !== preview.expenses || saved.count !== preview.count;
      toast({
        title: "Corte cerrado",
        description: changed
          ? `Se guardó con los datos del servidor: neto ${formatCurrency(saved.net)} (${saved.count} movimientos).`
          : `Corte del ${formatDayKey(dayKey, "dd 'de' MMMM yyyy")}: neto ${formatCurrency(saved.net)}.`,
      });
      setOpeningFloatRaw("");
      setCountedCashRaw("");
      setNotes("");
      onOpenChange(false);
    } catch (e) {
      const description = e instanceof FinanceError
        ? e.message
        : "No se pudo leer el libro de caja del servidor (revisa la conexión). El corte no se guardó.";
      console.error("[corte] cerrar:", e);
      toast({ title: "El corte no se cerró", description, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scissors className="h-5 w-5" aria-hidden /> Cerrar corte del día
          </DialogTitle>
          <DialogDescription className="first-letter:uppercase">{formatDayKey(dayKey, "EEEE dd 'de' MMMM yyyy")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Ingresos", value: preview.income, tone: "text-success" },
              { label: "Egresos", value: preview.expenses, tone: "text-destructive" },
              { label: "Neto", value: preview.net, tone: preview.net < 0 ? "text-destructive" : "text-success" },
            ].map(({ label, value, tone }) => (
              <div key={label} className="rounded-md border bg-background p-3 text-center">
                <p className="type-eyebrow">{label}</p>
                <p className={cn("type-figure mt-1 text-lg", tone)}>{formatCurrency(value)}</p>
              </div>
            ))}
          </div>

          <div className="rounded-md border p-3 text-sm">
            <p className="type-eyebrow mb-2">Por método de pago</p>
            {(["cash", "card", "transfer"] as const).map((method) => {
              const b = preview[method];
              return (
                <div key={method} className="flex items-center justify-between border-b py-1.5 last:border-0">
                  <span className="text-muted-foreground">{METHOD_LABELS[method]}</span>
                  <NetAmount value={b.net} className="font-semibold" />
                </div>
              );
            })}
          </div>

          <div className="rounded-md border p-3 text-sm space-y-3">
            <p className="type-eyebrow">Arqueo de efectivo</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="cut-opening-float" className="text-xs">Fondo inicial ($)</Label>
                <Input
                  id="cut-opening-float"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={openingFloatRaw}
                  onChange={(e) => setOpeningFloatRaw(e.target.value)}
                  disabled={saving}
                  className="mt-1 text-right tabular-nums"
                  aria-invalid={invalidFloat}
                />
              </div>
              <div>
                <Label htmlFor="cut-counted-cash" className="text-xs">Efectivo contado (opcional)</Label>
                <Input
                  id="cut-counted-cash"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  placeholder="Al contar caja…"
                  value={countedCashRaw}
                  onChange={(e) => setCountedCashRaw(e.target.value)}
                  disabled={saving}
                  className="mt-1 text-right tabular-nums"
                  aria-invalid={invalidCounted}
                />
              </div>
            </div>
            <dl className="space-y-1 border-t pt-2 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">Efectivo esperado (fondo + neto efectivo)</dt>
                <dd className="font-semibold tabular-nums text-foreground">{formatCurrency(expectation.expectedCash)}</dd>
              </div>
              {expectation.cashDifference !== null && (
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Diferencia (contado − esperado)</dt>
                  <dd
                    className={cn(
                      "font-semibold tabular-nums",
                      expectation.cashDifference === 0
                        ? "text-success"
                        : expectation.cashDifference > 0
                          ? "text-info"
                          : "text-destructive",
                    )}
                  >
                    {expectation.cashDifference === 0
                      ? "Cuadrado ($0.00)"
                      : expectation.cashDifference > 0
                        ? `Sobrante +${formatCurrency(expectation.cashDifference)}`
                        : `Faltante −${formatCurrency(Math.abs(expectation.cashDifference))}`}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          <p className="text-sm text-muted-foreground text-center">
            {preview.count} movimientos. Al cerrar se vuelven a leer del servidor.
          </p>

          <div>
            <Label htmlFor="cut-notes" className="text-sm">Notas del corte (opcional)</Label>
            <Textarea
              id="cut-notes"
              placeholder="Observaciones, diferencias, notas…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="mt-1"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
          <Button onClick={handleSave} disabled={saving || invalidFloat || invalidCounted}>
            <CheckCircle2 className="mr-2 h-4 w-4" />
            {saving ? "Guardando…" : "Cerrar corte"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
