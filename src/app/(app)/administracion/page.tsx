// src/app/(app)/administracion/page.tsx
"use client";
import { RequirePermission } from "@/components/auth/RequirePermission";

import React, { useState } from "react";
import { withSuspense } from "@/lib/withSuspense";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CorteDiarioTab } from "./components/corte-diario-tab";
import { MovimientosTab } from "./components/movimientos-tab";
import { ResumenMensualTab } from "./components/resumen-mensual-tab";
import { GastosFijosTab } from "./components/gastos-fijos-tab";

const TABS = [
  { value: "corte", label: "Corte de caja" },
  { value: "movimientos", label: "Movimientos" },
  { value: "resumen", label: "Resumen del mes" },
  { value: "gastos", label: "Gastos fijos" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const isTab = (v: string): v is TabValue => TABS.some((t) => t.value === v);

function AdminPageInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<TabValue>(requestedTab && isTab(requestedTab) ? requestedTab : "corte");

  const handleTabChange = (tab: string) => {
    if (!isTab(tab)) return;
    setActiveTab(tab);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <header>
        <p className="type-eyebrow">Ventas y dinero</p>
        <h1 className="type-display mt-2 text-3xl md:text-4xl">Caja</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Corte de caja del día, movimientos, resumen del mes y gastos fijos del taller.
        </p>
      </header>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-auto">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value} className="px-4 py-2">
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="corte" className="mt-6"><CorteDiarioTab /></TabsContent>
        <TabsContent value="movimientos" className="mt-6"><MovimientosTab /></TabsContent>
        <TabsContent value="resumen" className="mt-6"><ResumenMensualTab /></TabsContent>
        <TabsContent value="gastos" className="mt-6"><GastosFijosTab /></TabsContent>
      </Tabs>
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
