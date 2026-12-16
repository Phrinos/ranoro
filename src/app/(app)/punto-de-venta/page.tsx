// src/app/(app)/punto-de-venta/page.tsx
"use client";
import { RequirePermission } from "@/components/auth/RequirePermission";

import React, { useEffect, useMemo, useRef } from "react";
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

  // En móvil la tira se desplaza por dentro: la pestaña activa (p. ej. ?tab=credito) debe quedar a la vista.
  const tabRefs = useRef<Partial<Record<TabValue, HTMLButtonElement | null>>>({});
  useEffect(() => {
    if (activeTab) tabRefs.current[activeTab]?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeTab, isLoading]);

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
      <header className="min-w-0 space-y-2">
        <h1 className="type-display text-3xl text-foreground md:text-4xl">Punto de venta</h1>
        <p className="text-sm text-muted-foreground">
          Inventario, compras, ventas, crédito de clientes y proveedores en un solo lugar.
        </p>
      </header>

      <div className="flex gap-1 overflow-x-auto rounded-lg bg-muted p-1" role="tablist" aria-label="Secciones del punto de venta">
        {visibleTabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            ref={(el) => { tabRefs.current[tab.value] = el; }}
            aria-selected={activeTab === tab.value}
            onClick={() => handleTabChange(tab.value)}
            className={cn(
              "min-h-touch flex-1 whitespace-nowrap rounded-md px-3 text-sm ring-offset-background transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-control sm:px-4",
              activeTab === tab.value
                ? "bg-card font-semibold text-foreground shadow-sm"
                : "font-medium text-muted-foreground hover:text-foreground"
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
