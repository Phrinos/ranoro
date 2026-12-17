// src/app/(app)/punto-de-venta/components/dialogs/purchase-meta-dialog.tsx
"use client";

import React, { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { CalendarIcon, Pencil } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NewCalendar } from "@/components/ui/calendar";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { purchaseService } from "@/lib/services/purchase.service";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { dueDayKey, isCreditPurchaseMethod } from "@/lib/pos/purchase-math";
import { dayKeyFromPickerDate, formatDayKey, mxDayKey, parseAnyDate, pickerDateFromDayKey } from "@/lib/date-mx";
import { cn } from "@/lib/utils";
import type { PosPurchase } from "../../hooks/use-pos-data";

// ── Selector de un día de calendario (CDMX), con límites ─────────────────────
type DayPickerFieldProps = Omit<ButtonProps, "value" | "onChange"> & {
  value: Date | undefined;
  onChange: (date: Date) => void;
  /** Llaves 'yyyy-MM-dd': los días fuera del rango no se pueden elegir. */
  minDayKey?: string;
  maxDayKey?: string;
  placeholder?: string;
};

export function DayPickerField({
  value,
  onChange,
  minDayKey,
  maxDayKey,
  placeholder = "Elige una fecha",
  className,
  ...buttonProps
}: DayPickerFieldProps) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn("w-full justify-start text-left font-normal", !value && "text-muted-foreground", className)}
          {...buttonProps}
        >
          <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
          {value ? formatDayKey(dayKeyFromPickerDate(value), "d 'de' MMMM 'de' yyyy") : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <NewCalendar
          value={value ?? null}
          onChange={(d) => {
            if (d instanceof Date) {
              onChange(d);
              setOpen(false);
            }
          }}
          minDate={minDayKey ? pickerDateFromDayKey(minDayKey) : undefined}
          maxDate={maxDayKey ? pickerDateFromDayKey(maxDayKey) : undefined}
          locale="es-MX"
        />
      </PopoverContent>
    </Popover>
  );
}

// ── Diálogo ──────────────────────────────────────────────────────────────────
const metaSchema = z.object({
  invoiceId: z.string().trim().min(1, "Escribe el folio de la factura").max(60, "Máximo 60 caracteres"),
  note: z.string().max(500, "Máximo 500 caracteres"),
  dueDate: z.date().optional(),
});

type MetaValues = z.infer<typeof metaSchema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  purchase: PosPurchase | null;
}

/** POS-07: de una compra registrada solo se corrigen el folio, la nota y, si es a crédito, el vencimiento. */
export function PurchaseMetaDialog({ open, onOpenChange, purchase }: Props) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const lockRef = useRef(false);

  const form = useForm<MetaValues>({
    resolver: zodResolver(metaSchema),
    defaultValues: { invoiceId: "", note: "", dueDate: undefined },
  });
  const { isSubmitting } = form.formState;

  const isCredit = isCreditPurchaseMethod(purchase?.paymentMethod);
  const purchaseDate = parseAnyDate(purchase?.invoiceDate);
  const purchaseDayKey = purchaseDate ? mxDayKey(purchaseDate) : undefined;

  useEffect(() => {
    if (!open || !purchase) return;
    const due = dueDayKey(purchase.dueDate);
    form.reset({
      invoiceId: purchase.invoiceId ?? "",
      note: typeof purchase.note === "string" ? purchase.note : "",
      dueDate: due ? pickerDateFromDayKey(due) : undefined,
    });
  }, [open, purchase, form]);

  const handleOpenChange = (next: boolean) => {
    if (!next && isSubmitting) return;
    onOpenChange(next);
  };

  const onSubmit = async (values: MetaValues) => {
    if (!purchase || lockRef.current) return;
    if (!permissions.has("purchases:create")) {
      toast({ title: "Sin permiso", description: "No puedes editar compras.", variant: "destructive" });
      return;
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      return;
    }
    if (isCredit && !values.dueDate) {
      form.setError("dueDate", { message: "Una compra a crédito necesita fecha de vencimiento." });
      return;
    }
    if (isCredit && values.dueDate && purchaseDayKey && dayKeyFromPickerDate(values.dueDate) < purchaseDayKey) {
      form.setError("dueDate", { message: "El vencimiento no puede ser antes de la fecha de compra." });
      return;
    }
    lockRef.current = true;
    try {
      await purchaseService.updatePurchaseMeta(
        purchase.id,
        { invoiceId: values.invoiceId, note: values.note, ...(isCredit ? { dueDate: values.dueDate } : {}) },
        { id: currentUser.id, name: currentUser.name },
      );
      toast({ title: "Compra actualizada", description: `Folio ${values.invoiceId.trim()}.` });
      onOpenChange(false);
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      toast({ title: "No se guardaron los cambios", description: posErrorMessage(e, "Intenta de nuevo."), variant: "destructive" });
    } finally {
      lockRef.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-primary" /> Editar datos de la compra
          </DialogTitle>
          <DialogDescription>
            {purchase?.supplierName ? `${purchase.supplierName}. ` : ""}
            Los importes, los artículos y el método de pago no se editan: si están mal, anula la compra y regístrala de
            nuevo.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={(e) => void form.handleSubmit(onSubmit)(e)} className="space-y-4">
            <FormField
              control={form.control}
              name="invoiceId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Folio de factura *</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="FAC-001" autoComplete="off" disabled={isSubmitting} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {isCredit && (
              <FormField
                control={form.control}
                name="dueDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Vencimiento *</FormLabel>
                    <FormControl>
                      <DayPickerField
                        value={field.value}
                        onChange={field.onChange}
                        minDayKey={purchaseDayKey}
                        placeholder="Elige el día de pago"
                        disabled={isSubmitting}
                      />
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
                  <FormLabel>Nota</FormLabel>
                  <FormControl>
                    <Textarea {...field} rows={3} className="resize-none" placeholder="Observaciones de la compra" disabled={isSubmitting} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={isSubmitting}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting || !purchase}>
                {isSubmitting ? "Guardando…" : "Guardar cambios"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
