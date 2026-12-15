"use client";

import React, { type PropsWithChildren } from "react";
import Link from "next/link";
import { ShieldAlert, ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { usePermissions } from "@/hooks/usePermissions";

interface RequirePermissionProps extends PropsWithChildren {
  /** Permiso o lista de permisos (basta con tener alguno de ellos). */
  permission: string | string[];
  /** Permite acceso al propio perfil aunque no tenga el permiso administrativo. */
  allowSelfUserId?: string;
}

export function RequirePermission({
  permission,
  allowSelfUserId,
  children,
}: RequirePermissionProps) {
  const { currentUser, isLoading } = useAuthContext();
  const permissions = usePermissions();

  if (isLoading) {
    return (
      <div className="flex h-[50vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </div>
    );
  }

  const requiredList = Array.isArray(permission) ? permission : [permission];
  const isSelf = Boolean(allowSelfUserId && currentUser?.id === allowSelfUserId);
  const isSuperAdmin = currentUser?.role === "Superadministrador";
  const hasAnyPermission = requiredList.some((p) => permissions.has(p));

  if (!currentUser || (!isSuperAdmin && !isSelf && !hasAnyPermission)) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
        <div className="mb-4 rounded-full bg-destructive/10 p-4 text-destructive">
          <ShieldAlert className="h-10 w-10" />
        </div>
        <h2 className="text-xl font-bold tracking-tight">Acceso restringido</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          No cuentas con los permisos necesarios para consultar este módulo.
        </p>
        <Button asChild variant="outline" className="mt-6">
          <Link href="/dashboard">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Volver al inicio
          </Link>
        </Button>
      </div>
    );
  }

  return <>{children}</>;
}
