// src/app/(app)/servicios/page.tsx
"use client";

import React, { useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { withSuspense } from "@/lib/withSuspense";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { ActiveServicesList, type ActiveOrdersView } from "./components/lists/active-services-list";
import { QuotesList } from "./components/lists/quotes-list";
import { HistoryList } from "./components/lists/history-list";
import { useServicesData } from "./components/hooks/use-services-data";
import { TicketPreviewModal } from "@/app/(app)/ticket/components";
import { TiposDeServicioPageContent } from "./components/service-types-content";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { usePermissions } from "@/hooks/usePermissions";
import { isSuperAdminRole } from "@/lib/roles";

const TABS = [
  { value: "activos", label: "Activos" },
  { value: "cotizaciones", label: "Cotizaciones" },
  { value: "historial", label: "Historial" },
  { value: "categorias", label: "Categorías" },
] as const;

type Tab = (typeof TABS)[number]["value"];

const isTab = (value: string | null): value is Tab => TABS.some((t) => t.value === value);

/**
 * La pestaña vive en `?tab=` (SRV-27): atrás, recargar y los enlaces del editor regresan a la misma. La vista de
 * Activos (lista o tablero por etapa) vive en `?vista=tablero`; sin el parámetro, lista.
 */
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

  const activeView: ActiveOrdersView = searchParams.get("vista") === "tablero" ? "tablero" : "lista";

  const selectView = useCallback(
    (view: ActiveOrdersView) => {
      const params = new URLSearchParams(searchParams.toString());
      if (view === "tablero") params.set("vista", "tablero");
      else params.delete("vista");
      router.replace(`/servicios?${params.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );

  const canCreate = currentUser?.role === "Superadministrador" || permissions.has("services:create");

  return (
    <>
      <div className="space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-2">
            <h1 className="type-display text-3xl text-foreground md:text-4xl">Órdenes</h1>
            <p className="text-sm text-muted-foreground">Órdenes del día, cotizaciones e historial del taller.</p>
          </div>
          {canCreate && (
            <Button asChild className="h-touch w-full shrink-0 sm:h-control sm:w-auto">
              <Link href="/servicios/nuevo">
                <Plus className="mr-2 h-4 w-4" aria-hidden />
                Nueva orden
              </Link>
            </Button>
          )}
        </header>

        <div role="tablist" aria-label="Secciones de órdenes" className="flex gap-1 overflow-x-auto rounded-lg bg-muted p-1">
          {TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.value}
              onClick={() => selectTab(tab.value)}
              className={cn(
                "min-h-touch flex-1 whitespace-nowrap rounded-md px-2 text-sm ring-offset-background transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-control sm:px-4",
                activeTab === tab.value
                  ? "bg-card font-semibold text-foreground shadow-sm"
                  : "font-medium text-muted-foreground hover:text-foreground"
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
              view={activeView}
              onViewChange={selectView}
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
          {activeTab === "categorias" && (
            <TiposDeServicioPageContent serviceTypes={serviceTypes} canEdit={isSuperAdminRole(currentUser?.role)} />
          )}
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
