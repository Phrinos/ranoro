// src/app/(app)/servicios/components/dialogs/cancel-service-dialog.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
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

interface CancelServiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** La orden ya se entregó y cobró: la cancelación revierte caja y stock. */
  delivered: boolean;
  isQuote: boolean;
  /** Resuelve cuando terminó; si lanza, el diálogo sigue abierto con el motivo escrito. */
  onConfirm: (reason: string) => Promise<void>;
}

/** «Cancelar orden» (SRV-11): un solo flujo, motivo obligatorio y textos que dicen lo que de verdad pasa. */
export function CancelServiceDialog({ open, onOpenChange, delivered, isQuote, onConfirm }: CancelServiceDialogProps) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const what = isQuote ? "la cotización" : "la orden";
  const description = delivered
    ? "La orden ya se entregó y cobró. Pasará a Cancelado: cada cobro y comisión de caja recibe hoy un contra-asiento (nada se borra) y los insumos regresan al inventario."
    : `${isQuote ? "La cotización" : "La orden"} pasará a Cancelado y se conserva en el historial. No mueve caja ni inventario.`;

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
            className="bg-destructive hover:bg-destructive/90"
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {busy ? "Cancelando…" : `Cancelar ${what}`}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
