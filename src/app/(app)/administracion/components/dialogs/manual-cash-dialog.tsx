// src/app/(app)/administracion/components/dialogs/manual-cash-dialog.tsx
"use client";

import React, { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { cashService, MANUAL_PAYMENT_METHODS } from "@/lib/services/cash.service";
import { formatMXN } from "@/lib/money";
import {
  Dialog, DialogContent, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";

const CONCEPTS_INCOME = [
  "Venta ocasional",
  "Adelanto de cliente",
  "Préstamo recibido",
  "Reembolso",
  "Otro ingreso",
];
const CONCEPTS_EXPENSE = [
  "Gasto operativo",
  "Pago de nómina",
  "Servicio básico",
  "Material o herramienta",
  "Préstamo pagado",
  "Otro gasto",
];

const schema = z.object({
  type: z.enum(["Entrada", "Salida"]),
  amount: z.coerce.number<string | number>().positive("El monto debe ser mayor a $0"),
  concept: z.string().min(1, "Selecciona un concepto"),
  paymentMethod: z.enum(MANUAL_PAYMENT_METHODS),
  notes: z.string().optional(),
});

type FormInput = z.input<typeof schema>;
type FormValues = z.output<typeof schema>;

interface Props {
  open: boolean;
  defaultType?: "Entrada" | "Salida";
  onOpenChange: (open: boolean) => void;
}

export function ManualCashDialog({ open, defaultType = "Entrada", onOpenChange }: Props) {
  const { toast } = useToast();
  const { currentUser } = useAuthContext();
  const permissions = usePermissions();
  const [isSaving, setIsSaving] = useState(false);

  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: defaultType,
      amount: "",
      concept: "",
      paymentMethod: "Efectivo",
      notes: "",
    },
  });

  const watchedType = useWatch({ control: form.control, name: "type" });
  const isIncome = watchedType === "Entrada";
  const concepts = isIncome ? CONCEPTS_INCOME : CONCEPTS_EXPENSE;

  // Reset concept when type changes
  React.useEffect(() => {
    form.setValue("concept", "");
  }, [watchedType, form]);

  // Reset form when dialog opens
  React.useEffect(() => {
    if (open) {
      form.reset({
        type: defaultType,
        amount: "",
        concept: "",
        paymentMethod: "Efectivo",
        notes: "",
      });
    }
  }, [open, defaultType, form]);

  const handleSubmit = async (data: FormValues) => {
    if (!permissions.has("finances:manage_manual_entries")) {
      toast({ title: "Sin permiso", description: "No puedes registrar movimientos manuales de caja.", variant: "destructive" });
      return;
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      return;
    }
    setIsSaving(true);
    try {
      await cashService.addManualTransaction(
        { type: data.type, amount: data.amount, concept: data.concept, paymentMethod: data.paymentMethod, notes: data.notes },
        { id: currentUser.id, name: currentUser.name },
      );
      toast({
        title: data.type === "Entrada" ? "Ingreso registrado" : "Salida registrada",
        description: `${data.concept} — ${formatMXN(data.amount)}`,
      });
      onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast({ title: "No se registró el movimiento", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <div className="flex items-center gap-3 border-b px-6 py-5">
          <div className={cn("rounded-md p-2", isIncome ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive")}>
            {isIncome
              ? <TrendingUp className="h-5 w-5" aria-hidden />
              : <TrendingDown className="h-5 w-5" aria-hidden />}
          </div>
          <div>
            <DialogTitle className="text-base font-bold">
              {isIncome ? "Registrar ingreso" : "Registrar salida"}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs">
              Taller · Movimiento manual de caja
            </DialogDescription>
          </div>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(handleSubmit)} className="px-6 py-4 space-y-4">

            {/* Tipo */}
            <FormField control={form.control} name="type" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Tipo
                </FormLabel>
                <div className="grid grid-cols-2 gap-2">
                  {(["Entrada", "Salida"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => field.onChange(t)}
                      aria-pressed={field.value === t}
                      className={cn(
                        "min-h-control rounded-md border-2 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        field.value === t && t === "Entrada" && "border-success bg-success-soft text-success",
                        field.value === t && t === "Salida" && "border-destructive bg-destructive-soft text-destructive",
                        field.value !== t && "border-border text-muted-foreground hover:border-border-strong"
                      )}
                    >
                      {t === "Entrada" ? "↑ Ingreso" : "↓ Salida"}
                    </button>
                  ))}
                </div>
              </FormItem>
            )} />

            {/* Monto */}
            <FormField control={form.control} name="amount" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Monto *
                </FormLabel>
                <FormControl>
                  <div className="relative">
                    <Input
                      type="number" min="0.01" step="0.01"
                      placeholder="0.00"
                      leftIcon={<span className="text-sm text-muted-foreground">$</span>}
                      className="text-right tabular-nums"
                      {...field}
                    />
                  </div>
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            {/* Concepto */}
            <FormField control={form.control} name="concept" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Concepto *
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger><SelectValue placeholder="Seleccionar…" /></SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {concepts.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            {/* Método de pago */}
            <FormField control={form.control} name="paymentMethod" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Método de Pago *
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {MANUAL_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FormItem>
            )} />

            {/* Notas */}
            <FormField control={form.control} name="notes" render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Notas (opcional)
                </FormLabel>
                <FormControl>
                  <Textarea
                    {...field}
                    placeholder="Descripción adicional…"
                    rows={2}
                    className="resize-none text-sm"
                  />
                </FormControl>
              </FormItem>
            )} />

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isSaving}>
                {isSaving ? "Guardando…" : isIncome ? "Registrar ingreso" : "Registrar salida"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
