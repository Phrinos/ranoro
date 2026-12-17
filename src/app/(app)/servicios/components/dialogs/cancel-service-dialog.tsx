// src/app/(app)/servicios/components/dialogs/cancel-service-dialog.tsx
"use client";

import React, { useState } from "react";
import { AlertTriangle, Ban, Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { buttonVariants } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import type { DepositCancellation } from "@/lib/bodywork-flow";

interface CancelServiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** La orden ya se entregó y cobró: la cancelación revierte caja y stock. */
  delivered: boolean;
  isQuote: boolean;
  /** D31: qué pasaría hoy con el anticipo, según la orden guardada (el servidor lo vuelve a decidir al cancelar). */
  deposit?: DepositCancellation | null;
  /** Resuelve cuando terminó; si lanza, el diálogo sigue abierto con el motivo escrito. */
  onConfirm: (reason: string) => Promise<void>;
}

/** «Cancelar orden» (SRV-11): un solo flujo, motivo obligatorio y textos que dicen lo que de verdad pasa. */
export function CancelServiceDialog({ open, onOpenChange, delivered, isQuote, deposit, onConfirm }: CancelServiceDialogProps) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setReason("");
  }

  const what = isQuote ? "la cotización" : "la orden";
  const description = delivered
    ? "La orden ya se entregó y cobró. Pasará a Cancelado: cada cobro y comisión de caja recibe hoy un contra-asiento (nada se borra) y los insumos regresan al inventario."
    : `${isQuote ? "La cotización" : "La orden"} pasará a Cancelado y se conserva en el historial.${deposit && deposit.deposit > 0 ? "" : " No mueve caja ni inventario."}`;
  const depositNotice = depositCancellationText(deposit, delivered);

  const confirm = async (event: React.MouseEvent) => {
    event.preventDefault();
    const why = reason.trim();
    if (!why || busy) return;
    setBusy(true);
    try {
      await onConfirm(why);
    } catch {
      // El aviso lo muestra quien llama; el diálogo sigue abierto para reintentar.
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Cancelar {what}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {depositNotice && (
          <p role="note" className="flex items-start gap-2 rounded-md border border-warning/25 bg-warning-soft px-3 py-2 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{depositNotice}</span>
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="cancel-service-reason">Motivo (obligatorio)</Label>
          <Textarea
            id="cancel-service-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Por qué se cancela…"
            rows={3}
            className="resize-none"
            disabled={busy}
          />
          <p className="text-xs text-muted-foreground">Queda en la orden y en la bitácora de auditoría.</p>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Volver</AlertDialogCancel>
          <AlertDialogAction
            onClick={confirm}
            disabled={busy || !reason.trim()}
            className={buttonVariants({ variant: "destructive" })}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Ban className="mr-2 h-4 w-4" aria-hidden />}
            {busy ? "Cancelando…" : `Cancelar ${what}`}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Lo que pasa con el anticipo al cancelar (D31), en palabras para el asesor; null sin anticipo. */
export function depositCancellationText(deposit: DepositCancellation | null | undefined, delivered = false): string | null {
  if (!deposit || !(deposit.deposit > 0)) return null;
  if (delivered && deposit.refund) {
    return `Al cancelar una orden entregada se anula la venta completa: también se devolverá el anticipo de ${formatCurrency(deposit.deposit)} con contra-asiento en caja.`;
  }
  if (deposit.refund) return `Se devolverá el anticipo de ${formatCurrency(deposit.deposit)} con contra-asiento en caja.`;
  return `El anticipo de ${formatCurrency(deposit.retained)} no se devuelve: la pintura ya se pidió. Cuenta como ingreso del taller hoy.`;
}

/** El aviso después de cancelar: qué pasó de verdad con el anticipo (lo decidió el servidor); null sin anticipo. */
export function depositCancellationResult(deposit: DepositCancellation | null | undefined): string | null {
  if (!deposit || !(deposit.deposit > 0)) return null;
  if (deposit.refund) return `Se devolvió el anticipo de ${formatCurrency(deposit.deposit)} con contra-asiento en caja.`;
  return `El anticipo de ${formatCurrency(deposit.retained)} no se devolvió: la pintura ya se había pedido. Cuenta como ingreso del taller hoy.`;
}
