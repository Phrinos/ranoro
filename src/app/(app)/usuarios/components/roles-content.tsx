// src/app/(app)/usuarios/components/roles-content.tsx
"use client";

import React, { useState } from "react";
import type { User, AppRole } from "@/types";
import { adminService } from "@/lib/services";
import { useToast } from "@/hooks/use-toast";
import { normalizePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldCheck, Lock, Trash2 } from "lucide-react";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { FIXED_ROLES, ROLE_BADGE_VARIANT, ROLE_DESCRIPTIONS, findRoleDoc, isSuperAdminRole, type FixedRole } from "@/lib/roles";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { PERMISSION_SECTIONS, legacyRoles, permissionsToSave } from "../lib/user-rules";

interface RolesPageContentProps {
  currentUser: User | null;
  roles: AppRole[];
  rolesLoaded: boolean;
  users: User[];
}

export function RolesPageContent({ currentUser, roles, rolesLoaded, users }: RolesPageContentProps) {
  const { toast } = useToast();
  const isSuperAdmin = isSuperAdminRole(currentUser?.role);

  const [editing, setEditing] = useState<FixedRole | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AppRole | null>(null);

  if (!rolesLoaded) {
    return (
      <div className="flex h-32 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando roles" />
      </div>
    );
  }

  const editingDoc = editing ? findRoleDoc(roles, editing) : undefined;
  const orphans = legacyRoles(roles, users);

  const openEdit = (role: FixedRole) => {
    setEditing(role);
    setSelected(normalizePermissions(findRoleDoc(roles, role)?.permissions));
  };

  const togglePerm = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async () => {
    if (!editing || !currentUser || isSaving) return;
    if (!isSuperAdminRole(currentUser.role)) {
      toast({ title: "Sin permiso", description: "Solo el Superadministrador cambia permisos.", variant: "destructive" });
      return;
    }
    setIsSaving(true);
    try {
      await adminService.saveRolePermissions(editing, permissionsToSave(selected), currentUser, editingDoc?.id);
      toast({ title: "Permisos guardados", description: `Rol ${editing}.` });
      setEditing(null);
    } catch (e) {
      toast({ title: "No se pudieron guardar los permisos", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !currentUser) return;
    if (!isSuperAdminRole(currentUser.role)) return;
    try {
      await adminService.deleteRole(deleteTarget.id, currentUser);
      toast({ title: "Rol eliminado" });
    } catch (e) {
      toast({ title: "No se pudo eliminar el rol", description: e instanceof Error ? e.message : undefined, variant: "destructive" });
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Roles y permisos</h2>
        <p className="text-sm text-muted-foreground">
          El taller tiene tres roles fijos; no se crean, renombran ni borran. Los permisos de Asesor y Técnico
          afinan lo que ve y puede hacer cada uno en la interfaz.
          {!isSuperAdmin && " Solo el Superadministrador puede cambiarlos."}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {FIXED_ROLES.map((role) => {
          const doc = findRoleDoc(roles, role);
          const isFull = role === "Superadministrador";
          const count = isFull ? ALL_PERMISSIONS.length : normalizePermissions(doc?.permissions).size;
          return (
            <Card key={role}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    {isFull ? <Lock className="h-4 w-4 text-muted-foreground" /> : <ShieldCheck className="h-4 w-4 text-muted-foreground" />}
                    {role}
                  </CardTitle>
                  <Badge variant={ROLE_BADGE_VARIANT[role]}>{isFull ? "Solo lectura" : "Fijo"}</Badge>
                </div>
                <CardDescription>{ROLE_DESCRIPTIONS[role]}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {isFull
                    ? "Todos los permisos"
                    : doc
                      ? `${count} de ${ALL_PERMISSIONS.length} permisos`
                      : "Sin permisos configurados"}
                </p>
                {!isFull && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!isSuperAdmin}
                    onClick={() => openEdit(role)}
                  >
                    {doc ? "Editar permisos" : "Configurar permisos"}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {orphans.length > 0 && (
        <section className="space-y-3">
          <div>
            <h3 className="text-base font-semibold">Roles que ya no se asignan</h3>
            <p className="text-sm text-muted-foreground">
              Son documentos de roles anteriores. No dan acceso a nadie; se pueden borrar cuando ningún usuario los tenga.
            </p>
          </div>
          <Card>
            <CardContent className="divide-y p-0">
              {orphans.map(({ role, userCount }) => (
                <div key={role.id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{String(role.name ?? "Sin nombre")}</p>
                    <p className="text-xs text-subtle-foreground">
                      {userCount === 0 ? "Ningún usuario lo tiene" : `${userCount} ${userCount === 1 ? "usuario lo tiene" : "usuarios lo tienen"}`}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!isSuperAdmin || userCount > 0}
                    onClick={() => setDeleteTarget(role)}
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Eliminar
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open && !isSaving) setEditing(null); }}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Permisos del rol {editing}</DialogTitle>
            <DialogDescription>Marca lo que puede ver y hacer este rol. El nombre del rol no cambia.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {PERMISSION_SECTIONS.map(({ name, permissions }) => (
              <fieldset key={name} className="rounded-lg border p-3">
                <legend className="px-1 text-xs font-bold uppercase tracking-widest text-muted-foreground">{name}</legend>
                <div className="grid grid-cols-1 gap-1">
                  {permissions.map((p) => (
                    <label key={p.id} htmlFor={`perm-${p.id}`} className="flex cursor-pointer items-start gap-2 rounded p-1.5 transition-colors hover:bg-muted">
                      <Checkbox
                        id={`perm-${p.id}`}
                        checked={selected.has(p.id)}
                        onCheckedChange={() => togglePerm(p.id)}
                        disabled={!isSuperAdmin}
                        className="mt-0.5"
                      />
                      <span className="text-sm font-medium">{p.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={isSaving}>Cancelar</Button>
            <Button onClick={handleSave} disabled={isSaving || !isSuperAdmin}>
              {isSaving ? "Guardando…" : "Guardar permisos"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title="Eliminar rol anterior"
        description={`¿Eliminar el rol "${String(deleteTarget?.name ?? "")}"? Ningún usuario lo tiene asignado.`}
        onConfirm={handleDelete}
        confirmText="Eliminar"
        variant="destructive"
      />
    </div>
  );
}
