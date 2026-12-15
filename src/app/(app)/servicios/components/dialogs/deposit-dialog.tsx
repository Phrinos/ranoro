// src/app/(app)/servicios/components/dialogs/deposit-dialog.tsx
"use client";

import React, { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency } from "@/lib/utils";
import { DEPOSIT_PAYMENT_METHODS, type DepositPaymentMethod } from "@/lib/bodywork-flow";
import { needsPaymentFolio } from "@/lib/pos/sale-math";
import { serviceService } from "@/lib/services";

export interface DepositRequest {
  requestId: string;
  method: DepositPaymentMethod;
  folio?: string;
  /** El importe que vio y cobró el cajero: si el total cambió en otra sesión, el servidor no registra otro. */
  expectedAmount: number;
}

interface DepositDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Total guardado de la orden y su anticipo (50 %): es lo que cobra el servidor. */
  total: number;
  amount: number;
  /** true: el anticipo quedó registrado (o ya lo estaba) y el diálogo se cierra. */
  onConfirm: (request: DepositRequest) => Promise<boolean>;
}

/** «Registrar anticipo» (D30): método y folio; el importe no se edita. */
export function DepositDialog({ open, onOpenChange, total, amount, onConfirm }: DepositDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      {open && (
        <DepositForm
          total={total}
          amount={amount}
          busy={busy}
          setBusy={setBusy}
          onCancel={() => onOpenChange(false)}
          onConfirm={onConfirm}
        />
      )}
    </Dialog>
  );
}

/** Se monta en cada apertura: la llave de la petición se toma una sola vez y la comparten los reintentos. */
function DepositForm({
  total,
  amount,
  busy,
  setBusy,
  onCancel,
  onConfirm,
}: {
  total: number;
  amount: number;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onCancel: () => void;
  onConfirm: (request: DepositRequest) => Promise<boolean>;
}) {
  const [requestId] = useState(() => serviceService.newServiceRequestId());
  const [method, setMethod] = useState<DepositPaymentMethod>("Efectivo");
  const [folio, setFolio] = useState("");
  const [touched, setTouched] = useState(false);
  const submittingRef = useRef(false);

  const folioRequired = needsPaymentFolio(method);
  const folioError = folioRequired && !folio.trim() ? `Escribe el folio o la referencia del pago con ${method.toLowerCase()}.` : null;

  const submit = async () => {
    setTouched(true);
    if (folioError || submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    try {
      const done = await onConfirm({ requestId, method, expectedAmount: amount, ...(folioRequired ? { folio: folio.trim() } : {}) });
      if (done) onCancel();
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Registrar anticipo</DialogTitle>
        <DialogDescription>
          El anticipo es el 50 % del total guardado de la orden. Entra a caja hoy y la orden pasa a «Autorizado».
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-2 rounded-md border bg-background p-3 text-sm">
          <dt className="text-muted-foreground">Total de la orden</dt>
          <dd className="text-right font-medium tabular-nums">{formatCurrency(total)}</dd>
          <dt className="font-semibold">Anticipo (50 %)</dt>
          <dd className="type-figure text-right text-xl">{formatCurrency(amount)}</dd>
        </dl>

        <div className="space-y-1">
          <Label htmlFor="deposit-method">Método de pago</Label>
          <Select value={method} onValueChange={(v) => setMethod(v as DepositPaymentMethod)} disabled={busy}>
            <SelectTrigger id="deposit-method">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEPOSIT_PAYMENT_METHODS.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {folioRequired && (
          <div className="space-y-1">
            <Label htmlFor="deposit-folio">Folio o referencia</Label>
            <Input
              id="deposit-folio"
              value={folio}
              onChange={(e) => setFolio(e.target.value)}
              onBlur={() => setTouched(true)}
              placeholder={method === "Tarjeta" ? "Folio del voucher" : "Referencia de la transferencia"}
              disabled={busy}
              aria-invalid={touched && !!folioError}
              aria-describedby={touched && folioError ? "deposit-folio-error" : undefined}
              autoComplete="off"
            />
            {touched && folioError && (
              <p id="deposit-folio-error" className="text-xs font-medium text-destructive">
                {folioError}
              </p>
            )}
          </div>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
        <Button type="button" onClick={() => void submit()} disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
          {busy ? "Registrando…" : `Registrar ${formatCurrency(amount)}`}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
