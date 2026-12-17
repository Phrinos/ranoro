// src/app/(app)/punto-de-venta/components/register-purchase-dialog.tsx
"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Package, Plus, Receipt, ShoppingBag, Trash2 } from "lucide-react";
import { registerPurchaseSchema, type RegisterPurchaseFormValues } from "@/schemas/register-purchase-schema";
import type { InventoryItem, Supplier } from "@/types";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { InventorySearchDialog } from "@/components/shared/InventorySearchDialog";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { inventoryService, purchaseService, type RegisterPurchaseInput } from "@/lib/services";
import { PURCHASE_PAYMENT_METHODS, isCreditPurchaseMethod } from "@/lib/pos/purchase-math";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { roundQty } from "@/lib/pos/inventory-math";
import { dayKeyFromPickerDate, mxDayKey, pickerDateFromDayKey } from "@/lib/date-mx";
import { round2 } from "@/lib/money";
import { formatCurrency } from "@/lib/utils";
import { ItemDialog, type ItemFormValues } from "./dialogs/item-dialog";
import { DayPickerField } from "./dialogs/purchase-meta-dialog";
import type { PosCategory, PosInventoryItem } from "../hooks/use-pos-data";

type PurchaseFormInput = z.input<typeof registerPurchaseSchema>;

const ROW_GRID = { gridTemplateColumns: "minmax(140px,2fr) 84px 104px 104px 96px 36px" } as const;

const emptyPurchase = (): PurchaseFormInput => ({
  supplierId: "",
  invoiceId: "",
  purchaseDate: pickerDateFromDayKey(mxDayKey()),
  items: [],
  paymentMethod: "Efectivo",
  dueDate: undefined,
  invoiceTotal: undefined,
  taxes: undefined,
  note: "",
});

const numberOrNaN = (v: unknown): number => (v === "" || v === null || v === undefined ? NaN : Number(v));
const numberOrUndefined = (v: unknown): number | undefined => (v === "" || v === null || v === undefined ? undefined : Number(v));
const finite = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

interface RegisterPurchaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suppliers: Supplier[];
  items: PosInventoryItem[];
  categories: PosCategory[];
  /** Si falla, lanza (ya avisó con un toast): el diálogo se queda abierto con lo capturado y el mismo id de compra. */
  onSave: (input: RegisterPurchaseInput) => Promise<void>;
}

export function RegisterPurchaseDialog({ open, onOpenChange, suppliers, items, categories, onSave }: RegisterPurchaseDialogProps) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [newItemDraft, setNewItemDraft] = useState<Partial<PosInventoryItem> | null>(null);
  const purchaseIdRef = useRef<string | null>(null);
  const lockRef = useRef(false);
  const canCreateItems = permissions.has("inventory:create");

  const form = useForm<PurchaseFormInput, unknown, RegisterPurchaseFormValues>({
    resolver: zodResolver(registerPurchaseSchema),
    defaultValues: emptyPurchase(),
  });
  const { isSubmitting, errors } = form.formState;
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });

  const lines = useWatch({ control: form.control, name: "items" });
  const paymentMethod = useWatch({ control: form.control, name: "paymentMethod" });
  const purchaseDate = useWatch({ control: form.control, name: "purchaseDate" });
  const declaredTotal = useWatch({ control: form.control, name: "invoiceTotal" });

  useEffect(() => {
    if (!open) {
      purchaseIdRef.current = null;
      return;
    }
    form.reset(emptyPurchase());
    purchaseIdRef.current = purchaseService.newPurchaseId();
  }, [open, form]);

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const isCredit = isCreditPurchaseMethod(paymentMethod);
  const todayKey = mxDayKey();
  const purchaseDayKey = purchaseDate instanceof Date ? dayKeyFromPickerDate(purchaseDate) : todayKey;
  const itemsTotal = round2((lines ?? []).reduce((s, l) => s + finite(l?.quantity) * finite(l?.purchasePrice), 0));
  const declared = finite(declaredTotal);
  const registeredTotal = declared > 0 ? round2(declared) : itemsTotal;

  const handleOpenChange = (next: boolean) => {
    if (!next && isSubmitting) return;
    onOpenChange(next);
  };

  const addLine = (line: { id: string; name: string; quantity: number; cost: number }) => {
    const current = form.getValues("items");
    const idx = current.findIndex((l) => l.inventoryItemId === line.id);
    if (idx >= 0) {
      const next = roundQty(finite(current[idx].quantity) + line.quantity);
      form.setValue(`items.${idx}.quantity`, next, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
      return;
    }
    append({ inventoryItemId: line.id, itemName: line.name, quantity: line.quantity, purchasePrice: line.cost, sellingPrice: undefined });
  };

  const handleItemSelected = (item: InventoryItem, quantity: number) => {
    addLine({ id: item.id, name: item.name, quantity: quantity > 0 ? quantity : 1, cost: round2(finite(item.unitPrice)) });
  };

  const handleNewItemSaved = async (values: ItemFormValues) => {
    if (!permissions.has("inventory:create")) {
      toast({ title: "Sin permiso", description: "No puedes dar de alta artículos.", variant: "destructive" });
      throw new Error("Sin permiso para crear artículos.");
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      throw new Error("Sin sesión.");
    }
    if (values.isService) {
      toast({ title: "Un servicio no se compra", description: "Para agregarlo a la compra, dalo de alta como producto.", variant: "destructive" });
      throw new Error("Un servicio no se compra.");
    }
    try {
      // La existencia entra con la compra: el artículo nace en 0 y lo capturado como stock pasa a la cantidad comprada.
      const id = await inventoryService.saveItem({ ...values, stock: 0 }, undefined, { id: currentUser.id, name: currentUser.name });
      const name = values.name.trim();
      addLine({ id, name, quantity: values.stock > 0 ? values.stock : 1, cost: round2(values.costPrice) });
      toast({ title: "Artículo creado", description: `«${name}» se agregó a la compra; su existencia entra al registrarla.` });
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      toast({ title: "No se creó el artículo", description: posErrorMessage(e, "Intenta de nuevo."), variant: "destructive" });
      throw e;
    }
  };

  const onSubmit = async (values: RegisterPurchaseFormValues) => {
    if (lockRef.current) return;
    const purchaseId = (purchaseIdRef.current ??= purchaseService.newPurchaseId());
    const dayKey = dayKeyFromPickerDate(values.purchaseDate);
    if (dayKey > mxDayKey()) {
      form.setError("purchaseDate", { message: "La fecha de compra no puede ser futura." });
      return;
    }
    const credit = isCreditPurchaseMethod(values.paymentMethod);
    if (credit && values.dueDate && dayKeyFromPickerDate(values.dueDate) < dayKey) {
      form.setError("dueDate", { message: "El vencimiento no puede ser antes de la fecha de compra." });
      return;
    }
    const zeroCost = values.items.findIndex((l) => !(l.purchasePrice > 0));
    if (zeroCost >= 0) {
      form.setError(`items.${zeroCost}.purchasePrice`, { message: "Captura el costo (mayor a $0)." });
      return;
    }
    const total = values.invoiceTotal && values.invoiceTotal > 0 ? round2(values.invoiceTotal) : itemsTotal;
    if (values.taxes !== undefined && values.taxes >= total) {
      form.setError("taxes", { message: "El IVA no puede ser igual o mayor al total." });
      return;
    }
    lockRef.current = true;
    try {
      await onSave({
        purchaseId,
        supplierId: values.supplierId,
        invoiceId: values.invoiceId,
        purchaseDate: values.purchaseDate,
        items: values.items,
        paymentMethod: values.paymentMethod,
        dueDate: credit ? values.dueDate : null,
        invoiceTotal: values.invoiceTotal,
        taxes: values.taxes,
        note: values.note,
      });
      onOpenChange(false);
    } catch {
      // Quien guarda ya avisó. Se conserva lo capturado y el id: reintentar no duplica la compra.
    } finally {
      lockRef.current = false;
    }
  };

  const rowError = (index: number): string | null => {
    const e = errors.items?.[index];
    if (!e) return null;
    if (e.quantity) return "Captura una cantidad mayor a 0.";
    if (e.purchasePrice) return "Captura el costo (mayor a $0).";
    if (e.sellingPrice) return "El precio de venta no es válido.";
    return null;
  };

  const itemsError = errors.items?.root?.message ?? errors.items?.message;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className="max-w-5xl max-h-[92vh] overflow-y-auto p-0 md:overflow-hidden"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogHeader className="border-b bg-muted/20 px-5 py-4 text-left">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Receipt className="h-4 w-4 text-primary" /> Registrar compra
            </DialogTitle>
            <DialogDescription className="text-xs">
              Lo comprado suma al inventario y actualiza el costo de cada artículo. Ya registrada, solo se corrigen el
              folio, la nota y el vencimiento; para cambiar importes o artículos se anula y se registra de nuevo.
            </DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={(e) => void form.handleSubmit(onSubmit)(e)} className="flex flex-col md:h-[min(74vh,640px)] md:flex-row">
              {/* ── Artículos ── */}
              <div className="flex min-w-0 flex-1 flex-col border-b md:border-b-0 md:border-r">
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <h3 className="text-sm font-bold">Artículos</h3>
                    <p className="text-xs text-muted-foreground">
                      {fields.length === 0 ? "Sin artículos" : `${fields.length} artículo${fields.length === 1 ? "" : "s"}`}
                    </p>
                  </div>
                  <Button type="button" size="sm" onClick={() => setIsSearchOpen(true)} disabled={isSubmitting} className="gap-1.5">
                    <Plus className="h-4 w-4" /> Añadir artículo
                  </Button>
                </div>

                <div className="min-h-[200px] flex-1 overflow-auto">
                  {fields.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setIsSearchOpen(true)}
                      className="mx-4 my-4 flex w-[calc(100%-2rem)] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed py-10 text-muted-foreground transition-colors hover:bg-muted/20"
                    >
                      <ShoppingBag className="h-9 w-9 opacity-20" />
                      <span className="text-sm font-medium">Busca los artículos de la factura</span>
                    </button>
                  ) : (
                    <div className="min-w-[560px]">
                      <div
                        className="grid gap-2 bg-muted/30 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                        style={ROW_GRID}
                      >
                        <div>Artículo</div>
                        <div className="text-center">Cant.</div>
                        <div className="text-right">Costo u.</div>
                        <div className="text-right">P. venta</div>
                        <div className="text-right">Subtotal</div>
                        <div />
                      </div>
                      <ul className="divide-y">
                        {fields.map((field, index) => {
                          const current = itemsById.get(field.inventoryItemId);
                          const line = lines?.[index];
                          const message = rowError(index);
                          return (
                            <li key={field.id} className="px-4 py-2">
                              <div className="grid items-center gap-2" style={ROW_GRID}>
                                <div className="flex min-w-0 items-center gap-2">
                                  <Package className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                                  <span className="truncate text-sm font-medium" title={field.itemName}>{field.itemName || "—"}</span>
                                </div>
                                <Input
                                  type="number"
                                  step="any"
                                  min="0"
                                  inputMode="decimal"
                                  aria-label={`Cantidad de ${field.itemName}`}
                                  aria-invalid={!!errors.items?.[index]?.quantity}
                                  className="h-8 px-1 text-center text-xs"
                                  disabled={isSubmitting}
                                  {...form.register(`items.${index}.quantity`, { setValueAs: numberOrNaN })}
                                />
                                <Input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  inputMode="decimal"
                                  aria-label={`Costo unitario de ${field.itemName}`}
                                  aria-invalid={!!errors.items?.[index]?.purchasePrice}
                                  className="h-8 px-1 text-right text-xs"
                                  disabled={isSubmitting}
                                  {...form.register(`items.${index}.purchasePrice`, { setValueAs: numberOrNaN })}
                                />
                                <Input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  inputMode="decimal"
                                  aria-label={`Nuevo precio de venta de ${field.itemName} (vacío conserva el actual)`}
                                  aria-invalid={!!errors.items?.[index]?.sellingPrice}
                                  placeholder={current ? current.salePrice.toFixed(2) : "Actual"}
                                  className="h-8 px-1 text-right text-xs"
                                  disabled={isSubmitting}
                                  {...form.register(`items.${index}.sellingPrice`, { setValueAs: numberOrUndefined })}
                                />
                                <span className="text-right text-xs font-semibold tabular-nums">
                                  {formatCurrency(finite(line?.quantity) * finite(line?.purchasePrice))}
                                </span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive"
                                  aria-label={`Quitar ${field.itemName}`}
                                  onClick={() => remove(index)}
                                  disabled={isSubmitting}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                              {message && <p role="alert" className="mt-1 text-xs font-medium text-destructive">{message}</p>}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="space-y-1 border-t bg-muted/20 px-4 py-3">
                  {itemsError && <p role="alert" className="text-xs font-medium text-destructive">{itemsError}</p>}
                  <p className="text-[11px] text-muted-foreground">
                    «P. venta» vacío conserva el precio actual del artículo (el que se ve de fondo).
                  </p>
                  <div className="flex items-end justify-between gap-3">
                    <span className="text-xs text-muted-foreground">Suma de artículos: {formatCurrency(itemsTotal)}</span>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Se registra por</p>
                      <p className="text-xl font-black tabular-nums">{formatCurrency(registeredTotal)}</p>
                    </div>
                  </div>
                  {declared > 0 && Math.abs(declared - itemsTotal) >= 0.01 && (
                    <p className="text-right text-[11px] text-amber-700">
                      El total de la factura difiere de la suma de artículos por {formatCurrency(round2(declared - itemsTotal))}.
                    </p>
                  )}
                </div>
              </div>

              {/* ── Datos de la factura ── */}
              <div className="flex w-full shrink-0 flex-col md:w-80">
                <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                  <FormField
                    control={form.control}
                    name="supplierId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Proveedor *</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange} disabled={isSubmitting}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={suppliers.length ? "Elige el proveedor" : "No hay proveedores"} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {suppliers.map((s) => (
                              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {suppliers.length === 0 && (
                          <FormDescription>Da de alta el proveedor en la pestaña Proveedores.</FormDescription>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="invoiceId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Folio de factura</FormLabel>
                        <FormControl>
                          <Input {...field} value={field.value ?? ""} placeholder="FAC-001" autoComplete="off" disabled={isSubmitting} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="purchaseDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Fecha de compra *</FormLabel>
                        <FormControl>
                          <DayPickerField
                            value={field.value instanceof Date ? field.value : undefined}
                            onChange={field.onChange}
                            maxDayKey={todayKey}
                            disabled={isSubmitting}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="paymentMethod"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Método de pago *</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange} disabled={isSubmitting}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {PURCHASE_PAYMENT_METHODS.map((m) => (
                              <SelectItem key={m} value={m}>{m}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormDescription>
                          {isCredit
                            ? "Queda como cuenta por pagar al proveedor."
                            : "En efectivo sale de caja; con transferencia o tarjeta no toca la caja."}
                        </FormDescription>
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

                  <div className="grid grid-cols-2 gap-3">
                    <FormField
                      control={form.control}
                      name="taxes"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>IVA de la factura</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              inputMode="decimal"
                              placeholder="Opcional"
                              className="text-right"
                              name={field.name}
                              ref={field.ref}
                              onBlur={field.onBlur}
                              value={field.value ?? ""}
                              onChange={(e) => field.onChange(numberOrUndefined(e.target.value))}
                              disabled={isSubmitting}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="invoiceTotal"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Total de factura</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              inputMode="decimal"
                              placeholder="Opcional"
                              className="text-right"
                              name={field.name}
                              ref={field.ref}
                              onBlur={field.onBlur}
                              value={field.value ?? ""}
                              onChange={(e) => field.onChange(numberOrUndefined(e.target.value))}
                              disabled={isSubmitting}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Sin total de factura se registra la suma de los artículos. El IVA es el monto en pesos que trae la
                    factura.
                  </p>

                  <FormField
                    control={form.control}
                    name="note"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nota</FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            value={field.value ?? ""}
                            rows={3}
                            className="resize-none text-sm"
                            placeholder="Observaciones de la compra"
                            disabled={isSubmitting}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="space-y-2 border-t p-4">
                  <Button type="submit" disabled={isSubmitting || fields.length === 0} className="w-full gap-2">
                    <Receipt className="h-4 w-4" />
                    {isSubmitting ? "Registrando…" : "Registrar compra"}
                  </Button>
                  <Button type="button" variant="outline" className="w-full" onClick={() => handleOpenChange(false)} disabled={isSubmitting}>
                    Cancelar
                  </Button>
                </div>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <InventorySearchDialog
        open={isSearchOpen}
        onOpenChange={setIsSearchOpen}
        inventoryItems={items}
        includeServices={false}
        onItemSelected={handleItemSelected}
        onNewItemRequest={
          canCreateItems
            ? (term) => {
                setIsSearchOpen(false);
                setNewItemDraft({ name: term.trim(), supplierId: form.getValues("supplierId") || undefined });
              }
            : undefined
        }
      />

      <ItemDialog
        open={newItemDraft !== null}
        onOpenChange={(v) => {
          if (!v) setNewItemDraft(null);
        }}
        item={newItemDraft}
        categories={categories}
        suppliers={suppliers}
        onSave={handleNewItemSaved}
      />
    </>
  );
}
