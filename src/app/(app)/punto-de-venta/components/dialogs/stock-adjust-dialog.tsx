// src/app/(app)/punto-de-venta/components/dialogs/stock-adjust-dialog.tsx
"use client";

import React, { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { roundQty } from "@/lib/pos/inventory-math";
import type { PosInventoryItem } from "../../hooks/use-pos-data";

const schema = z.object({
  counted: z.coerce.number({ message: "Escribe el conteo" }).min(0, "El conteo no puede ser negativo"),
  reason: z.string().trim().min(1, "El motivo es obligatorio"),
});

type AdjustInput = z.input<typeof schema>;
export type StockAdjustValues = z.output<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  item: PosInventoryItem | null;
  onConfirm: (item: PosInventoryItem, values: StockAdjustValues) => Promise<void>;
}

export function StockAdjustDialog({ open, onOpenChange, item, onConfirm }: Props) {
  const form = useForm<AdjustInput, unknown, StockAdjustValues>({
    resolver: zodResolver(schema),
    defaultValues: { counted: 0, reason: "" },
  });

  useEffect(() => {
    if (open && item) form.reset({ counted: item.stock, reason: "" });
  }, [open, item, form]);

  const rawCounted = useWatch({ control: form.control, name: "counted" });
  const counted = Number(rawCounted);
  const delta = item && Number.isFinite(counted) && rawCounted !== "" ? roundQty(counted - item.stock) : null;

  const onSubmit = async (values: StockAdjustValues) => {
    if (!item) return;
    try {
      await onConfirm(item, values);
    } catch {
      return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !form.formState.isSubmitting && onOpenChange(v)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Ajustar stock</DialogTitle>
          <DialogDescription>{item?.name}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="rounded-lg bg-muted/60 px-3 py-2 text-sm flex items-center justify-between">
              <span className="text-muted-foreground">Stock actual</span>
              <span className="font-bold">{item?.stock ?? 0} {item?.unitType ?? ""}</span>
            </div>

            <FormField control={form.control} name="counted" render={({ field }) => (
              <FormItem>
                <FormLabel>Conteo físico *</FormLabel>
                <FormControl>
                  <Input
                    type="number" step="any" min="0" containerClassName="h-10"
                    name={field.name} ref={field.ref} onBlur={field.onBlur} onChange={field.onChange}
                    value={String(field.value ?? "")}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            {delta !== null && (
              <p className={cn("text-sm font-semibold", delta === 0 ? "text-muted-foreground" : delta > 0 ? "text-emerald-700" : "text-red-600")}>
                {delta === 0 ? "Sin diferencia." : `Diferencia: ${delta > 0 ? "+" : "−"}${Math.abs(delta)} ${item?.unitType ?? ""}`}
              </p>
            )}

            <FormField control={form.control} name="reason" render={({ field }) => (
              <FormItem>
                <FormLabel>Motivo *</FormLabel>
                <FormControl>
                  <Textarea rows={2} className="resize-none" placeholder="Ej: conteo físico, merma, pieza dañada…" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <DialogFooter>
              <Button type="button" variant="outline" disabled={form.formState.isSubmitting} onClick={() => onOpenChange(false)}>Cancelar</Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Guardando…" : "Guardar ajuste"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
