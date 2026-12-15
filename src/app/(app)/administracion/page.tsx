// src/app/(app)/administracion/page.tsx
"use client";
import { RequirePermission } from "@/components/auth/RequirePermission";

import React, { useState } from "react";
import { withSuspense } from "@/lib/withSuspense";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { CorteDiarioTab } from "./components/corte-diario-tab";
import { MovimientosTab } from "./components/movimientos-tab";
import { ResumenMensualTab } from "./components/resumen-mensual-tab";
import { GastosFijosTab } from "./components/gastos-fijos-tab";

const TABS = [
  { value: "corte", label: "Corte de Caja" },
  { value: "movimientos", label: "Movimientos" },
  { value: "resumen", label: "Resumen" },
  { value: "gastos", label: "Gastos Fijos" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

function AdminPageInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const initialTab: TabValue = TABS.find((t) => t.value === requestedTab)?.value ?? "corte";
  const [activeTab, setActiveTab] = useState<TabValue>(initialTab);

  const handleTabChange = (tab: TabValue) => {
    setActiveTab(tab);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="mb-6 pl-4 border-l-[3px] border-primary">
        <h1 className="text-2xl font-black tracking-tight">Administración</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Finanzas del taller: corte de caja, movimientos, resumen del mes y gastos fijos.
        </p>
      </div>

      {/* Tab Pills */}
      <div className="flex gap-1 p-1.5 bg-muted/70 backdrop-blur-xs rounded-xl overflow-x-auto ring-1 ring-muted mb-4">
        {TABS.map((tab) => (
          <button
            key={tab.value}
            onClick={() => handleTabChange(tab.value)}
            className={cn(
              "shrink-0 flex-1 min-w-[100px] px-4 py-2.5 rounded-lg text-sm font-bold transition-all duration-200 whitespace-nowrap",
              activeTab === tab.value
                ? "bg-red-700 text-white shadow-md scale-[1.02]"
                : "text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === "corte" && <CorteDiarioTab />}
        {activeTab === "movimientos" && <MovimientosTab />}
        {activeTab === "resumen" && <ResumenMensualTab />}
        {activeTab === "gastos" && <GastosFijosTab />}
      </div>
    </div>
  );
}

const AdminPageWithSuspense = withSuspense(AdminPageInner, null);
export default function AdminPage() {
  return (
    <RequirePermission permission="finances:view">
      <AdminPageWithSuspense />
    </RequirePermission>
  );
}
