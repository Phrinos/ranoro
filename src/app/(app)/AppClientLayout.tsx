"use client";

import { withSuspense } from "@/lib/withSuspense";
import { usePathname, useSearchParams } from "next/navigation";
import React, { useEffect, type PropsWithChildren } from "react";
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { Toaster } from "@/components/ui/toaster";
import { RolesProvider } from "@/lib/contexts/roles-context";
import { AuthProvider, useAuthContext } from "@/lib/contexts/auth-context";

const AppSidebar = dynamic(
  () => import("@/components/layout/app-sidebar").then((m) => m.AppSidebar),
  {
    ssr: false,
    loading: () => (
      <>
        <div className="hidden h-screen w-sidebar shrink-0 border-r border-sidebar-border bg-sidebar lg:block" />
        <div className="h-14 border-b border-sidebar-border bg-sidebar lg:hidden" />
      </>
    ),
  },
);

function AppClientLayoutContent({ children }: PropsWithChildren) {
  const { currentUser, isLoading, handleLogout } = useAuthContext();
  const pathname = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    if (!isLoading && !currentUser) {
      const next = `${pathname}${search?.toString() ? `?${search.toString()}` : ""}`;
      // Recarga completa: si otra pestaña cerró la sesión, su borrado de caché ya terminó esta instancia de Firestore.
      window.location.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [isLoading, currentUser, pathname, search]);

  if (isLoading || !currentUser) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background" role="status" aria-live="polite">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
        <span className="ml-3 text-lg text-muted-foreground">Verificando sesión…</span>
      </div>
    );
  }

  return (
    <RolesProvider>
      <ThemeProvider defaultTheme="light" enableSystem={false}>
        <div className="min-h-screen bg-background lg:flex">
          <AppSidebar currentUser={currentUser} onLogout={handleLogout} />
          <main id="content" className="min-w-0 flex-1">
            <div className="p-4 pt-6 md:p-6 lg:p-8">{children}</div>
          </main>
          <Toaster />
        </div>
      </ThemeProvider>
    </RolesProvider>
  );
}

function AppClientLayoutInner({ children }: PropsWithChildren) {
  return (
    <AuthProvider>
      <AppClientLayoutContent>{children}</AppClientLayoutContent>
    </AuthProvider>
  );
}

const AppClientLayout = withSuspense(AppClientLayoutInner, null);
export default AppClientLayout;
