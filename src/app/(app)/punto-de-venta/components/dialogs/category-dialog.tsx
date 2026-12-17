// src/app/(app)/punto-de-venta/components/dialogs/category-dialog.tsx
"use client";

import React, { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Dialog, DialogContent, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Package, Wrench } from "lucide-react";
import type { PosCategory } from "../../hooks/use-pos-data";

const schema = z.object({
  name: z.string().min(1, "Nombre requerido"),
  type: z.enum(["product", "service"]),
});
export type CategoryFormValues = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  category?: PosCategory | null;
  /** Artículos que usan la categoría; al renombrar el servicio también los actualiza. */
  usedCount?: number;
  onSave: (values: CategoryFormValues, id?: string) => Promise<void>;
}

export function CategoryDialog({ open, onOpenChange, category, usedCount = 0, onSave }: Props) {
  const isEditing = !!category?.id;
  const form = useForm<CategoryFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", type: "product" },
  });
  const type = useWatch({ control: form.control, name: "type" });
  const typedName = useWatch({ control: form.control, name: "name" });
  const willRename = isEditing && usedCount > 0 && typedName.trim() !== "" && typedName.trim() !== category?.name;

  useEffect(() => {
    if (open) form.reset({ name: category?.name ?? "", type: category?.type ?? "product" });
  }, [open, category, form]);

  const onSubmit = async (values: CategoryFormValues) => {
    try {
      await onSave(values, category?.id);
    } catch {
      return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        {/* Colored header */}
        <div className="border-b px-6 py-4 pr-14">
          <DialogTitle className="text-base font-bold">{isEditing ? "Editar" : "Nueva"} categoría</DialogTitle>
          <DialogDescription className="text-xs mt-0.5">Define el tipo y nombre de esta categoría.</DialogDescription>
        </div>
        <div className="p-6">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              {/* Type toggle */}
              <FormField control={form.control} name="type" render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo</FormLabel>
                  <div className="flex gap-2 p-1 bg-card border border-border rounded-xl">
                    {([["product", "Producto", Package], ["service", "Servicio", Wrench]] as const).map(([val, label, Icon]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => field.onChange(val)}
                        className={cn(
                          "flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-semibold transition-all",
                          type === val
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted"
                        )}
                      >
                        <Icon className="h-4 w-4" /> {label}
                      </button>
                    ))}
                  </div>
                </FormItem>
              )} />

              <FormField control={form.control} name="name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre *</FormLabel>
                  <FormControl>
                    <Input
                      containerClassName="bg-white border-slate-200 h-10"
                      placeholder={type === "service" ? "Ej: Diagnóstico, Afinación…" : "Ej: Aceites, Filtros…"} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              {willRename && (
                <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                  Al guardar, también se actualizan {usedCount} artículo{usedCount === 1 ? "" : "s"} con esta categoría.
                </p>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" disabled={form.formState.isSubmitting} onClick={() => onOpenChange(false)}>Cancelar</Button>
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? "Guardando…" : isEditing ? "Actualizar" : "Crear"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
