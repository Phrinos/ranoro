// src/app/(app)/personal/page.tsx
"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { withSuspense } from "@/lib/withSuspense";
import { tabFromParam } from "@/app/(app)/usuarios/lib/user-rules";
import { useStaffData } from "./hooks/use-staff-data";
import { StaffListTab } from "./components/staff-list-tab";

const ComisionesContent = dynamic(
  () => import("@/app/(app)/personal/components/comisiones-content"),
  { ssr: false, loading: () => <div className="flex h-32 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div> },
);

const TABS = [
  { value: "directorio", label: "Directorio" },
  { value: "comisiones", label: "Comisiones" },
] as const;

const TAB_VALUES = TABS.map((t) => t.value);

function PersonalPageInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { currentUser } = useAuthContext();
  const activeTab = tabFromParam(searchParams.get("tab"), TAB_VALUES);

  const { staff, archivedStaff, hrById, isLoading, error, retry } = useStaffData();
  const allStaff = React.useMemo(() => [...staff, ...archivedStaff], [staff, archivedStaff]);

  const handleTabChange = (tab: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="type-display text-3xl">Personal</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Directorio del equipo y comisiones del mes.
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-auto">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value} className="px-4 py-2">
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {error ? (
          <div role="alert" className="mt-4 flex flex-col items-center gap-3 rounded-lg border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">No se pudo cargar el personal. Revisa tu conexión e inténtalo de nuevo.</p>
            <Button variant="outline" onClick={retry}>Reintentar</Button>
          </div>
        ) : isLoading ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-label="Cargando personal" />
          </div>
        ) : (
          <>
            <TabsContent value="directorio" className="mt-4">
              <StaffListTab staff={staff} archivedStaff={archivedStaff} hrById={hrById} currentUser={currentUser} />
            </TabsContent>
            <TabsContent value="comisiones" className="mt-4">
              <ComisionesContent allUsers={allStaff} hrById={hrById} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}

const PersonalPageWithSuspense = withSuspense(
  PersonalPageInner,
  <div className="flex h-64 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>,
);

export default function PersonalPage() {
  return (
    <RequirePermission permission={["admin:manage_users_roles", "finances:view"]}>
      <PersonalPageWithSuspense />
    </RequirePermission>
  );
}
