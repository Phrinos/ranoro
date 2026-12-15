// src/app/(app)/administracion/components/dialogs/daily-cut-dialog.tsx
"use client";

import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { formatCurrency, cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { Scissors, CheckCircle2 } from "lucide-react";
import { formatDayKey } from "@/lib/date-mx";
import type { CashDaySummary } from "@/lib/finance-reports";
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
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!currentUser) {
      toast({ title: "No hay sesión activa", variant: "destructive" });
      return;
    }
    if (!permissions.has("finances:view")) {
      toast({ title: "Sin permiso", description: "No puedes cerrar el corte de caja.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const saved = await financeService.closeDailyCut(dayKey, { id: currentUser.id, name: currentUser.name, role: currentUser.role }, notes);
      const changed = saved.income !== preview.income || saved.expenses !== preview.expenses || saved.count !== preview.count;
      toast({
        title: "Corte cerrado",
        description: changed
          ? `Se guardó con los datos del servidor: neto ${formatCurrency(saved.net)} (${saved.count} movimientos).`
          : `Corte del ${formatDayKey(dayKey, "dd 'de' MMMM yyyy")}: neto ${formatCurrency(saved.net)}.`,
      });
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
            <Scissors className="h-5 w-5 text-primary" /> Cerrar corte del día
          </DialogTitle>
          <DialogDescription className="first-letter:uppercase">{formatDayKey(dayKey, "EEEE dd 'de' MMMM yyyy")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Ingresos", value: preview.income, color: "text-emerald-600" },
              { label: "Egresos", value: preview.expenses, color: "text-red-600" },
              { label: "Neto", value: preview.net, color: preview.net >= 0 ? "text-emerald-600" : "text-red-600" },
            ].map(({ label, value, color }) => (
              <div key={label} className="bg-muted/50 rounded-xl p-3 text-center border">
                <p className={cn("text-lg font-black", color)}>{formatCurrency(value)}</p>
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide mt-0.5">{label}</p>
              </div>
            ))}
          </div>

          <div className="space-y-1 text-sm border rounded-xl p-3">
            <p className="font-semibold text-xs text-muted-foreground uppercase tracking-wide mb-2">Por método de pago</p>
            {(["cash", "card", "transfer"] as const).map((method) => {
              const b = preview[method];
              return (
                <div key={method} className="flex justify-between items-center py-1 border-b last:border-0">
                  <span className="text-muted-foreground">{METHOD_LABELS[method]}</span>
                  <span className={cn("font-bold", b.net >= 0 ? "text-emerald-600" : "text-red-600")}>{formatCurrency(b.net)}</span>
                </div>
              );
            })}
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
          <Button onClick={handleSave} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700 text-white">
            <CheckCircle2 className="mr-2 h-4 w-4" />
            {saving ? "Guardando…" : "Cerrar corte"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
