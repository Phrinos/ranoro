// src/app/(app)/usuarios/page.tsx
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
import { useUsersData } from "./hooks/use-users-data";
import { UsersListTab } from "./components/users-list-tab";
import { tabFromParam } from "./lib/user-rules";

const RolesPageContent = dynamic(
  () => import("@/app/(app)/usuarios/components/roles-content").then((m) => ({ default: m.RolesPageContent })),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-32 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    ),
  },
);

const TABS = [
  { value: "usuarios", label: "Usuarios" },
  { value: "roles", label: "Roles y permisos" },
] as const;

const TAB_VALUES = TABS.map((t) => t.value);

function UsuariosPageInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { currentUser } = useAuthContext();
  const activeTab = tabFromParam(searchParams.get("tab"), TAB_VALUES);

  const { users, roles, rolesLoaded, isLoading, error, retry } = useUsersData();

  const handleTabChange = (tab: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="type-display text-3xl">Usuarios del sistema</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Accesos al sistema y permisos de cada rol.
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
            <p className="text-sm text-muted-foreground">No se pudieron cargar los usuarios. Revisa tu conexión e inténtalo de nuevo.</p>
            <Button variant="outline" onClick={retry}>Reintentar</Button>
          </div>
        ) : isLoading ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-label="Cargando usuarios" />
          </div>
        ) : (
          <>
            <TabsContent value="usuarios" className="mt-4">
              <UsersListTab users={users} currentUser={currentUser} />
            </TabsContent>
            <TabsContent value="roles" className="mt-4">
              <RolesPageContent currentUser={currentUser} roles={roles} rolesLoaded={rolesLoaded} users={users} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}

const UsuariosPageWithSuspense = withSuspense(UsuariosPageInner, null);
export default function UsuariosPage() {
  return (
    <RequirePermission permission="admin:manage_users_roles">
      <UsuariosPageWithSuspense />
    </RequirePermission>
  );
}
