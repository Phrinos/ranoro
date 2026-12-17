// src/app/(app)/servicios/components/dialogs/service-purchase-dialog.tsx
"use client";

import React, { useState, useCallback, useRef } from "react";
import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useFormContext } from "react-hook-form";
import type { z } from "zod";
import {
  registerPurchaseSchema,
  type RegisterPurchaseFormValues,
} from "@/schemas/register-purchase-schema";
import type { Supplier, InventoryItem, InventoryCategory } from "@/types";
import type { ServiceFormValues } from "@/schemas/service-form";
import type { PosCategory } from "@/app/(app)/punto-de-venta/hooks/use-pos-data";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Trash2, Plus, Minus, PackagePlus, Package, ShoppingBag,
  Receipt, Link, Search, PlusCircle,
} from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import { purchaseService } from "@/lib/services";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { PURCHASE_PAYMENT_METHODS, isCreditPurchaseMethod } from "@/lib/pos/purchase-math";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { roundQty } from "@/lib/pos/inventory-math";
import { dayKeyFromPickerDate, mxDayKey, pickerDateFromDayKey } from "@/lib/date-mx";
import { InventorySearchDialog } from "@/components/shared/InventorySearchDialog";
import { ItemDialog, type ItemFormValues } from "@/app/(app)/punto-de-venta/components/dialogs/item-dialog";
import { DayPickerField } from "@/app/(app)/punto-de-venta/components/dialogs/purchase-meta-dialog";
import { createInventoryItemFromForm } from "../new-inventory-item";

type PurchaseFormInput = z.input<typeof registerPurchaseSchema>;

// Columnas de la lista de artículos; en pantallas angostas la lista se desplaza a lo ancho dentro del diálogo.
const ITEM_GRID = "grid min-w-2xl grid-cols-[minmax(0,2fr)_7.5rem_7rem_5.5rem_6.5rem_2.5rem_2.75rem] items-center gap-x-1";

interface ServicePurchaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suppliers: Supplier[];
  inventoryItems: InventoryItem[];
  categories: InventoryCategory[];
  defaultServiceItemIndex?: number;
  serviceItemNames: { index: number; label: string }[];
  onPurchaseRegistered?: () => void;
}


export function ServicePurchaseDialog({
  open,
  onOpenChange,
  suppliers,
  categories,
  defaultServiceItemIndex,
  serviceItemNames,
  onPurchaseRegistered,
}: ServicePurchaseDialogProps) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const canCreateItems = permissions.has("inventory:create");
  const { setValue: setServiceFormValue, getValues } = useFormContext<ServiceFormValues>();

  const [isSaving, setIsSaving] = useState(false);
  // Un reintento tras un error de red reusa el id: registerPurchase es idempotente con él y no duplica stock ni deuda.
  const purchaseIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [targetServiceIndex, setTargetServiceIndex] = useState<number>(defaultServiceItemIndex ?? 0);
  // Per-item "add to service" toggle
  const [itemToggles, setItemToggles] = useState<boolean[]>([]);

  const form = useForm<PurchaseFormInput, unknown, RegisterPurchaseFormValues>({
    resolver: zodResolver(registerPurchaseSchema),
    defaultValues: {
      supplierId: "",
      invoiceId: "",
      purchaseDate: pickerDateFromDayKey(mxDayKey()),
      items: [],
      paymentMethod: "Efectivo",
      note: "",
    },
  });

  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });
  const watchedItems = useWatch({ control: form.control, name: "items" }) ?? [];
  const watchedPurchaseDate = useWatch({ control: form.control, name: "purchaseDate" });
  const watchedPaymentMethod = useWatch({ control: form.control, name: "paymentMethod" });
  const todayKey = mxDayKey();
  const purchaseDayKey = watchedPurchaseDate instanceof Date ? dayKeyFromPickerDate(watchedPurchaseDate) : todayKey;
  const total = watchedItems.reduce((s, i) => s + (i.quantity || 0) * (i.purchasePrice || 0), 0);
  const isCredit = isCreditPurchaseMethod(watchedPaymentMethod);

  // ── Item selection ──────────────────────────────────────────────────────
  const handleItemSelected = useCallback((item: InventoryItem) => {
    append({
      inventoryItemId: item.id,
      itemName: item.name,
      quantity: 1,
      purchasePrice: item.costPrice || item.unitPrice || 0,
      sellingPrice: item.sellingPrice || 0,
    });
    setItemToggles((prev) => [...prev, true]); // default: add to service
    setIsSearchOpen(false);
  }, [append]);

  // ── Create new inventory item, then add to purchase ──────────────────────
  const handleNewItemSaved = useCallback(async (values: ItemFormValues) => {
    if (!canCreateItems) {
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
      const created = await createInventoryItemFromForm(
        values,
        { id: currentUser.id, name: currentUser.name },
        { initialStockZero: true, suppliers },
      );
      const quantity = values.stock > 0 ? roundQty(values.stock) : 1;
      append({
        inventoryItemId: created.id,
        itemName: created.name,
        quantity,
        purchasePrice: values.costPrice || 0,
        sellingPrice: values.salePrice || 0,
      });
      setItemToggles((prev) => [...prev, true]);
      toast({ title: "Producto creado y añadido a la compra", description: "Su existencia entra al registrar la compra." });
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      toast({ title: "Error al crear el producto", description: posErrorMessage(e, "Intenta de nuevo."), variant: "destructive" });
      throw e;
    }
  }, [append, canCreateItems, currentUser, suppliers, toast]);

  // ── Quantity helpers ─────────────────────────────────────────────────────
  const adjustQty = (index: number, delta: number) => {
    const current = Number(watchedItems[index]?.quantity || 1);
    const next = Math.max(0.001, current + delta);
    form.setValue(`items.${index}.quantity`, parseFloat(next.toFixed(3)));
  };

  const toggleItem = (index: number, checked: boolean) => {
    setItemToggles((prev) => {
      const next = [...prev];
      next[index] = checked;
      return next;
    });
  };

  const handleRemove = (index: number) => {
    remove(index);
    setItemToggles((prev) => prev.filter((_, i) => i !== index));
  };

  // ── Submit ───────────────────────────────────────────────────────────────
  const handleSubmit = async (data: RegisterPurchaseFormValues) => {
    if (data.items.length === 0) {
      toast({ title: "Agrega al menos un artículo", variant: "destructive" });
      return;
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      return;
    }
    if (dayKeyFromPickerDate(data.purchaseDate) > mxDayKey()) {
      form.setError("purchaseDate", { message: "La fecha de compra no puede ser futura." });
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      const invoiceTotal = data.items.reduce((s, i) => s + (i.quantity || 0) * (i.purchasePrice || 0), 0);
      purchaseIdRef.current ??= purchaseService.newPurchaseId();
      const { alreadyRegistered } = await purchaseService.registerPurchase({ ...data, invoiceTotal, purchaseId: purchaseIdRef.current }, { id: currentUser.id, name: currentUser.name });
      purchaseIdRef.current = null;
      if (alreadyRegistered) {
        toast({ title: "Esta compra ya estaba registrada", description: "No se duplicó en inventario ni en la deuda del proveedor." });
      }

      // Load items that have addToService toggled ON
      if (serviceItemNames.length > 0) {
        const itemsForService = data.items.filter((_, i) => itemToggles[i] !== false);
        if (itemsForService.length > 0) {
          const currentSupplies =
            getValues(`serviceItems.${targetServiceIndex}.suppliesUsed`) ?? [];
          const newSupplies = itemsForService.map((item) => ({
            supplyId: item.inventoryItemId,
            supplyName: item.itemName,
            quantity: item.quantity,
            unitPrice: item.purchasePrice,
            sellingPrice: item.sellingPrice,
          }));
          setServiceFormValue(
            `serviceItems.${targetServiceIndex}.suppliesUsed`,
            [...currentSupplies, ...newSupplies],
            { shouldDirty: true }
          );
          toast({
            title: "Compra registrada",
            description: `${itemsForService.length} artículo(s) cargado(s) al trabajo "${serviceItemNames[targetServiceIndex]?.label || `#${targetServiceIndex + 1}`}".`,
          });
        } else {
          toast({ title: "Compra registrada en inventario" });
        }
      } else {
        toast({ title: "Compra registrada en inventario" });
      }

      form.reset();
      setItemToggles([]);
      onOpenChange(false);
      onPurchaseRegistered?.();
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      toast({ title: "No se registró la compra", description: posErrorMessage(e, "Intenta de nuevo."), variant: "destructive" });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────
  const hasItems = fields.length > 0;
  const posCats = categories as unknown as PosCategory[];

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) purchaseIdRef.current = null;
          onOpenChange(next);
        }}
      >
        {/* max-w-6xl for more horizontal space — no X button */}
        <DialogContent hideClose className="max-h-[92vh] max-w-6xl overflow-y-auto p-0 md:overflow-hidden">
          <div className="flex h-full flex-col md:min-h-[560px] md:flex-row">

            {/* ══ LEFT: Products list ═════════════════════════════════════ */}
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden border-b md:border-b-0 md:border-r">

              {/* Header with two action buttons */}
              <div className="border-b bg-muted/40 px-4 py-4 sm:px-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="text-base font-bold">Artículos de la compra</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {!hasItems ? "Sin artículos" : `${fields.length} artículo${fields.length > 1 ? "s" : ""}`}
                      {hasItems && (
                        <span className="ml-2 font-medium text-warning">
                          · Activa el switch por ítem para cargarlo al servicio
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setIsSearchOpen(true)} className="gap-1.5">
                      <Search className="h-3.5 w-3.5" aria-hidden /> Agregar inventario
                    </Button>
                    {canCreateItems && (
                      <Button type="button" variant="outline" size="sm" onClick={() => setIsCreateOpen(true)} className="gap-1.5">
                        <PlusCircle className="h-3.5 w-3.5" aria-hidden /> Crear producto
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* Scrollable items */}
              <div className="min-h-0 flex-1 overflow-auto">
                {!hasItems ? (
                  <div
                    className="mx-4 my-6 flex h-52 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border-strong text-muted-foreground transition-colors hover:bg-muted/60 sm:mx-5"
                    onClick={() => setIsSearchOpen(true)}
                  >
                    <ShoppingBag className="h-10 w-10 text-subtle-foreground" aria-hidden />
                    <p className="text-sm font-medium">Haz clic para buscar artículos en el inventario</p>
                    <p className="text-xs text-subtle-foreground">O usa "Crear Producto" para uno nuevo</p>
                  </div>
                ) : (
                  <div>
                    {/* ── Column headers — fixed layout ── */}
                    <div className={cn(ITEM_GRID, "type-eyebrow border-b bg-muted/40 px-4 py-2")}>
                      <div>Artículo</div>
                      <div className="text-center">Cantidad</div>
                      <div className="text-right">Costo Unit.</div>
                      <div className="text-right">Subtotal</div>
                      <div className="text-right">P. Venta</div>
                      <div className="text-center">Svc</div>
                      <div />
                    </div>

                    {/* ── Rows ── */}
                    <div className="divide-y">
                      {fields.map((field, index) => {
                        const qty = Number(watchedItems[index]?.quantity ?? 1);
                        const cost = Number(watchedItems[index]?.purchasePrice ?? 0);
                        const sale = Number(watchedItems[index]?.sellingPrice ?? 0);
                        const subtotal = qty * cost;
                        const addToSvc = itemToggles[index] !== false; // default true

                        return (
                          <div
                            key={field.id}
                            className={cn(
                              ITEM_GRID,
                              "group px-4 py-2.5 transition-colors hover:bg-muted/60",
                              addToSvc && "bg-muted/40"
                            )}
                          >
                            {/* Artículo */}
                            <div className="flex items-center gap-2 min-w-0 pr-2">
                              <div className={cn("shrink-0 rounded-sm p-1", addToSvc ? "bg-primary/10 text-foreground" : "bg-info-soft text-info")}>
                                <Package className="h-3 w-3" aria-hidden />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-medium truncate">{watchedItems[index]?.itemName || "—"}</p>
                              </div>
                            </div>

                            {/* Cantidad con +/− */}
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="size-7 shrink-0"
                                onClick={() => adjustQty(index, -1)}
                                aria-label={`Restar uno a ${watchedItems[index]?.itemName || "el artículo"}`}
                              >
                                <Minus className="h-3 w-3" aria-hidden />
                              </Button>
                              <Input
                                type="number" step="0.001" min="0.001"
                                size="sm"
                                containerClassName="w-12 shrink-0 [&_input]:h-7 [&_input]:px-0 [&_input]:text-center [&_input]:text-xs"
                                aria-label={`Cantidad de ${watchedItems[index]?.itemName || "el artículo"}`}
                                value={qty}
                                onChange={(e) => form.setValue(`items.${index}.quantity`, Number(e.target.value))}
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="size-7 shrink-0"
                                onClick={() => adjustQty(index, 1)}
                                aria-label={`Sumar uno a ${watchedItems[index]?.itemName || "el artículo"}`}
                              >
                                <Plus className="h-3 w-3" aria-hidden />
                              </Button>
                            </div>

                            {/* Costo unitario */}
                            <div className="flex items-center justify-end">
                              <div className="relative w-full max-w-[100px]">
                                <span className="absolute left-2 top-1/2 z-10 -translate-y-1/2 text-xs text-muted-foreground" aria-hidden>$</span>
                                <Input
                                  type="number" step="0.01" min="0"
                                  size="sm"
                                  containerClassName="[&_input]:h-7 [&_input]:pl-4 [&_input]:pr-1 [&_input]:text-right [&_input]:text-xs"
                                  aria-label={`Costo unitario de ${watchedItems[index]?.itemName || "el artículo"}`}
                                  value={cost}
                                  onChange={(e) => form.setValue(`items.${index}.purchasePrice`, Number(e.target.value))}
                                />
                              </div>
                            </div>

                            {/* Subtotal — read only */}
                            <div className="text-right">
                              <span className="text-sm font-semibold tabular-nums">{formatCurrency(subtotal)}</span>
                            </div>

                            {/* Precio de venta */}
                            <div className="flex items-center justify-end">
                              <div className="relative w-full max-w-[90px]">
                                <span className="absolute left-2 top-1/2 z-10 -translate-y-1/2 text-xs text-muted-foreground" aria-hidden>$</span>
                                <Input
                                  type="number" step="0.01" min="0"
                                  size="sm"
                                  containerClassName="[&_input]:h-7 [&_input]:pl-4 [&_input]:pr-1 [&_input]:text-right [&_input]:text-xs"
                                  aria-label={`Precio de venta de ${watchedItems[index]?.itemName || "el artículo"}`}
                                  value={sale}
                                  onChange={(e) => form.setValue(`items.${index}.sellingPrice`, Number(e.target.value))}
                                />
                              </div>
                            </div>

                            {/* Switch: cargar al servicio */}
                            <div className="flex justify-center">
                              <Switch
                                checked={addToSvc}
                                onCheckedChange={(v) => toggleItem(index, v)}
                                className="scale-75"
                                aria-label={`Cargar ${watchedItems[index]?.itemName || "el artículo"} al servicio`}
                              />
                            </div>

                            {/* Delete */}
                            <div className="flex justify-center">
                              <Button
                                type="button" variant="ghost" size="icon"
                                className="size-7 text-destructive transition-opacity hover:bg-destructive-soft hover:text-destructive focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                                onClick={() => handleRemove(index)}
                                aria-label={`Quitar ${watchedItems[index]?.itemName || "el artículo"} de la compra`}
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Total footer */}
              {hasItems && (
                <div className="flex items-center justify-between gap-3 border-t bg-muted/40 px-4 py-3 sm:px-5">
                  <div className="space-y-0.5 text-xs text-muted-foreground">
                    <p>{fields.length} artículo{fields.length > 1 ? "s" : ""}</p>
                    <p>
                      <span className="inline-flex items-center gap-1">
                        <span className="inline-block h-3 w-3 rounded-sm border bg-muted" aria-hidden />
                        = se cargará al servicio
                      </span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="type-eyebrow">Total de compra</p>
                    <p className="type-figure text-2xl">{formatCurrency(total)}</p>
                  </div>
                </div>
              )}
            </div>

            {/* ══ RIGHT: Form ═════════════════════════════════════════════ */}
            <div className="flex w-full shrink-0 flex-col md:w-72 xl:w-80">
              <div className="border-b px-4 py-4 sm:px-5">
                <DialogHeader className="text-left">
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <div className="rounded-md bg-muted p-1.5 text-foreground">
                      <PackagePlus className="h-4 w-4" aria-hidden />
                    </div>
                    Datos de Compra
                  </DialogTitle>
                  <DialogDescription className="text-xs mt-1">
                    Completa la información de la factura o nota.
                  </DialogDescription>
                </DialogHeader>
              </div>

              <Form {...form}>
                <form
                  onSubmit={(e) => {
                    // El diálogo vive en un portal dentro del editor: su submit no debe llegar a ningún form de afuera.
                    e.stopPropagation();
                    void form.handleSubmit(handleSubmit)(e);
                  }}
                  className="flex flex-col flex-1"
                >
                  <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">

                    {/* Fecha */}
                    <FormField control={form.control} name="purchaseDate" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="type-eyebrow">Fecha *</FormLabel>
                        <FormControl>
                          <DayPickerField
                            value={field.value instanceof Date ? field.value : undefined}
                            onChange={field.onChange}
                            maxDayKey={todayKey}
                            disabled={isSaving}
                            className="h-control w-full"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />

                    {/* Proveedor */}
                    <FormField control={form.control} name="supplierId" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="type-eyebrow">Proveedor *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger><SelectValue placeholder="Seleccionar..." /></SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {suppliers.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />

                    {/* Folio */}
                    <FormField control={form.control} name="invoiceId" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="type-eyebrow">Folio / Factura</FormLabel>
                        <FormControl><Input {...field} placeholder="FAC-001" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />

                    {/* Método de pago */}
                    <FormField control={form.control} name="paymentMethod" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="type-eyebrow">Método de Pago *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {PURCHASE_PAYMENT_METHODS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />

                    {isCredit && (
                      <FormField control={form.control} name="dueDate" render={({ field }) => (
                        <FormItem>
                          <FormLabel className="type-eyebrow">Vencimiento *</FormLabel>
                          <FormControl>
                            <DayPickerField
                              value={field.value}
                              onChange={field.onChange}
                              minDayKey={purchaseDayKey}
                              placeholder="Elige el día de pago"
                              disabled={isSaving}
                              className="h-control w-full"
                            />
                          </FormControl>
                          <FormDescription>Fecha mínima: el día de la compra.</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )} />
                    )}

                    {/* Destino del servicio */}
                    {serviceItemNames.length > 0 && (
                      <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
                        <div className="flex items-center gap-2">
                          <Link className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                          <p id="purchase-target-label" className="text-xs font-semibold">Trabajo de destino</p>
                        </div>
                        <Select value={String(targetServiceIndex)} onValueChange={(v) => setTargetServiceIndex(Number(v))}>
                          <SelectTrigger className="h-9 text-xs" aria-labelledby="purchase-target-label">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {serviceItemNames.map(s => (
                              <SelectItem key={s.index} value={String(s.index)} className="text-xs">{s.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          Usa el switch (Svc) por artículo para elegir cuáles se cargan a este trabajo.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Buttons */}
                  <div className="border-t p-4 space-y-2">
                    <Button type="submit" disabled={isSaving || !hasItems} className="h-touch w-full gap-2 md:h-control">
                      <Receipt className="h-4 w-4" aria-hidden />
                      {isSaving ? "Registrando..." : "Registrar Compra"}
                    </Button>
                    <Button type="button" variant="outline" className="h-touch w-full md:h-control" onClick={() => onOpenChange(false)}>
                      Regresar
                    </Button>
                  </div>
                </form>
              </Form>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Search existing inventory */}
      <InventorySearchDialog
        open={isSearchOpen}
        onOpenChange={setIsSearchOpen}
        onItemSelected={handleItemSelected}
        onNewItemRequest={canCreateItems ? () => { setIsSearchOpen(false); setIsCreateOpen(true); } : undefined}
      />

      {/* Create new inventory item */}
      <ItemDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        item={null}
        categories={posCats}
        suppliers={suppliers}
        onSave={handleNewItemSaved}
      />
    </>
  );
}
