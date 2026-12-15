"use client";

import { withSuspense } from "@/lib/withSuspense";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Suspense, lazy, useMemo } from "react";
import { Loader2, Settings, Building, Wrench } from "lucide-react";
import { TabbedPageLayout } from "@/components/layout/tabbed-page-layout";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";

const ConfigTallerPageContent = lazy(() =>
  import("./components/config-taller-content").then((m) => ({ default: m.ConfigTallerPageContent }))
);
const ConfiguracionTicketPageContent = lazy(() =>
  import("./components/config-ticket-content").then((m) => ({ default: m.ConfiguracionTicketPageContent }))
);
const ConfigMantenimientoPageContent = lazy(() =>
  import("./components/config-mantenimiento-content").then((m) => ({ default: m.ConfigMantenimientoPageContent }))
);

function PageInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { isLoading } = useAuthContext();
  const userPermissions = usePermissions();

  const tabs = useMemo(
    () => [
      { value: "taller", label: "Mi Taller", icon: Building, component: <ConfigTallerPageContent />, requiredPermission: "admin:settings" },
      { value: "ticket", label: "Ticket", icon: Settings, component: <ConfiguracionTicketPageContent />, requiredPermission: "admin:settings" },
      { value: "mantenimiento", label: "Mantenimiento", icon: Wrench, component: <ConfigMantenimientoPageContent />, requiredPermission: "admin:settings" },
    ],
    []
  );

  const availableTabs = useMemo(
    () => tabs.filter((tab) => tab.requiredPermission && userPermissions.has(tab.requiredPermission)),
    [tabs, userPermissions]
  );

  const tabConfigs = useMemo(
    () =>
      availableTabs.map((tab) => ({
        value: tab.value,
        label: tab.label,
        icon: <tab.icon className="w-4 h-4" />,
        content: (
          <Suspense fallback={<div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin" /></div>}>
            {tab.component}
          </Suspense>
        ),
      })),
    [availableTabs]
  );

  // La pestaña sale de la URL (CAT-28): un enlace a otra pestaña funciona aunque ya estés en /opciones, y una pestaña
  // que no existe o no está permitida cae en la primera disponible.
  const requestedTab = searchParams.get("tab");
  const activeTab = availableTabs.some((tab) => tab.value === requestedTab)
    ? (requestedTab as string)
    : (availableTabs[0]?.value ?? "taller");

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-[50vh]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="ml-3 text-muted-foreground">Cargando opciones...</span>
      </div>
    );
  }

  return (
    <RequirePermission permission="admin:settings">
      <TabbedPageLayout
        title="Opciones y Configuración"
        description="Administra la información del taller, formato de tickets y herramientas de mantenimiento."
        activeTab={activeTab}
        onTabChange={(val) => router.replace(`${pathname}?tab=${val}`, { scroll: false })}
        tabs={tabConfigs}
      />
    </RequirePermission>
  );
}

export default withSuspense(PageInner, null);
