"use client";

import React, { useEffect, type PropsWithChildren } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ShieldAlert, ArrowLeft, Loader2, RefreshCw, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { usePermissionsState } from "@/hooks/usePermissions";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import { homeHref } from "@/lib/navigation";

interface RequirePermissionProps extends PropsWithChildren {
  /** Permiso o lista de permisos (basta con tener alguno de ellos). */
  permission: string | string[];
  /** Permite acceso al propio perfil aunque no tenga el permiso administrativo. */
  allowSelfUserId?: string;
  /** Sin permiso, lleva al inicio del usuario en vez de mostrar el aviso (el tablero manda al Técnico a Órdenes). */
  redirectToHome?: boolean;
}

function Waiting() {
  return (
    <div className="flex h-[50vh] items-center justify-center" role="status" aria-live="polite">
      <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" aria-hidden="true" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}

function Notice({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
      <div className="mb-4 rounded-full bg-muted p-4 text-muted-foreground">
        <ShieldAlert className="h-10 w-10" aria-hidden="true" />
      </div>
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

/**
 * Gate de página. Nunca niega mientras carga la sesión o los roles (sin el destello de «Acceso restringido», AUTH-20):
 * espera a `ready`; si los roles no llegan tras varios intentos ofrece reintentar en lugar de negar.
 */
export function RequirePermission({
  permission,
  allowSelfUserId,
  redirectToHome = false,
  children,
}: RequirePermissionProps) {
  const { currentUser, handleLogout } = useAuthContext();
  const { permissions, ready, failed, retry } = usePermissionsState();
  const { config } = useWorkshopConfig();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  const requiredList = Array.isArray(permission) ? permission : [permission];
  const isSelf = Boolean(allowSelfUserId && currentUser?.id === allowSelfUserId);
  const allowed = isSelf || requiredList.some((p) => permissions.has(p));
  const home = homeHref(permissions, config.features, currentUser?.role);
  const here = `${pathname}${search?.toString() ? `?${search.toString()}` : ""}`;
  const willRedirect = ready && Boolean(currentUser) && !allowed && redirectToHome && home !== null && home !== here;

  useEffect(() => {
    if (willRedirect && home) router.replace(home);
  }, [willRedirect, home, router]);

  if (failed) {
    return (
      <Notice title="No se pudieron cargar los permisos">
        <p className="mt-2 text-sm text-muted-foreground">
          Revisa tu conexión a internet y vuelve a intentarlo.
        </p>
        <Button variant="outline" className="mt-6" onClick={retry}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          Reintentar
        </Button>
      </Notice>
    );
  }

  if (!ready || !currentUser || willRedirect) return <Waiting />;

  if (allowed) return <>{children}</>;

  if (!home) {
    return (
      <Notice title="Tu usuario no tiene módulos asignados">
        <p className="mt-2 text-sm text-muted-foreground">
          Pide a un Superadministrador que revise tu rol en Usuarios.
        </p>
        <Button variant="outline" className="mt-6" onClick={() => void handleLogout()}>
          <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
          Cerrar sesión
        </Button>
      </Notice>
    );
  }

  return (
    <Notice title="Acceso restringido">
      <p className="mt-2 text-sm text-muted-foreground">
        No cuentas con los permisos necesarios para consultar este módulo.
      </p>
      <Button asChild variant="outline" className="mt-6">
        <Link href={home}>
          <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
          Volver al inicio
        </Link>
      </Button>
    </Notice>
  );
}
