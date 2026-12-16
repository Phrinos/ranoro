"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { FileText, Settings, Loader2, PauseCircle } from "lucide-react";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { isSuperAdminRole } from "@/lib/roles";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";

function LoadingPlaceholder() {
  return (
    <div className="flex justify-center py-12" role="status">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-hidden="true" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}

const InvoicesListTab = dynamic(
  () => import("./components/invoices-list-tab").then((m) => m.InvoicesListTab),
  { ssr: false, loading: () => <LoadingPlaceholder /> }
);

const FacturapiConfigTab = dynamic(
  () => import("./components/facturapi-config-tab").then((m) => m.FacturapiConfigTab),
  { ssr: false, loading: () => <LoadingPlaceholder /> }
);

type TabId = "lista" | "config";

function FacturacionPageInner() {
  const { currentUser } = useAuthContext();
  const { config } = useWorkshopConfig();
  const isSuperAdmin = isSuperAdminRole(currentUser?.role);
  const [activeTab, setActiveTab] = useState<TabId>("lista");
  const tab: TabId = activeTab === "config" && !isSuperAdmin ? "lista" : activeTab;

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      <div className="border-l-[3px] border-primary pl-4">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Facturación</h1>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">
          Consulta, descarga y cancela las facturas (CFDI) emitidas por el taller.
        </p>
      </div>

      {!config.features.facturacion && (
        <Alert variant="warning">
          <PauseCircle className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>
            La facturación en línea está en pausa: el portal /facturar no timbra facturas. El historial, las descargas y
            la cancelación siguen disponibles.
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={tab} onValueChange={(v) => setActiveTab(v === "config" ? "config" : "lista")} className="w-full">
        <TabsList className="mb-6 inline-flex max-w-full overflow-x-auto">
          <TabsTrigger value="lista" className="gap-2 px-4 sm:px-6">
            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Facturas emitidas</span>
          </TabsTrigger>
          {isSuperAdmin && (
            <TabsTrigger value="config" className="gap-2 px-4 sm:px-6">
              <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Configuración</span>
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="lista" className="mt-0">
          <InvoicesListTab isSuperAdmin={isSuperAdmin} />
        </TabsContent>

        {isSuperAdmin && (
          <TabsContent value="config" className="mt-0">
            <FacturapiConfigTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

export default function FacturacionPage() {
  return (
    <RequirePermission permission="billing:manage">
      <FacturacionPageInner />
    </RequirePermission>
  );
}
