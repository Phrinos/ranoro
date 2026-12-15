// src/app/(app)/punto-de-venta/page.tsx
"use client";
import { RequirePermission } from "@/components/auth/RequirePermission";

import React, { useMemo } from "react";
import { withSuspense } from "@/lib/withSuspense";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/usePermissions";
import { usePosCatalog } from "./hooks/use-pos-data";
import { PosKpis } from "./components/pos-kpis";
import { InventoryTab } from "./components/inventory-tab";
import { CategoriesTab } from "./components/categories-tab";
import { PurchasesTab } from "./components/purchases-tab";
import { SalesTab } from "./components/sales-tab";
import { CreditTab } from "./components/credit-tab";
import { SuppliersTab } from "./components/suppliers-tab";

// Cada pestaña con los permisos que la abren (basta uno). La pestaña activa sale de ?tab (POS-V03, POS-31): los
// enlaces del menú lateral cambian la URL sin volver a montar la página.
const TABS = [
  { value: "inventario", label: "Inventario", permissions: ["inventory:view"] },
  { value: "categorias", label: "Categorías", permissions: ["inventory:view", "inventory:manage_categories"] },
  { value: "compras", label: "Compras", permissions: ["purchases:view"] },
  { value: "ventas", label: "Ventas", permissions: ["pos:view_sales"] },
  { value: "credito", label: "Crédito", permissions: ["pos:view_sales"] },
  { value: "proveedores", label: "Proveedores", permissions: ["suppliers:view", "purchases:view"] },
] as const;

type TabValue = (typeof TABS)[number]["value"];

function PuntoDeVentaPageInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const permissions = usePermissions();

  const visibleTabs = useMemo(
    () => TABS.filter((t) => t.permissions.some((p) => permissions.has(p))),
    [permissions],
  );
  const requested = searchParams.get("tab");
  const activeTab: TabValue | undefined =
    visibleTabs.find((t) => t.value === requested)?.value ?? visibleTabs[0]?.value;

  const canSeeSuppliers = permissions.has("suppliers:view") || permissions.has("purchases:view");
  const { items, archivedItems, categories, suppliers, isLoading, kpis } = usePosCatalog({ suppliers: canSeeSuppliers });
  const itemCosts = useMemo(
    () => new Map([...items, ...archivedItems].map((i) => [i.id, i.costPrice] as const)),
    [items, archivedItems],
  );

  const handleTabChange = (tab: TabValue) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="mb-6 pl-4 border-l-[3px] border-primary">
        <h1 className="text-2xl font-black tracking-tight">Punto de Venta</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Inventario, compras, ventas, crédito de clientes y proveedores en un solo lugar.
        </p>
      </div>

      <div className="flex gap-1 p-1.5 bg-muted/70 backdrop-blur-xs rounded-xl overflow-x-auto ring-1 ring-muted mb-4" role="tablist">
        {visibleTabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.value}
            onClick={() => handleTabChange(tab.value)}
            className={cn(
              "shrink-0 flex-1 min-w-[90px] px-4 py-2.5 rounded-lg text-sm font-bold transition-all duration-200 whitespace-nowrap",
              activeTab === tab.value
                ? "bg-red-700 text-white shadow-md scale-[1.02]"
                : "text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "inventario" && <PosKpis kpis={kpis} />}

      <div>
        {activeTab === "inventario" && (
          <InventoryTab items={items} archivedItems={archivedItems} categories={categories} suppliers={suppliers} />
        )}
        {activeTab === "categorias" && <CategoriesTab categories={categories} items={items} />}
        {activeTab === "compras" && <PurchasesTab suppliers={suppliers} items={items} categories={categories} />}
        {activeTab === "ventas" && <SalesTab costs={itemCosts} />}
        {activeTab === "credito" && <CreditTab />}
        {activeTab === "proveedores" && <SuppliersTab suppliers={suppliers} />}
      </div>
    </div>
  );
}

const PuntoDeVentaWithSuspense = withSuspense(PuntoDeVentaPageInner, null);
export default function PuntoDeVentaPage() {
  return (
    <RequirePermission permission={["pos:view_sales", "pos:create_sale", "inventory:view", "purchases:view", "suppliers:view"]}>
      <PuntoDeVentaWithSuspense />
    </RequirePermission>
  );
}
