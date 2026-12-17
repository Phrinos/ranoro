// src/app/(app)/punto-de-venta/components/dialogs/payable-payment-dialog.tsx
"use client";

import React, { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { HandCoins } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { purchaseService } from "@/lib/services/purchase.service";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { SUPPLIER_PAYMENT_METHODS, payableState } from "@/lib/pos/purchase-math";
import { formatDayKey } from "@/lib/date-mx";
import { round2 } from "@/lib/money";
import { formatCurrency } from "@/lib/utils";
import type { PosPayableAccount } from "../../hooks/use-pos-data";

const paymentSchema = z.object({
  amount: z.coerce.number<string | number>().positive("El pago debe ser mayor a $0"),
  method: z.enum(SUPPLIER_PAYMENT_METHODS, { message: "Elige el método de pago" }),
  note: z.string().max(300, "Máximo 300 caracteres"),
});

type PaymentInput = z.input<typeof paymentSchema>;
type PaymentValues = z.output<typeof paymentSchema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** La cuenta como estaba al abrir; el servicio vuelve a leer el saldo dentro de la transacción. */
  account: PosPayableAccount | null;
}

/** Abono a una cuenta por pagar (FIN-V04). */
export function PayablePaymentDialog({ open, onOpenChange, account }: Props) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const lockRef = useRef(false);
  // Misma llave en cada reintento de esta apertura: si el primer intento sí se guardó, el servicio no paga dos veces.
  const requestIdRef = useRef<string | null>(null);

  const state = account ? payableState(account) : null;
  const pending = state?.pending ?? 0;

  const form = useForm<PaymentInput, unknown, PaymentValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { amount: "", method: undefined, note: "" },
  });
  const { isSubmitting } = form.formState;

  useEffect(() => {
    if (!open) {
      requestIdRef.current = null;
      return;
    }
    form.reset({ amount: pending > 0 ? pending : "", method: undefined, note: "" });
  }, [open, account?.id, pending, form]);

  const handleOpenChange = (next: boolean) => {
    if (!next && isSubmitting) return;
    onOpenChange(next);
  };

  const onSubmit = async (values: PaymentValues) => {
    if (!account || lockRef.current) return;
    if (!permissions.has("purchases:create")) {
      toast({ title: "Sin permiso", description: "No puedes registrar pagos a proveedores.", variant: "destructive" });
      return;
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      return;
    }
    const amount = round2(values.amount);
    if (amount > pending + 0.005) {
      form.setError("amount", { message: `No puede pasar del pendiente (${formatCurrency(pending)}).` });
      return;
    }
    lockRef.current = true;
    requestIdRef.current ??= purchaseService.newPaymentRequestId();
    try {
      const result = await purchaseService.payPayable(account.id, {
        requestId: requestIdRef.current,
        amount,
        method: values.method,
        note: values.note,
        actor: { id: currentUser.id, name: currentUser.name },
      });
      requestIdRef.current = null;
      toast({
        title: result.status === "Pagado" ? "Cuenta liquidada" : "Pago registrado",
        description:
          result.status === "Pagado"
            ? `${account.supplierName ?? "Proveedor"}: sin saldo pendiente.`
            : `Pagaste ${formatCurrency(amount)}. Saldo pendiente: ${formatCurrency(result.pending)}.`,
      });
      onOpenChange(false);
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      toast({ title: "No se registró el pago", description: posErrorMessage(e, "Intenta de nuevo."), variant: "destructive" });
    } finally {
      lockRef.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HandCoins className="h-5 w-5 text-primary" /> Pagar a proveedor
          </DialogTitle>
          <DialogDescription>En efectivo sale de caja; con transferencia o tarjeta no toca la caja.</DialogDescription>
        </DialogHeader>

        {account && state && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border bg-muted/30 p-3 text-sm">
            <dt className="text-muted-foreground">Proveedor</dt>
            <dd className="text-right font-medium">{account.supplierName || "—"}</dd>
            <dt className="text-muted-foreground">Factura</dt>
            <dd className="text-right tabular-nums text-xs">{account.invoiceId || "—"}</dd>
            <dt className="text-muted-foreground">Vence</dt>
            <dd className="flex items-center justify-end gap-1.5">
              {state.dueKey ? formatDayKey(state.dueKey, "dd/MM/yyyy") : "—"}
              {state.overdue && <Badge variant="lightRed" className="text-[10px]">Vencida</Badge>}
            </dd>
            <dt className="text-muted-foreground">Total</dt>
            <dd className="text-right tabular-nums">{formatCurrency(state.total)}</dd>
            <dt className="text-muted-foreground">Pagado</dt>
            <dd className="text-right tabular-nums">{formatCurrency(state.paid)}</dd>
            <dt className="font-semibold">Pendiente</dt>
            <dd className="text-right font-bold tabular-nums text-amber-700">{formatCurrency(state.pending)}</dd>
          </dl>
        )}

        <Form {...form}>
          <form onSubmit={(e) => void form.handleSubmit(onSubmit)(e)} className="space-y-4">
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Monto *</FormLabel>
                  <div className="flex gap-2">
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        inputMode="decimal"
                        containerClassName="text-right tabular-nums"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value === undefined ? "" : String(field.value)}
                        onChange={(e) => field.onChange(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </FormControl>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => form.setValue("amount", pending, { shouldValidate: true })}
                      disabled={isSubmitting || !(pending > 0)}
                    >
                      Todo
                    </Button>
                  </div>
                  <FormDescription>No puede pasar del pendiente.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="method"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Método de pago *</FormLabel>
                  <Select value={field.value ?? ""} onValueChange={field.onChange} disabled={isSubmitting}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Elige el método" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {SUPPLIER_PAYMENT_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="note"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nota</FormLabel>
                  <FormControl>
                    <Textarea {...field} rows={2} className="resize-none" placeholder="Referencia de la transferencia, recibo…" disabled={isSubmitting} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={isSubmitting}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting || !account || !(pending > 0)}>
                {isSubmitting ? "Registrando…" : "Registrar pago"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
