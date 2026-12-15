
// src/app/(app)/servicios/components/ServiceSuppliesArray.tsx
"use client";

import React, { useState, useCallback } from 'react';
import { useFormContext, useFieldArray, type Control } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PlusCircle, Trash2, Minus, Plus, PackagePlus } from 'lucide-react';
import type { InventoryItem, InventoryCategory, Supplier } from '@/types';
import { useToast } from '@/hooks/use-toast';
import { InventorySearchDialog } from '@/components/shared/InventorySearchDialog';
import { ItemDialog as InventoryItemDialog } from '../../punto-de-venta/components/dialogs/item-dialog';
import type { ItemFormValues as InventoryItemFormValues } from "../../punto-de-venta/components/dialogs/item-dialog";
import { formatCurrency, cn } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';
import { ServicePurchaseDialog } from './dialogs/service-purchase-dialog';

interface ServiceSuppliesArrayProps {
  serviceIndex: number;
  control: any; // O un tipo más específico si tienes uno para todo el formulario
  inventoryItems: InventoryItem[];
  onNewInventoryItemCreated: (formData: InventoryItemFormValues) => Promise<InventoryItem>;
  categories: InventoryCategory[];
  suppliers: Supplier[];
  isReadOnly?: boolean;
}

export function ServiceSuppliesArray({
  serviceIndex,
  control,
  inventoryItems,
  onNewInventoryItemCreated,
  categories,
  suppliers,
  isReadOnly,
}: ServiceSuppliesArrayProps) {
  const { fields, append, remove, update } = useFieldArray({
    control,
    name: `serviceItems.${serviceIndex}.suppliesUsed`,
  });

  const { toast } = useToast();
  const permissions = usePermissions();
  const canViewCosts = permissions.has('inventory:view_costs');

  const [isInventorySearchDialogOpen, setIsInventorySearchDialogOpen] = useState(false);
  const [isNewItemDialogOpen, setIsNewItemDialogOpen] = useState(false);
  const [isPurchaseDialogOpen, setIsPurchaseDialogOpen] = useState(false);
  const [newItemSearchTerm, setNewItemSearchTerm] = useState('');

  const { watch } = useFormContext();
  const serviceItems: any[] = watch('serviceItems') || [];
  const serviceItemNames = serviceItems.map((item: any, idx: number) => ({
    index: idx,
    label: `Trabajo #${idx + 1}${item?.itemName ? ` – ${item.itemName}` : ''}`,
  }));

  const handleAddSupply = useCallback((item: InventoryItem, quantity: number) => {
    append({
      supplyId: item.id,
      supplyName: item.name,
      quantity: quantity || 1,
      unitPrice: item.costPrice || item.unitPrice || 0,  // costPrice es el campo nuevo
      sellingPrice: item.sellingPrice || item.salePrice || 0,
      isService: item.isService,
      unitType: item.unitType,
    });
    setIsInventorySearchDialogOpen(false);
  }, [append]);

  const handleNewItemRequest = (searchTerm: string) => {
    setNewItemSearchTerm(searchTerm);
    setIsInventorySearchDialogOpen(false);
    setIsNewItemDialogOpen(true);
  };

  const handleNewItemSaved = async (formData: InventoryItemFormValues) => {
    try {
      const newItem = await onNewInventoryItemCreated(formData);
      handleAddSupply(newItem, 1);
      setIsNewItemDialogOpen(false);
      toast({ title: 'Insumo Creado y Añadido' });
    } catch (e) {
      console.error(e);
      toast({ title: 'Error', description: 'No se pudo crear el nuevo insumo.', variant: 'destructive' });
    }
  };

  const handleQuantityChange = (supplyIndex: number, delta: number) => {
    const currentSupply = (fields[supplyIndex] as any);
    if (!currentSupply) return;
    const newQuantity = (Number(currentSupply.quantity) || 0) + delta;
    if (newQuantity <= 0) return;
    const inventoryItem = inventoryItems.find(inv => inv.id === currentSupply.supplyId);
    if (inventoryItem && !inventoryItem.isService && newQuantity > (inventoryItem.stock ?? inventoryItem.quantity ?? Infinity)) {
      toast({ title: 'Stock Insuficiente', description: `Solo hay ${inventoryItem.stock ?? inventoryItem.quantity} de ${inventoryItem.name} en inventario.`, variant: 'destructive' });
      return;
    }
    update(supplyIndex, { ...currentSupply, quantity: newQuantity });
  };
  
  const handleManualQuantitySet = (supplyIndex: number, value: string) => {
    const currentSupply = (fields[supplyIndex] as any);
    if (!currentSupply) return;
    const newQuantity = Number(value);
    if (isNaN(newQuantity) || newQuantity < 0) return;
    const itemDetails = inventoryItems.find(inv => inv.id === currentSupply.supplyId);
    if (itemDetails && !itemDetails.isService && newQuantity > (itemDetails.stock ?? itemDetails.quantity ?? Infinity)) {
      toast({ title: 'Stock Insuficiente', description: `Solo hay ${itemDetails.stock ?? itemDetails.quantity} de ${itemDetails.name}.`, variant: 'destructive' });
      return;
    }
    update(supplyIndex, { ...currentSupply, quantity: newQuantity });
  };


  // En móvil: insumo y quitar arriba; costo, cantidad y total abajo. Desde md, una sola fila en el orden del DOM.
  const nameCell = "order-1 col-span-10 min-w-0 md:order-none md:col-span-5";
  const removeCell = "order-2 col-span-2 text-right md:order-none md:col-span-1";
  const costCell = "order-3 col-span-3 text-right md:order-none md:col-span-2";
  const qtyCell = "order-3 col-span-6 md:order-none md:col-span-2";
  const totalCell = cn("order-3 text-right md:order-none", canViewCosts ? "col-span-3 md:col-span-2" : "col-span-6 md:col-span-4");

  return (
    <div className="space-y-2">
      {fields.length > 0 ? (
        <div className="grid grid-cols-12 gap-2 px-2 type-eyebrow">
          <div className={nameCell}>Insumo</div>
          {canViewCosts && <div className={costCell}>Costo unit.</div>}
          <div className={cn(qtyCell, "text-center")}>Cantidad</div>
          <div className={totalCell}>Total</div>
          <div className={removeCell} />
        </div>
      ) : (
        <p className="text-sm text-subtle-foreground">Sin materiales cargados.</p>
      )}

      {fields.map((supplyField, supplyIndex) => {
        const supplyName = (supplyField as any).supplyName;
        return (
          <div key={supplyField.id} className="grid grid-cols-12 items-center gap-2 rounded-md border bg-card p-2">
            <div className={nameCell}>
              <p className="truncate text-sm font-medium">{supplyName}</p>
            </div>

            {canViewCosts && (
              <div className={costCell}>
                <p className="text-sm font-semibold tabular-nums">{formatCurrency((supplyField as any).unitPrice || 0)}</p>
              </div>
            )}

            <div className={qtyCell}>
              <div className="flex items-center justify-center gap-1">
                {!isReadOnly && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-8 shrink-0"
                    onClick={() => handleQuantityChange(supplyIndex, -1)}
                    aria-label={`Restar uno a ${supplyName}`}
                  >
                    <Minus className="h-3 w-3" aria-hidden />
                  </Button>
                )}
                <Input
                  type="number" step="any" min="0.001"
                  size="sm"
                  value={(supplyField as any).quantity ?? ''}
                  onChange={(e) => handleManualQuantitySet(supplyIndex, e.target.value)}
                  className="w-14 shrink-0 [&_input]:px-1 [&_input]:text-center [&_input]:tabular-nums"
                  disabled={isReadOnly}
                  aria-label={`Cantidad de ${supplyName}`}
                />
                {!isReadOnly && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-8 shrink-0"
                    onClick={() => handleQuantityChange(supplyIndex, 1)}
                    aria-label={`Sumar uno a ${supplyName}`}
                  >
                    <Plus className="h-3 w-3" aria-hidden />
                  </Button>
                )}
              </div>
            </div>

            <div className={totalCell}>
              <p className="text-sm font-bold tabular-nums">{formatCurrency(((supplyField as any).quantity || 0) * ((supplyField as any).unitPrice || 0))}</p>
            </div>

            <div className={removeCell}>
              {!isReadOnly && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 text-destructive hover:bg-destructive-soft hover:text-destructive"
                  onClick={() => remove(supplyIndex)}
                  aria-label={`Quitar ${supplyName}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </div>
          </div>
        );
      })}

      {!isReadOnly && (
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setIsInventorySearchDialogOpen(true)}>
            <PlusCircle className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Del inventario
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setIsPurchaseDialogOpen(true)}>
            <PackagePlus className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Registrar compra
          </Button>
        </div>
      )}

      <InventorySearchDialog
        open={isInventorySearchDialogOpen}
        onOpenChange={setIsInventorySearchDialogOpen}
        onItemSelected={handleAddSupply}
        onNewItemRequest={handleNewItemRequest}
      />
      
      <InventoryItemDialog
        open={isNewItemDialogOpen}
        onOpenChange={setIsNewItemDialogOpen}
        onSave={handleNewItemSaved}
        item={{ name: newItemSearchTerm } as any}
        categories={categories as any}
        suppliers={suppliers}
      />

      <ServicePurchaseDialog
        open={isPurchaseDialogOpen}
        onOpenChange={setIsPurchaseDialogOpen}
        suppliers={suppliers}
        inventoryItems={inventoryItems}
        categories={categories}
        defaultServiceItemIndex={serviceIndex}
        serviceItemNames={serviceItemNames}
      />
    </div>
  );
}
