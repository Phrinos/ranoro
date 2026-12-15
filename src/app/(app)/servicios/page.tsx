// src/app/(app)/servicios/page.tsx
"use client";

import React, { useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { withSuspense } from "@/lib/withSuspense";
import { Button } from "@/components/ui/button";
import { PlusCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { ActiveServicesList } from "./components/lists/active-services-list";
import { QuotesList } from "./components/lists/quotes-list";
import { HistoryList } from "./components/lists/history-list";
import { useServicesData } from "./components/hooks/use-services-data";
import { TicketPreviewModal } from "@/app/(app)/ticket/components";
import { TiposDeServicioPageContent } from "./components/service-types-content";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { usePermissions } from "@/hooks/usePermissions";

const TABS = [
  { value: "activos", label: "Activos" },
  { value: "cotizaciones", label: "Cotizaciones" },
  { value: "historial", label: "Historial" },
  { value: "categorias", label: "Categorías" },
] as const;

type Tab = (typeof TABS)[number]["value"];

const isTab = (value: string | null): value is Tab => TABS.some((t) => t.value === value);

/** La pestaña vive en `?tab=` (SRV-27): atrás, recargar y los enlaces del editor regresan a la misma. */
function PageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const permissions = usePermissions();
  const { vehicles, personnel, currentUser, shareDialog, openShareDialog, closeAllDialogs, serviceTypes } =
    useServicesData();

  const requested = searchParams.get("tab");
  const activeTab: Tab = isTab(requested) ? requested : "activos";

  const selectTab = useCallback(
    (tab: Tab) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", tab);
      router.replace(`/servicios?${params.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );

  const canCreate = currentUser?.role === "Superadministrador" || permissions.has("services:create");

  return (
    <>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Servicios</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Panel centralizado de todos los servicios del taller.
            </p>
          </div>
          {canCreate && (
            <Link href="/servicios/nuevo">
              <Button className="shrink-0 group">
                <PlusCircle className="h-4 w-4 mr-2 transition-transform group-hover:scale-110" />
                Nuevo Servicio
              </Button>
            </Link>
          )}
        </div>

        {/* Tab pills */}
        <div
          role="tablist"
          className="flex gap-1 p-1.5 bg-muted/70 backdrop-blur-xs rounded-xl overflow-x-auto ring-1 ring-muted mb-4"
        >
          {TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.value}
              onClick={() => selectTab(tab.value)}
              className={cn(
                "shrink-0 flex-1 min-w-[90px] px-4 py-2.5 rounded-lg text-sm font-bold transition-all duration-200 whitespace-nowrap",
                activeTab === tab.value
                  ? "bg-red-700 text-white shadow-md scale-[1.02]"
                  : "text-muted-foreground hover:text-foreground hover:bg-black/5"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div>
          {activeTab === "activos" && (
            <ActiveServicesList
              vehicles={vehicles}
              personnel={personnel}
              currentUser={currentUser}
              onView={openShareDialog}
              onShowTicket={openShareDialog}
            />
          )}
          {activeTab === "cotizaciones" && (
            <QuotesList vehicles={vehicles} personnel={personnel} currentUser={currentUser} onView={openShareDialog} />
          )}
          {activeTab === "historial" && (
            <HistoryList
              vehicles={vehicles}
              personnel={personnel}
              currentUser={currentUser}
              onView={openShareDialog}
              onShowTicket={openShareDialog}
            />
          )}
          {activeTab === "categorias" && <TiposDeServicioPageContent serviceTypes={serviceTypes} />}
        </div>
      </div>

      {shareDialog.data && (
        <TicketPreviewModal
          open={shareDialog.open}
          onOpenChange={closeAllDialogs}
          service={shareDialog.data}
          vehicle={vehicles.find((v) => v.id === shareDialog.data?.vehicleId)}
        />
      )}
    </>
  );
}

function ServiciosPage() {
  return (
    <RequirePermission permission="services:view">
      <PageInner />
    </RequirePermission>
  );
}

export default withSuspense(ServiciosPage, null);
