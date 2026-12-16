// src/app/(app)/punto-de-venta/components/suppliers-tab.tsx
"use client";

import React, { useState, useMemo, useCallback, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Search, PlusCircle, Phone, Truck, Edit, Trash2 } from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { isSuperAdminRole } from "@/lib/roles";
import { inventoryService } from "@/lib/services/inventory.service";
import { purchaseAmounts, isCountedPurchase } from "@/lib/finance-metrics";
import { posErrorMessage, PosError } from "@/lib/pos/errors";
import { formatPhoneDisplay } from "@/lib/constants/business";
import { mxDayKey, shiftDayKey } from "@/lib/date-mx";
import { round2 } from "@/lib/money";
import { SupplierDialog, type SupplierFormValues } from "./dialogs/supplier-dialog";
import type { Supplier } from "@/types";
import { usePurchasesInRange } from "../hooks/use-pos-data";

interface Props {
  suppliers: Supplier[];
}

export function SuppliersTab({ suppliers }: Props) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const canManage = permissions.has("suppliers:manage");
  // Borrar es solo del Superadministrador (firestore.rules); el Asesor edita.
  const canDelete = canManage && isSuperAdminRole(currentUser?.role);
  const canSeePurchases = permissions.has("purchases:view");

  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editSupplier, setEditSupplier] = useState<Supplier | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);

  const range = useMemo(() => {
    const today = mxDayKey();
    return { fromKey: shiftDayKey(today, -365), toKey: today };
  }, []);
  const { purchases, meta } = usePurchasesInRange(range, canSeePurchases);
  const purchasesReady = canSeePurchases && meta.loaded && !meta.error;

  const boughtBySupplier = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of purchases) {
      if (!isCountedPurchase(p) || !p.supplierId) continue;
      map.set(p.supplierId, round2((map.get(p.supplierId) ?? 0) + purchaseAmounts(p).total));
    }
    return map;
  }, [purchases]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter((s) =>
      `${s.name} ${s.contactPerson ?? ""} ${s.phone ?? ""} ${s.rfc ?? ""}`.toLowerCase().includes(q),
    );
  }, [suppliers, search]);

  const userId = currentUser?.id;
  const userName = currentUser?.name;
  const actor = useMemo(() => (userId ? { id: userId, name: userName ?? "" } : null), [userId, userName]);

  const handleSave = useCallback(async (values: SupplierFormValues, id?: string) => {
    if (!permissions.has("suppliers:manage")) {
      toast({ title: "Sin permiso", description: "No puedes administrar proveedores.", variant: "destructive" });
      throw new Error("Sin permiso");
    }
    try {
      await inventoryService.saveSupplier(values, id, actor);
      toast({ title: id ? "Proveedor actualizado" : "Proveedor creado" });
    } catch (e) {
      if (!(e instanceof PosError)) console.error("saveSupplier", e);
      toast({ title: "No se pudo guardar el proveedor", description: posErrorMessage(e, "Inténtalo de nuevo."), variant: "destructive" });
      throw e;
    }
  }, [permissions, actor, toast]);

  const handleDelete = useCallback(async () => {
    if (!deleteTarget || deletingRef.current) return;
    if (!canDelete) {
      toast({ title: "Sin permiso", description: "Solo el Superadministrador elimina proveedores.", variant: "destructive" });
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setDeleteError(null);
    try {
      await inventoryService.deleteSupplier(deleteTarget.id, actor);
      toast({ title: "Proveedor eliminado" });
      setDeleteTarget(null);
    } catch (e) {
      if (!(e instanceof PosError)) console.error("deleteSupplier", e);
      setDeleteError(posErrorMessage(e, "No se pudo eliminar el proveedor."));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }, [deleteTarget, canDelete, actor, toast]);

  const openEdit = (s: Supplier) => { if (canManage) { setEditSupplier(s); setDialogOpen(true); } };
  const openNew = () => { setEditSupplier(null); setDialogOpen(true); };
  const askDelete = (s: Supplier) => { setDeleteError(null); setDeleteTarget(s); };

  const bought = (s: Supplier) => (purchasesReady ? formatCurrency(boughtBySupplier.get(s.id) ?? 0) : "—");
  const debt = (s: Supplier) => round2(s.debtAmount ?? 0);

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input aria-label="Buscar proveedor" placeholder="Buscar nombre, contacto, RFC…" value={search} onChange={(e) => setSearch(e.target.value)} containerClassName="pl-8" />
          </div>
          {canManage && (
            <Button onClick={openNew} className="w-full sm:w-auto">
              <PlusCircle className="mr-2 h-4 w-4" /> Nuevo Proveedor
            </Button>
          )}
        </div>

        <div className="hidden md:block">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>Proveedor</TableHead>
                    <TableHead>Contacto</TableHead>
                    <TableHead>Teléfono</TableHead>
                    <TableHead>RFC</TableHead>
                    <TableHead className="text-right">Saldo por pagar</TableHead>
                    {canSeePurchases && <TableHead className="text-right">Comprado en 12 meses</TableHead>}
                    <TableHead><span className="sr-only">Acciones</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length > 0 ? filtered.map((s) => (
                    <TableRow key={s.id} className={cn("hover:bg-muted/40", canManage && "cursor-pointer")} onClick={() => openEdit(s)}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="bg-foreground/10 p-2 rounded-xl">
                            <Truck className="h-4 w-4 text-foreground/60" />
                          </div>
                          <p className="font-semibold text-sm">{s.name}</p>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{s.contactPerson || "—"}</TableCell>
                      <TableCell className="text-sm">{s.phone ? formatPhoneDisplay(s.phone) : "—"}</TableCell>
                      <TableCell className="text-sm font-mono">{s.rfc || "—"}</TableCell>
                      <TableCell className={cn("text-right font-bold", debt(s) > 0 && "text-red-600")}>{formatCurrency(debt(s))}</TableCell>
                      {canSeePurchases && <TableCell className="text-right">{bought(s)}</TableCell>}
                      <TableCell>
                        {canManage && (
                          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Editar ${s.name}`} onClick={() => openEdit(s)}>
                              <Edit className="h-4 w-4" />
                            </Button>
                            {canDelete && (
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={`Eliminar ${s.name}`} onClick={() => askDelete(s)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  )) : (
                    <TableRow>
                      <TableCell colSpan={canSeePurchases ? 7 : 6} className="h-32 text-center text-muted-foreground">
                        No se encontraron proveedores.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-3 md:hidden">
          {filtered.length > 0 ? filtered.map((s) => (
            <Card key={s.id} className={cn(canManage && "cursor-pointer hover:shadow-md")} onClick={() => openEdit(s)}>
              <CardContent className="p-4 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="bg-foreground/10 p-2 rounded-xl shrink-0">
                    <Truck className="h-4 w-4 text-foreground/60" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{s.name}</p>
                    {s.contactPerson && <p className="text-xs text-muted-foreground">{s.contactPerson}</p>}
                    {s.phone && <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Phone className="h-3 w-3" />{formatPhoneDisplay(s.phone)}</p>}
                    {s.rfc && <p className="text-[11px] text-muted-foreground font-mono">{s.rfc}</p>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className={cn("font-black text-sm", debt(s) > 0 && "text-red-600")}>{formatCurrency(debt(s))}</p>
                  <p className="text-[11px] text-muted-foreground">saldo por pagar</p>
                  {canSeePurchases && <p className="text-[11px] text-muted-foreground mt-1">{bought(s)} en 12 meses</p>}
                </div>
              </CardContent>
            </Card>
          )) : (
            <div className="text-center text-muted-foreground py-12">No se encontraron proveedores.</div>
          )}
        </div>
      </div>

      <SupplierDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        supplier={editSupplier}
        onSave={handleSave}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && !deleting && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar proveedor</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Eliminar a «{deleteTarget?.name}»? Sus compras conservan el nombre. Con saldo por pagar no se puede eliminar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && <p role="alert" className="text-sm text-destructive">{deleteError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <Button variant="destructive" disabled={deleting} onClick={() => void handleDelete()}>
              {deleting ? "Eliminando…" : "Eliminar"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
