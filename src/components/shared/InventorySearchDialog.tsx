// src/components/shared/InventorySearchDialog.tsx
"use client";

// Buscador de artículos del inventario (SHARED-08). Usa la lista que le pase quien lo abre (el POS ya la tiene en vivo);
// si no recibe lista, la lee UNA vez al abrir, sin listener. Nunca ofrece archivados y respeta `includeServices`
// (una compra no lleva servicios).
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PackagePlus, Tags, Package, Car, Search as SearchIcon, Loader2 } from "lucide-react";
import type { InventoryItem } from "@/types";
import { formatCurrency, cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { inventoryService } from "@/lib/services/inventory.service";
import { toNumber } from "@/lib/money";
import { isLowStock, isOutOfStock } from "@/lib/pos/inventory-math";

/** Cualquier forma de artículo que circula en la app (documento crudo, InventoryItem o el del POS). */
export interface SearchableItem {
  id: string;
  name?: string;
  sku?: string;
  category?: string;
  brand?: string;
  description?: string;
  unitType?: string;
  isService?: boolean;
  isArchived?: boolean;
  stock?: number;
  quantity?: number;
  costPrice?: number;
  unitPrice?: number;
  salePrice?: number;
  sellingPrice?: number;
  lowStockThreshold?: number;
  supplierName?: string;
  supplier?: string;
}

interface InventorySearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inventoryItems?: ReadonlyArray<SearchableItem>;
  onItemSelected: (item: InventoryItem, quantity: number) => void;
  onNewItemRequest?: (searchTerm: string) => void;
  includeServices?: boolean;
}

const normalize = (s?: string) =>
  (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function toInventoryItem(d: SearchableItem): InventoryItem {
  return {
    id: d.id,
    name: d.name ?? "",
    sku: d.sku ?? "",
    category: d.category ?? "",
    supplier: d.supplierName ?? d.supplier ?? "",
    isService: d.isService === true,
    quantity: toNumber(d.stock ?? d.quantity),
    unitPrice: toNumber(d.costPrice ?? d.unitPrice),
    sellingPrice: toNumber(d.salePrice ?? d.sellingPrice),
    lowStockThreshold: toNumber(d.lowStockThreshold ?? 5),
    brand: d.brand,
    description: d.description,
    unitType: d.unitType,
  };
}

export function InventorySearchDialog({
  open,
  onOpenChange,
  inventoryItems,
  onItemSelected,
  onNewItemRequest,
  includeServices = true,
}: InventorySearchDialogProps) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [searchTerm, setSearchTerm] = useState("");
  const [fetched, setFetched] = useState<SearchableItem[] | null>(null);
  const [fetchError, setFetchError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const hasList = inventoryItems !== undefined;

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setSearchTerm("");
      if (!hasList) {
        setFetched(null);
        setFetchError(false);
      }
    }
  }

  useEffect(() => {
    if (!open || hasList) return;
    let cancelled = false;
    inventoryService
      .getActiveItemDocs()
      .then((docs) => {
        if (!cancelled) setFetched(docs as SearchableItem[]);
      })
      .catch((err: unknown) => {
        console.warn("[InventorySearch] no se pudo leer el inventario:", err);
        if (!cancelled) {
          setFetched([]);
          setFetchError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, hasList]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [open]);

  const source = hasList ? inventoryItems : fetched;
  const isLoading = source === null;

  const items = useMemo(
    () =>
      (source ?? [])
        .filter((d) => d.isArchived !== true && (includeServices || d.isService !== true))
        .map(toInventoryItem),
    [source, includeServices],
  );

  const filteredItems = useMemo(() => {
    const trimmed = searchTerm.trim();
    const inStockFirst = (a: InventoryItem, b: InventoryItem) =>
      Number(isOutOfStock(a)) - Number(isOutOfStock(b)) || a.name.localeCompare(b.name, "es");
    if (!trimmed) return [...items].sort(inStockFirst).slice(0, 30);
    if (trimmed.length < 2) return [];
    const tokens = normalize(trimmed).split(/\s+/).filter(Boolean);
    return items
      .filter((item) => {
        const haystack = normalize([item.name, item.sku, item.brand, item.category].filter(Boolean).join(" "));
        return tokens.every((t) => haystack.includes(t));
      })
      .sort(inStockFirst)
      .slice(0, 100);
  }, [items, searchTerm]);

  const handleSelect = (item: InventoryItem) => {
    onItemSelected(item, 1);
    onOpenChange(false);
  };

  const handleClose = () => {
    setSearchTerm("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); else onOpenChange(true); }}>
      <DialogContent className="sm:max-w-3xl p-0 overflow-hidden">
        <DialogHeader className="p-6 pb-3 border-b">
          <DialogTitle>Buscar en Inventario</DialogTitle>
          <DialogDescription>
            {items.length > 0
              ? `${items.length} artículos disponibles. Escribe para filtrar.`
              : "Busca por nombre, categoría o SKU."}
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 pt-4">
          <div className="relative">
            <Input
              ref={inputRef}
              placeholder="Buscar por nombre, SKU, categoría, marca..."
              aria-label="Buscar artículo del inventario"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<SearchIcon className="h-4 w-4 text-subtle-foreground" aria-hidden />}
              autoFocus
            />
          </div>
        </div>

        <div className="px-6 pb-2">
          {/* div simple en vez del ScrollArea de Radix: con él hacía falta doble clic para enfocar */}
          <div className="h-[50vh] overflow-y-auto pr-1">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground font-medium">Cargando inventario...</p>
              </div>
            ) : searchTerm.trim().length > 0 && searchTerm.trim().length < 2 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-2 text-muted-foreground">
                <SearchIcon className="h-8 w-8 opacity-20" />
                <p className="text-sm font-medium">Escribe al menos 2 caracteres...</p>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-2">
                <p className="text-muted-foreground text-sm">
                  {fetchError
                    ? "No se pudo cargar el inventario. Cierra y vuelve a intentar."
                    : items.length === 0
                      ? "No hay artículos en el inventario."
                      : "No se encontraron artículos que coincidan."}
                </p>
                {!!onNewItemRequest && (
                  <Button variant="link" onClick={() => onNewItemRequest(searchTerm)} className="font-bold text-primary">
                    <PackagePlus className="mr-2 h-4 w-4" />
                    ¿Registrar como Nuevo Artículo?
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-0.5 pr-2">
                {filteredItems.map((item) => {
                  const out = isOutOfStock(item);
                  const low = isLowStock(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item)}
                      className="flex flex-col items-start gap-1.5 w-full text-left cursor-pointer border-b last:border-0 hover:bg-muted/50 active:bg-muted/70 transition-colors p-3 rounded-md"
                    >
                      <div className="flex items-center justify-between w-full gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <Badge variant="secondary" className="shrink-0 text-[9px] font-bold uppercase tracking-wider h-5">
                            {item.category || "General"}
                          </Badge>
                          <span className="font-bold text-base truncate">{item.name}</span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-bold text-primary text-lg">
                            {formatCurrency(item.sellingPrice ?? 0)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-6 text-xs text-muted-foreground">
                        {item.sku && (
                          <div className="flex items-center gap-1.5">
                            <Tags className="h-3.5 w-3.5 opacity-50" />
                            <span>SKU: <span className="font-medium text-foreground">{item.sku}</span></span>
                          </div>
                        )}
                        {!item.isService && (
                          <div className="flex items-center gap-1.5">
                            <Package className="h-3.5 w-3.5 opacity-50" />
                            <span>
                              Stock:{" "}
                              <span className={cn("font-bold", out ? "text-destructive" : low ? "text-amber-600" : "text-foreground")}>
                                {out ? `Sin stock (${item.quantity})` : item.quantity}
                              </span>
                            </span>
                          </div>
                        )}
                        {item.brand && (
                          <div className="flex items-center gap-1.5">
                            <Car className="h-3.5 w-3.5 opacity-50" />
                            <span>Marca: <span className="font-medium text-foreground">{item.brand}</span></span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="p-4 border-t bg-muted/10">
          {!!onNewItemRequest && (
            <Button variant="outline" onClick={() => onNewItemRequest(searchTerm)} className="mr-auto">
              <PackagePlus className="mr-2 h-4 w-4" /> Nuevo artículo
            </Button>
          )}
          <Button variant="outline" onClick={handleClose}>Cancelar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
