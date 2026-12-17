// src/app/(app)/punto-de-venta/components/dialogs/credit-payment-dialog.tsx
"use client";

import React, { useEffect, useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { saleService } from "@/lib/services";
import { CREDIT_PAYMENT_METHODS, needsPaymentFolio } from "@/lib/pos/sale-math";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { round2 } from "@/lib/money";
import { formatCurrency } from "@/lib/utils";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** La venta a la que se abona, tal como estaba al abrir el diálogo. */
export interface CreditPaymentTarget {
  saleId: string;
  folio: string;
  customerName: string;
  pending: number;
}

const schema = z
  .object({
    amount: z.coerce.number<string | number>().positive("El abono debe ser mayor a $0."),
    method: z.enum(CREDIT_PAYMENT_METHODS),
    folio: z.string().optional(),
    note: z.string().max(200, "Máximo 200 caracteres.").optional(),
  })
  .superRefine((data, ctx) => {
    if (needsPaymentFolio(data.method) && !data.folio?.trim()) {
      ctx.addIssue({ code: "custom", message: `Escribe el folio o referencia del pago con ${data.method}.`, path: ["folio"] });
    }
  });

type FormInput = z.input<typeof schema>;
type FormValues = z.output<typeof schema>;

const defaultsFor = (target: CreditPaymentTarget | null): FormInput => ({
  amount: target ? String(target.pending) : "",
  method: "Efectivo",
  folio: "",
  note: "",
});

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: CreditPaymentTarget | null;
}

export function CreditPaymentDialog({ open, onOpenChange, target }: Props) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const lockRef = useRef(false);
  // Misma llave en cada reintento de esta apertura: si el primer intento sí se guardó, el servicio no abona dos veces.
  const requestIdRef = useRef<string | null>(null);

  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultsFor(target),
  });
  const { isSubmitting } = form.formState;
  const method = useWatch({ control: form.control, name: "method" });

  useEffect(() => {
    if (open) form.reset(defaultsFor(target));
    else requestIdRef.current = null;
  }, [open, target, form]);

  const handleOpenChange = (next: boolean) => {
    if (!next && isSubmitting) return;
    onOpenChange(next);
  };

  const onSubmit = async (values: FormValues) => {
    if (!target || lockRef.current) return;
    if (!permissions.has("pos:create_sale")) {
      toast({ title: "Sin permiso", description: "No puedes registrar abonos.", variant: "destructive" });
      return;
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      return;
    }
    const amount = round2(values.amount);
    if (amount > target.pending + 0.005) {
      form.setError("amount", { message: `No puede pasar del saldo pendiente (${formatCurrency(target.pending)}).` });
      return;
    }
    lockRef.current = true;
    requestIdRef.current ??= saleService.newPaymentRequestId();
    try {
      const result = await saleService.registerCreditPayment(target.saleId, {
        requestId: requestIdRef.current,
        amount,
        method: values.method,
        folio: needsPaymentFolio(values.method) ? values.folio?.trim() : undefined,
        note: values.note?.trim() || undefined,
        actor: { id: currentUser.id, name: currentUser.name },
      });
      requestIdRef.current = null;
      toast({
        title: "Abono registrado",
        description: result.pending > 0
          ? `${target.customerName} queda con ${formatCurrency(result.pending)} pendientes de la venta #${target.folio}.`
          : `${target.customerName} liquidó la venta #${target.folio}.`,
      });
      onOpenChange(false);
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      toast({
        title: "No se registró el abono",
        description: posErrorMessage(e, "Revisa tu conexión e inténtalo de nuevo."),
        variant: "destructive",
      });
    } finally {
      lockRef.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar abono</DialogTitle>
          <DialogDescription>
            {target
              ? `Venta #${target.folio} de ${target.customerName}. Saldo pendiente: ${formatCurrency(target.pending)}.`
              : "Abono a una venta a crédito."}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={(e) => void form.handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Monto del abono</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      max={target?.pending}
                      {...field}
                      disabled={isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="method"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Método de pago</FormLabel>
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      const next = CREDIT_PAYMENT_METHODS.find((m) => m === v);
                      if (next) field.onChange(next);
                    }}
                    disabled={isSubmitting}
                  >
                    <FormControl>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {CREDIT_PAYMENT_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {needsPaymentFolio(method) && (
              <FormField
                control={form.control}
                name="folio"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Folio o referencia</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value ?? ""} autoComplete="off" disabled={isSubmitting} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="note"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nota (opcional)</FormLabel>
                  <FormControl>
                    <Textarea {...field} value={field.value ?? ""} rows={2} disabled={isSubmitting} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={isSubmitting}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting || !target}>
                {isSubmitting ? "Registrando…" : "Registrar abono"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
