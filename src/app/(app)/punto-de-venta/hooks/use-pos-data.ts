// src/app/(app)/punto-de-venta/hooks/use-pos-data.ts
"use client";

// Datos del punto de venta, separados por pantalla (POS-18): el catálogo (artículos, categorías, proveedores) vive en
// un listener; ventas y compras se leen por rango de fechas; las cuentas por pagar y los créditos, solo los abiertos.
// Cada hook recibe `enabled` para no escuchar lo que el rol no puede leer (las reglas lo negarían).
import { useEffect, useMemo, useState } from "react";
import type { PayableAccount, SaleReceipt, Supplier } from "@/types";
import { inventoryService, purchaseService, saleService } from "@/lib/services";
import { subscribeDateRange, LIVE_META_LOADING, type LiveMeta } from "@/lib/services/range-query";
import { mxDayKeysRange, parseAnyDate } from "@/lib/date-mx";
import { toNumber } from "@/lib/money";
import { DEFAULT_LOW_STOCK_THRESHOLD, isArchivedItem, isLowStock, isOutOfStock, itemStock } from "@/lib/pos/inventory-math";

// ── Tipos ─────────────────────────────────────────────────────────────────────
export interface PosInventoryItem {
  id: string;
  name: string;
  sku?: string;
  description?: string;
  category: string;
  brand?: string;
  isService: boolean;
  unitType?: string;
  costPrice: number;
  salePrice: number;
  stock: number;
  lowStockThreshold: number;
  supplierId?: string;
  supplierName?: string;
  isArchived: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PosCategory {
  id: string;
  name: string;
  type: "product" | "service";
}

export type PosPayableAccount = PayableAccount & {
  payments?: Array<{ amount?: number; method?: string; date?: string; userName?: string; note?: string }>;
  purchaseId?: string;
  [k: string]: unknown;
};

export interface PosPurchase {
  id: string;
  supplierId: string;
  supplierName: string;
  invoiceId: string;
  invoiceDate: string;
  invoiceTotal: number;
  paymentMethod: string;
  status: string;
  items: Array<{ inventoryItemId?: string; itemName?: string; quantity?: number; purchasePrice?: number; sellingPrice?: number | null; subtotal?: number }>;
  dueDate?: unknown;
  note?: string;
  taxes?: number | null;
  payableAccountId?: string | null;
  [k: string]: unknown;
}

const isoOf = (v: unknown): string | undefined => parseAnyDate(v)?.toISOString();

export function docToItem(data: Record<string, unknown> & { id: string }): PosInventoryItem {
  return {
    id: data.id,
    name: String(data.name ?? ""),
    sku: data.sku as string | undefined,
    description: data.description as string | undefined,
    category: String(data.category ?? ""),
    brand: data.brand as string | undefined,
    isService: data.isService === true,
    unitType: data.unitType as string | undefined,
    costPrice: toNumber(data.costPrice ?? data.unitPrice),
    salePrice: toNumber(data.salePrice ?? data.sellingPrice),
    stock: itemStock(data),
    lowStockThreshold: toNumber(data.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD),
    supplierId: data.supplierId as string | undefined,
    supplierName: data.supplierName as string | undefined,
    isArchived: isArchivedItem(data),
    createdAt: isoOf(data.createdAt),
    updatedAt: isoOf(data.updatedAt),
  };
}

// ── Catálogo ──────────────────────────────────────────────────────────────────
export interface PosCatalog {
  /** Sin archivados: lo que se vende y se compra. */
  items: PosInventoryItem[];
  archivedItems: PosInventoryItem[];
  categories: PosCategory[];
  suppliers: Supplier[];
  isLoading: boolean;
  kpis: {
    totalProducts: number;
    totalServices: number;
    lowStock: number;
    outOfStock: number;
    inventoryValue: number;
    inventorySaleValue: number;
  };
}

export function usePosCatalog({ suppliers: withSuppliers = true }: { suppliers?: boolean } = {}): PosCatalog {
  const [allItems, setAllItems] = useState<PosInventoryItem[]>([]);
  const [categories, setCategories] = useState<PosCategory[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const mark = (key: string) => () =>
      setLoaded((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    const unsubs = [
      inventoryService.onItemDocsUpdate((docs) => {
        setAllItems(docs.map(docToItem));
        mark("items")();
      }, mark("items")),
      inventoryService.onCategoriesUpdate((cats) => {
        setCategories(cats.map((c) => ({ id: c.id, name: c.name, type: c.type === "service" ? "service" : "product" })));
        mark("categories")();
      }, mark("categories")),
    ];
    if (withSuppliers) {
      unsubs.push(
        inventoryService.onSuppliersUpdate((list) => {
          setSuppliers(list);
          mark("suppliers")();
        }, mark("suppliers")),
      );
    }
    return () => unsubs.forEach((u) => u());
  }, [withSuppliers]);

  const items = useMemo(() => allItems.filter((i) => !i.isArchived), [allItems]);
  const archivedItems = useMemo(() => allItems.filter((i) => i.isArchived), [allItems]);

  const kpis = useMemo(() => {
    const products = items.filter((i) => !i.isService);
    return {
      totalProducts: products.length,
      totalServices: items.length - products.length,
      lowStock: products.filter((i) => isLowStock(i)).length,
      outOfStock: products.filter((i) => isOutOfStock(i)).length,
      inventoryValue: products.reduce((s, i) => s + Math.max(0, i.stock) * i.costPrice, 0),
      inventorySaleValue: products.reduce((s, i) => s + Math.max(0, i.stock) * i.salePrice, 0),
    };
  }, [items]);

  return {
    items,
    archivedItems,
    categories,
    suppliers,
    isLoading: loaded.size < (withSuppliers ? 3 : 2),
    kpis,
  };
}

// ── Ventas y compras por rango (llaves de día de CDMX, ambas incluidas) ───────
export interface DayKeyRange {
  fromKey: string;
  toKey: string;
}

const EMPTY_DOCS: never[] = [];
const IDLE_META: LiveMeta = { loaded: true, fromCache: false, error: null };

function useRangeDocs<T>(collectionName: string, field: string, range: DayKeyRange | null, enabled: boolean) {
  const fromKey = range?.fromKey ?? "";
  const toKey = range?.toKey ?? "";
  const activeKey = enabled && fromKey && toKey ? `${collectionName}|${field}|${fromKey}|${toKey}` : "";
  const [snapshot, setSnapshot] = useState<{ key: string; docs: T[]; meta: LiveMeta }>({
    key: "",
    docs: EMPTY_DOCS,
    meta: LIVE_META_LOADING,
  });

  useEffect(() => {
    if (!activeKey) return;
    return subscribeDateRange(collectionName, field, mxDayKeysRange(fromKey, toKey), (list, m) => {
      setSnapshot({ key: activeKey, docs: list as unknown as T[], meta: m });
    });
  }, [collectionName, field, fromKey, toKey, activeKey]);

  if (!activeKey) return { docs: EMPTY_DOCS as T[], meta: IDLE_META };
  if (snapshot.key !== activeKey) return { docs: EMPTY_DOCS as T[], meta: LIVE_META_LOADING };
  return { docs: snapshot.docs, meta: snapshot.meta };
}

export function useSalesInRange(range: DayKeyRange | null, enabled = true) {
  const { docs, meta } = useRangeDocs<SaleReceipt>("sales", "saleDate", range, enabled);
  const sales = useMemo(
    () => [...docs].sort((a, b) => (parseAnyDate(b.saleDate)?.getTime() ?? 0) - (parseAnyDate(a.saleDate)?.getTime() ?? 0)),
    [docs],
  );
  return { sales, meta };
}

export function usePurchasesInRange(range: DayKeyRange | null, enabled = true) {
  const { docs, meta } = useRangeDocs<PosPurchase>("purchases", "invoiceDate", range, enabled);
  const purchases = useMemo(
    () => [...docs].sort((a, b) => (parseAnyDate(b.invoiceDate)?.getTime() ?? 0) - (parseAnyDate(a.invoiceDate)?.getTime() ?? 0)),
    [docs],
  );
  return { purchases, meta };
}

// ── Saldos abiertos ───────────────────────────────────────────────────────────
export function useOpenPayables(enabled = true) {
  const [prevEnabled, setPrevEnabled] = useState(enabled);
  const [state, setState] = useState<{ payables: PosPayableAccount[]; loaded: boolean; error: string | null }>({
    payables: [],
    loaded: !enabled,
    error: null,
  });
  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled);
    setState({ payables: [], loaded: !enabled, error: null });
  }
  useEffect(() => {
    if (!enabled) return;
    return purchaseService.onOpenPayables(
      (list) => {
        setState({ payables: list as PosPayableAccount[], loaded: true, error: null });
      },
      () => {
        setState((prev) => ({
          ...prev,
          loaded: true,
          error: 'No se pudieron leer las cuentas por pagar. Revisa tu conexión y recarga la página.',
        }));
      },
    );
  }, [enabled]);
  return state;
}

export function useOpenCreditSales(enabled = true) {
  const [prevEnabled, setPrevEnabled] = useState(enabled);
  const [state, setState] = useState<{ sales: SaleReceipt[]; loaded: boolean; error: string | null }>({
    sales: [],
    loaded: !enabled,
    error: null,
  });
  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled);
    setState({ sales: [], loaded: !enabled, error: null });
  }
  useEffect(() => {
    if (!enabled) return;
    return saleService.onOpenCreditSales(
      (list) => {
        setState({ sales: list, loaded: true, error: null });
      },
      () => {
        setState((prev) => ({
          ...prev,
          loaded: true,
          error: 'No se pudieron leer las ventas a crédito. Revisa tu conexión y recarga la página.',
        }));
      },
    );
  }, [enabled]);
  return state;
}
