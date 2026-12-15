// src/app/(app)/administracion/components/dialogs/reason-dialog.tsx
"use client";

import React, { useState } from "react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  /** Si lanza, el diálogo sigue abierto y muestra el mensaje. */
  onConfirm: (reason: string) => Promise<void>;
}

/** Confirmación con motivo obligatorio para cancelar, anular, revertir o reabrir. */
export function ReasonDialog({ open, onOpenChange, title, description, confirmLabel, onConfirm }: Props) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = (v: boolean) => {
    if (busy) return;
    if (!v) {
      setReason("");
      setError(null);
    }
    onOpenChange(v);
  };

  const submit = async () => {
    if (!reason.trim()) {
      setError("Escribe el motivo.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      setReason("");
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar la acción.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={close}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="reason-text">Motivo *</Label>
          <Textarea id="reason-text" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} disabled={busy} aria-invalid={!!error} aria-describedby={error ? "reason-error" : undefined} />
          {error && <p id="reason-error" role="alert" className="text-sm font-medium text-destructive">{error}</p>}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Volver</AlertDialogCancel>
          <Button variant="destructive" onClick={submit} disabled={busy}>
            {busy ? "Guardando…" : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
