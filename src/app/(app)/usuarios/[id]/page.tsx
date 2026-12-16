// src/app/(app)/usuarios/[id]/page.tsx
"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useParams, notFound } from "next/navigation";
import { Loader2, ArrowLeft, Archive, ArchiveRestore } from "lucide-react";
import { adminService } from "@/lib/services";
import type { User as AppUser } from "@/types";
import { staffHrFromInput, type StaffHr } from "@/lib/hr";
import type { UserFormValues } from "@/schemas/user-form-schema";
import { useToast } from "@/hooks/use-toast";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { syncFirebaseAuthUser, setUserArchivedAuthAction } from "@/app/(app)/usuarios/actions";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { getIdTokenOrThrow } from "@/lib/client-auth";
import { isSuperAdminRole, ruleRoleOf } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import { guardUserChange } from "../lib/user-rules";
import { round2 } from '@/lib/money';

const legacyNumber = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

// Sin doc hr (aún no corre la copia del runbook del Corte 20): el formulario parte del sueldo que sigue en el doc de
// usuario, porque guardar escribe el hr y borra esos campos; sin esto, editar a alguien le borraría el sueldo.
function legacyHr(user: object): StaffHr | null {
  const hr = { monthlySalary: legacyNumber(Reflect.get(user, "monthlySalary")), commissionRate: legacyNumber(Reflect.get(user, "commissionRate")) };
  return hr.monthlySalary === null && hr.commissionRate === null ? null : hr;
}


const UserForm = dynamic(
  () => import("@/app/(app)/usuarios/components/user-form").then((m) => ({ default: m.UserForm })),
  { ssr: false, loading: () => <div className="flex h-32 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div> },
);

function UsuarioDetailPageInner() {
  const router = useRouter();
  const params = useParams();
  const { toast } = useToast();
  const { currentUser } = useAuthContext();

  const idParam = decodeURIComponent((params?.id as string) ?? "");
  const isNew = idParam === "nuevo";
  const canManage = isSuperAdminRole(currentUser?.role);

  const [targetUser, setTargetUser] = useState<AppUser | null>(null);
  // undefined: no se pudo leer (sin permiso o error); el formulario no se guarda sin él para no pisar el sueldo con vacío.
  const [targetHr, setTargetHr] = useState<StaffHr | null | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(!isNew);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  useEffect(() => {
    if (isNew || !idParam) return;
    let cancelled = false;
    let unsub: (() => void) | null = null;

    const hrRead = adminService.getStaffHr(idParam).then(
      (hr): StaffHr | null | undefined => hr,
      (err: Error) => {
        console.warn("[usuarios/detalle] no se pudo leer sueldo y comisión:", err.message);
        return undefined;
      },
    );

    Promise.all([adminService.getUserById(idParam), hrRead]).then(
      ([user, hr]) => {
        if (cancelled) return;
        if (!user) {
          setMissing(true);
          setIsLoading(false);
          return;
        }
        setTargetUser(user);
        setTargetHr(hr === null ? legacyHr(user) : hr);
        setLoadError(null);
        setIsLoading(false);
        unsub = adminService.onUserUpdate(
          idParam,
          (live) => {
            if (!cancelled && live) setTargetUser(live);
          },
          (err) => console.warn("[usuarios/detalle] el listener falló; se conservan los datos:", err.message),
        );
      },
      (err: Error) => {
        if (cancelled) return;
        setLoadError(err);
        setIsLoading(false);
      },
    );

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [idParam, isNew, attempt]);

  const retry = useCallback(() => {
    setLoadError(null);
    setIsLoading(true);
    setAttempt((a) => a + 1);
  }, []);

  if (missing) notFound();

  const isSelf = !isNew && targetUser?.id === currentUser?.id;

  const onSubmit = async (values: UserFormValues) => {
    if (isSaving) return;
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      toast({ title: "Sin permiso", description: "Solo el Superadministrador guarda usuarios.", variant: "destructive" });
      return;
    }
    if (!isNew && targetHr === undefined) {
      toast({ title: "No se pudo guardar", description: "No se pudieron leer el sueldo y la comisión. Recarga la página antes de guardar.", variant: "destructive" });
      return;
    }
    setIsSaving(true);
    try {
      if (!isNew && targetUser && values.role !== ruleRoleOf(targetUser.role)) {
        const reason = guardUserChange({
          actorId: currentUser.id,
          target: targetUser,
          users: await adminService.onUsersUpdatePromise(),
          change: { kind: "role", role: values.role },
        });
        if (reason) {
          toast({ title: "No se puede cambiar el rol", description: reason, variant: "destructive" });
          setIsSaving(false);
          return;
        }
      }

      const idToken = await getIdTokenOrThrow();
      const synced = await syncFirebaseAuthUser({
        idToken,
        id: isNew ? undefined : targetUser?.id,
        email: values.email,
        name: values.name,
        role: values.role,
      });
      if (!synced.ok) {
        toast({ title: "No se pudo guardar", description: synced.error, variant: "destructive" });
        setIsSaving(false);
        return;
      }

      await adminService.saveUser(
        {
          id: synced.uid,
          name: values.name,
          email: values.email.trim(),
          role: values.role,
          phone: values.phone,
          functions: values.functions ?? [],
          hr: staffHrFromInput({ monthlySalary: values.monthlySalary, commissionRate: values.commissionRate == null ? null : round2(values.commissionRate) }),
          hireDate: values.hireDate ? values.hireDate.toISOString() : undefined,
          signatureDataUrl: values.signatureDataUrl,
        },
        isNew,
        currentUser,
      );
      toast({ title: isNew ? "Usuario creado" : "Usuario actualizado" });
      router.push("/usuarios");
    } catch (error) {
      toast({ title: "Error al guardar", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
      setIsSaving(false);
    }
  };

  const handleArchive = async (archive: boolean) => {
    if (isSaving || !targetUser) return;
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      toast({ title: "Sin permiso", description: "Solo el Superadministrador archiva usuarios.", variant: "destructive" });
      return;
    }
    setIsSaving(true);
    try {
      if (archive) {
        const reason = guardUserChange({
          actorId: currentUser.id,
          target: targetUser,
          users: await adminService.onUsersUpdatePromise(),
          change: { kind: "archive" },
        });
        if (reason) {
          toast({ title: "No se puede archivar", description: reason, variant: "destructive" });
          setIsSaving(false);
          return;
        }
      }
      const idToken = await getIdTokenOrThrow();
      const authResult = await setUserArchivedAuthAction({ idToken, userId: targetUser.id, archived: archive });
      if (!authResult.success) {
        toast({ title: "No se puede archivar", description: authResult.error, variant: "destructive" });
        setIsSaving(false);
        return;
      }
      await adminService.logUserArchived(targetUser.id, archive, currentUser);
      toast({ title: archive ? "Usuario archivado" : "Usuario restaurado" });
      router.push("/usuarios");
    } catch (error) {
      toast({ title: "Error", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <div className="flex h-64 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-label="Cargando usuario" /></div>;
  }

  if (loadError) {
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <p className="text-sm text-muted-foreground">No se pudo cargar el usuario. Revisa tu conexión e inténtalo de nuevo.</p>
        <Button variant="outline" onClick={retry}>Reintentar</Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/usuarios" className="mb-2 flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Volver a usuarios
        </Link>
        <h1 className="type-display text-3xl">{isNew ? "Nuevo usuario" : "Editar usuario"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {isNew
            ? "Crea un acceso al sistema. Entra con la cuenta de Google de este correo."
            : canManage
              ? "Ajusta los datos y el rol. El acceso es con Google: aquí no se cambia contraseña."
              : "Solo el Superadministrador puede modificar usuarios."}
        </p>
      </div>

      {canManage && (
        <div className="flex items-center justify-between">
          {!isNew && targetUser ? (
            targetUser.isArchived ? (
              <Button variant="secondary" disabled={isSaving} onClick={() => handleArchive(false)}>
                <ArchiveRestore className="mr-2 h-4 w-4" />Restaurar
              </Button>
            ) : (
              <Button variant="outline" disabled={isSaving || isSelf} onClick={() => setConfirmArchive(true)}>
                <Archive className="mr-2 h-4 w-4" />Archivar
              </Button>
            )
          ) : <span />}
          <Button type="submit" form="user-detail-form" disabled={isSaving}>
            {isSaving ? "Guardando…" : isNew ? "Crear usuario" : "Guardar cambios"}
          </Button>
        </div>
      )}
      {isSelf && canManage && (
        <p className="text-xs text-subtle-foreground">No puedes archivarte ni quitarte el rol de Superadministrador a ti mismo.</p>
      )}
      {!isNew && canManage && targetHr === undefined && (
        <p role="alert" className="text-sm font-medium text-warning">
          No se pudieron leer el sueldo y la comisión. Recarga la página antes de guardar.
        </p>
      )}

      <div className="rounded-2xl border bg-card p-6 shadow-xs md:p-8">
        <UserForm
          id="user-detail-form"
          initialData={targetUser}
          initialHr={targetHr ?? null}
          lockRole={isSelf && isSuperAdminRole(targetUser?.role)}
          disabled={!canManage || isSaving}
          onSubmit={onSubmit}
        />
      </div>

      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title="Archivar usuario"
        description={`¿Archivar a "${targetUser?.name ?? ""}"? Ya no podrá iniciar sesión. Puedes restaurarlo después.`}
        onConfirm={() => handleArchive(true)}
        confirmText="Archivar"
        variant="destructive"
      />
    </div>
  );
}

export default function UsuarioDetailPage() {
  return (
    <RequirePermission permission="admin:manage_users_roles">
      <UsuarioDetailPageInner />
    </RequirePermission>
  );
}
