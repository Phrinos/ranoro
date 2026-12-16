// src/app/(app)/punto-de-venta/components/inventory-tab.tsx
"use client";

import React, { useState, useMemo, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency, cn } from "@/lib/utils";
import {
  Search, PlusCircle, Package, Wrench, AlertTriangle,
  ChevronLeft, ChevronRight, PackageX, Edit, Archive, ArchiveRestore, SlidersHorizontal,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { inventoryService, type ItemInput } from "@/lib/services/inventory.service";
import { isLowStock, isOutOfStock } from "@/lib/pos/inventory-math";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { IVA_RATE, round2 } from "@/lib/money";
import type { Supplier } from "@/types";
import type { PosInventoryItem, PosCategory } from "../hooks/use-pos-data";
import { ItemDialog, type ItemFormValues } from "./dialogs/item-dialog";
import { StockAdjustDialog, type StockAdjustValues } from "./dialogs/stock-adjust-dialog";

const PAGE_SIZE = 25;

interface Props {
  items: PosInventoryItem[];
  archivedItems: PosInventoryItem[];
  categories: PosCategory[];
  suppliers: Supplier[];
}

type QuickFilter = "all" | "product" | "service" | "low_stock" | "out_of_stock";

const toItemInput = (values: ItemFormValues): ItemInput => ({
  name: values.name,
  category: values.category,
  isService: values.isService,
  costPrice: values.costPrice,
  salePrice: values.salePrice,
  lowStockThreshold: values.lowStockThreshold,
  unitType: values.unitType,
  sku: values.sku,
  brand: values.brand,
  description: values.description,
  supplierId: values.supplierId,
  supplierName: values.supplierName,
  stock: values.stock,
});

/** Margen sobre el precio sin IVA, para que sea comparable con la utilidad de los reportes. */
const marginPct = (item: PosInventoryItem): number | null => {
  const net = item.salePrice / (1 + IVA_RATE);
  if (!(net > 0)) return null;
  return round2(((net - item.costPrice) / net) * 100);
};

function StockLabel({ item }: { item: PosInventoryItem }) {
  if (item.isService) return <span className="text-xs text-muted-foreground">—</span>;
  const out = isOutOfStock(item);
  const low = isLowStock(item);
  return (
    <span className={cn("font-bold text-sm", out ? "text-red-600" : low ? "text-amber-600" : "text-foreground")}>
      {out && <PackageX className="inline h-3.5 w-3.5 mr-1" />}
      {low && <AlertTriangle className="inline h-3.5 w-3.5 mr-1" />}
      {out ? (item.stock < 0 ? `Sin stock (−${Math.abs(item.stock)})` : "Sin stock") : `${item.stock} ${item.unitType ?? ""}`}
    </span>
  );
}

function ItemActions({
  item, archivedView, canEdit, canDelete, onEdit, onAdjust, onRestore,
}: {
  item: PosInventoryItem;
  archivedView: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (item: PosInventoryItem) => void;
  onAdjust: (item: PosInventoryItem) => void;
  onRestore: (item: PosInventoryItem) => void;
}) {
  return (
    <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      {archivedView ? (
        canDelete && (
          <Button variant="outline" size="sm" onClick={() => onRestore(item)}>
            <ArchiveRestore className="mr-1.5 h-4 w-4" /> Restaurar
          </Button>
        )
      ) : (
        <>
          {canEdit && !item.isService && (
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Ajustar stock de ${item.name}`} title="Ajustar stock" onClick={() => onAdjust(item)}>
              <SlidersHorizontal className="h-4 w-4" />
            </Button>
          )}
          {canEdit && (
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Editar ${item.name}`} title="Editar" onClick={() => onEdit(item)}>
              <Edit className="h-4 w-4" />
            </Button>
          )}
        </>
      )}
    </div>
  );
}

export function InventoryTab({ items, archivedItems, categories, suppliers }: Props) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const canCreate = permissions.has("inventory:create");
  const canEdit = permissions.has("inventory:edit");
  const canDelete = permissions.has("inventory:delete");
  const canViewCosts = permissions.has("inventory:view_costs");

  const [search, setSearch] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [archivedView, setArchivedView] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState<PosInventoryItem | null>(null);
  const [adjustItem, setAdjustItem] = useState<PosInventoryItem | null>(null);
  const [page, setPage] = useState(1);

  const source = archivedView ? archivedItems : items;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return source.filter((item) => {
      if (q && !`${item.name} ${item.sku ?? ""} ${item.brand ?? ""}`.toLowerCase().includes(q)) return false;
      if (quickFilter === "product" && item.isService) return false;
      if (quickFilter === "service" && !item.isService) return false;
      if (quickFilter === "low_stock" && !isLowStock(item)) return false;
      if (quickFilter === "out_of_stock" && !isOutOfStock(item)) return false;
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      return true;
    });
  }, [source, search, quickFilter, categoryFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const resetPage = () => setPage(1);

  const userId = currentUser?.id;
  const userName = currentUser?.name;
  const actor = useMemo(() => (userId ? { id: userId, name: userName ?? "" } : null), [userId, userName]);

  const reportError = useCallback((e: unknown, title: string) => {
    if (!(e instanceof PosError)) console.error(title, e);
    toast({ title, description: posErrorMessage(e, "Inténtalo de nuevo."), variant: "destructive" });
  }, [toast]);

  const handleSave = useCallback(async (values: ItemFormValues, id?: string) => {
    if (!permissions.has(id ? "inventory:edit" : "inventory:create")) {
      toast({ title: "Sin permiso", description: "No tienes permiso para esta acción.", variant: "destructive" });
      throw new Error("Sin permiso");
    }
    try {
      await inventoryService.saveItem(toItemInput(values), id, actor);
      toast({ title: id ? "Producto actualizado" : "Producto creado" });
    } catch (e) {
      reportError(e, "No se pudo guardar el producto");
      throw e;
    }
  }, [permissions, actor, toast, reportError]);

  const handleArchive = useCallback(async (id: string) => {
    if (!permissions.has("inventory:delete")) {
      toast({ title: "Sin permiso", description: "No tienes permiso para archivar.", variant: "destructive" });
      throw new Error("Sin permiso");
    }
    try {
      await inventoryService.setItemArchived(id, true, actor);
      toast({ title: "Ítem archivado" });
    } catch (e) {
      reportError(e, "No se pudo archivar");
      throw e;
    }
  }, [permissions, actor, toast, reportError]);

  const handleRestore = useCallback(async (item: PosInventoryItem) => {
    if (!permissions.has("inventory:delete")) {
      toast({ title: "Sin permiso", description: "No tienes permiso para restaurar.", variant: "destructive" });
      return;
    }
    try {
      await inventoryService.setItemArchived(item.id, false, actor);
      toast({ title: "Ítem restaurado", description: item.name });
    } catch (e) {
      reportError(e, "No se pudo restaurar");
    }
  }, [permissions, actor, toast, reportError]);

  const handleAdjust = useCallback(async (item: PosInventoryItem, values: StockAdjustValues) => {
    if (!permissions.has("inventory:edit")) {
      toast({ title: "Sin permiso", description: "No tienes permiso para ajustar el stock.", variant: "destructive" });
      throw new Error("Sin permiso");
    }
    try {
      const { delta } = await inventoryService.adjustStock(item.id, { counted: values.counted, reason: values.reason, actor });
      toast({ title: delta === 0 ? "Sin cambios: el stock ya coincidía" : "Stock ajustado", description: item.name });
    } catch (e) {
      reportError(e, "No se pudo ajustar el stock");
      throw e;
    }
  }, [permissions, actor, toast, reportError]);

  const openNew = () => { setEditItem(null); setDialogOpen(true); };
  const openEdit = (item: PosInventoryItem) => {
    if (!canEdit || archivedView) return;
    setEditItem(item);
    setDialogOpen(true);
  };

  const quickFilters: { value: QuickFilter; label: string }[] = [
    { value: "all", label: "Todo" },
    { value: "product", label: "Productos" },
    { value: "service", label: "Servicios" },
    { value: "low_stock", label: "Stock Bajo" },
    { value: "out_of_stock", label: "Sin Stock" },
  ];

  const colCount = 5 + (canViewCosts ? 3 : 0);
  const rowClickable = canEdit && !archivedView;

  return (
    <>
      <div className="space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Input
              placeholder="Buscar nombre, SKU, marca…"
              aria-label="Buscar en el inventario"
              value={search}
              onChange={(e) => { setSearch(e.target.value); resetPage(); }}
              leftIcon={<Search className="h-4 w-4 text-subtle-foreground" aria-hidden />}
            />
          </div>

          <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v); resetPage(); }}>
            <SelectTrigger className="w-[180px] h-10 bg-white border-slate-200">
              <SelectValue placeholder="Categoría" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las categorías</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex w-full gap-1 overflow-x-auto sm:w-auto">
            {quickFilters.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => { setQuickFilter(f.value); resetPage(); }}
                className={cn(
                  "h-10 shrink-0 px-3 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap",
                  quickFilter === f.value
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-border-strong hover:text-foreground"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {filtered.length} resultado{filtered.length !== 1 ? "s" : ""}
          </span>

          <div className="ml-auto flex gap-2">
            <Button
              variant={archivedView ? "default" : "outline"}
              className="h-10"
              onClick={() => { setArchivedView((v) => !v); resetPage(); }}
              aria-pressed={archivedView}
            >
              <Archive className="mr-2 h-4 w-4" /> {archivedView ? "Ver activos" : `Archivados (${archivedItems.length})`}
            </Button>
            {canCreate && !archivedView && (
              <Button onClick={openNew} className="h-10">
                <PlusCircle className="mr-2 h-4 w-4" /> Agregar ítem
              </Button>
            )}
          </div>
        </div>

        {/* Table — desktop */}
        <div className="hidden md:block">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>Ítem</TableHead>
                      <TableHead>Categoría</TableHead>
                      <TableHead className="text-right">Stock</TableHead>
                      {canViewCosts && <TableHead className="text-right">Costo</TableHead>}
                      <TableHead className="text-right">Precio Venta</TableHead>
                      {canViewCosts && <TableHead className="text-right">Valor a costo</TableHead>}
                      {canViewCosts && <TableHead className="text-right">Margen (sin IVA)</TableHead>}
                      <TableHead><span className="sr-only">Acciones</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paged.length > 0 ? paged.map((item) => {
                      const margin = marginPct(item);
                      return (
                        <TableRow key={item.id} className={cn("hover:bg-muted/40", rowClickable && "cursor-pointer")} onClick={() => openEdit(item)}>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <div className={cn("p-1.5 rounded-lg", item.isService ? "bg-purple-100" : "bg-blue-100")}>
                                {item.isService ? <Wrench className="h-3.5 w-3.5 text-purple-600" /> : <Package className="h-3.5 w-3.5 text-blue-600" />}
                              </div>
                              <div>
                                <p className="font-medium text-sm">{item.name}</p>
                                {item.sku && <p className="text-[11px] text-muted-foreground tabular-nums">{item.sku}</p>}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[11px]">{item.category}</Badge>
                          </TableCell>
                          <TableCell className="text-right"><StockLabel item={item} /></TableCell>
                          {canViewCosts && <TableCell className="text-right text-sm text-muted-foreground">{formatCurrency(item.costPrice)}</TableCell>}
                          <TableCell className="text-right font-bold text-sm">{formatCurrency(item.salePrice)}</TableCell>
                          {canViewCosts && (
                            <TableCell className="text-right">
                              {item.isService ? (
                                <span className="text-xs text-muted-foreground">—</span>
                              ) : (
                                <span className="text-sm font-semibold text-emerald-700">
                                  {formatCurrency(Math.max(0, item.stock) * item.costPrice)}
                                </span>
                              )}
                            </TableCell>
                          )}
                          {canViewCosts && (
                            <TableCell className="text-right text-sm">
                              {margin === null ? <span className="text-xs text-muted-foreground">—</span> : (
                                <span className={cn("font-semibold", margin < 0 ? "text-red-600" : "text-foreground")}>{margin}%</span>
                              )}
                            </TableCell>
                          )}
                          <TableCell>
                            <ItemActions
                              item={item}
                              archivedView={archivedView}
                              canEdit={canEdit}
                              canDelete={canDelete}
                              onEdit={openEdit}
                              onAdjust={setAdjustItem}
                              onRestore={handleRestore}
                            />
                          </TableCell>
                        </TableRow>
                      );
                    }) : (
                      <TableRow>
                        <TableCell colSpan={colCount} className="h-32 text-center text-muted-foreground">
                          {archivedView ? "No hay ítems archivados." : "No se encontraron ítems."}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Cards — mobile */}
        <div className="grid grid-cols-1 gap-3 md:hidden">
          {paged.length > 0 ? paged.map((item) => (
            <Card key={item.id} className={cn("transition-shadow", rowClickable && "cursor-pointer hover:shadow-md")} onClick={() => openEdit(item)}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 flex-1 min-w-0">
                    <div className={cn("p-2 rounded-xl shrink-0", item.isService ? "bg-purple-100" : "bg-blue-100")}>
                      {item.isService ? <Wrench className="h-4 w-4 text-purple-600" /> : <Package className="h-4 w-4 text-blue-600" />}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{item.name}</p>
                      {item.sku && <p className="text-[11px] text-muted-foreground tabular-nums">{item.sku}</p>}
                      <Badge variant="outline" className="text-[10px] mt-1">{item.category}</Badge>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-black text-sm">{formatCurrency(item.salePrice)}</p>
                    {canViewCosts && <p className="text-[11px] text-muted-foreground">{formatCurrency(item.costPrice)} costo</p>}
                    {!item.isService && <div className="mt-1"><StockLabel item={item} /></div>}
                  </div>
                </div>
                <div className="mt-2">
                  <ItemActions
                    item={item}
                    archivedView={archivedView}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    onEdit={openEdit}
                    onAdjust={setAdjustItem}
                    onRestore={handleRestore}
                  />
                </div>
              </CardContent>
            </Card>
          )) : (
            <div className="text-center text-muted-foreground py-12">
              {archivedView ? "No hay ítems archivados." : "No se encontraron ítems."}
            </div>
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2">
            <Button variant="outline" size="icon" disabled={currentPage === 1} aria-label="Página anterior" onClick={() => setPage(currentPage - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm text-muted-foreground">
              Página {currentPage} de {totalPages}
            </span>
            <Button variant="outline" size="icon" disabled={currentPage === totalPages} aria-label="Página siguiente" onClick={() => setPage(currentPage + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>

      <ItemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        item={editItem}
        categories={categories}
        suppliers={suppliers}
        onSave={handleSave}
        onDelete={canDelete ? handleArchive : undefined}
      />

      <StockAdjustDialog
        open={adjustItem !== null}
        onOpenChange={(v) => { if (!v) setAdjustItem(null); }}
        item={adjustItem}
        onConfirm={handleAdjust}
      />
    </>
  );
}
