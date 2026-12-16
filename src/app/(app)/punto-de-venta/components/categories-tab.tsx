// src/app/(app)/punto-de-venta/components/categories-tab.tsx
"use client";

import React, { useState, useCallback, useMemo, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PlusCircle, Edit, Trash2, Package, Wrench } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { inventoryService } from "@/lib/services/inventory.service";
import { posErrorMessage, PosError } from "@/lib/pos/errors";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CategoryDialog, type CategoryFormValues } from "./dialogs/category-dialog";
import type { PosCategory, PosInventoryItem } from "../hooks/use-pos-data";

interface Props {
  categories: PosCategory[];
  items: PosInventoryItem[];
}

function CategoryCard({
  title, icon, accent, emptyText, categories, counts, canManage, onEdit, onDelete,
}: {
  title: string;
  icon: React.ReactNode;
  accent: string;
  emptyText: string;
  categories: PosCategory[];
  counts: Map<string, number>;
  canManage: boolean;
  onEdit: (cat: PosCategory) => void;
  onDelete: (cat: PosCategory) => void;
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <div className={`${accent} p-1.5 rounded-lg`}>{icon}</div>
          {title}
          <Badge variant="secondary" className="ml-auto">{categories.length}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {categories.length > 0 ? categories.map((cat) => {
          const used = counts.get(cat.name) ?? 0;
          return (
            <div key={cat.id} className="flex items-center justify-between p-3 rounded-xl border bg-card hover:bg-muted/30 transition-colors">
              <div className="min-w-0">
                <span className="font-medium text-sm">{cat.name}</span>
                <p className="text-[11px] text-muted-foreground">{used} artículo{used === 1 ? "" : "s"}</p>
              </div>
              {canManage && (
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Editar ${cat.name}`} onClick={() => onEdit(cat)}>
                    <Edit className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" aria-label={`Eliminar ${cat.name}`} onClick={() => onDelete(cat)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          );
        }) : (
          <p className="text-sm text-muted-foreground text-center py-8">{emptyText}</p>
        )}
      </CardContent>
    </Card>
  );
}

export function CategoriesTab({ categories, items }: Props) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const canManage = permissions.has("inventory:manage_categories");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editCat, setEditCat] = useState<PosCategory | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PosCategory | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) map.set(item.category, (map.get(item.category) ?? 0) + 1);
    return map;
  }, [items]);

  const productCats = categories.filter((c) => c.type === "product");
  const serviceCats = categories.filter((c) => c.type === "service");

  const userId = currentUser?.id;
  const userName = currentUser?.name;
  const actor = useMemo(() => (userId ? { id: userId, name: userName ?? "" } : null), [userId, userName]);

  const handleSave = useCallback(async (values: CategoryFormValues, id?: string) => {
    if (!permissions.has("inventory:manage_categories")) {
      toast({ title: "Sin permiso", description: "No puedes administrar categorías.", variant: "destructive" });
      throw new Error("Sin permiso");
    }
    try {
      const { itemsRenamed } = await inventoryService.saveCategory(values, id, actor);
      toast({
        title: id ? "Categoría actualizada" : "Categoría creada",
        description: itemsRenamed > 0 ? `${itemsRenamed} artículo${itemsRenamed === 1 ? "" : "s"} actualizado${itemsRenamed === 1 ? "" : "s"}.` : undefined,
      });
    } catch (e) {
      if (!(e instanceof PosError)) console.error("saveCategory", e);
      toast({ title: "No se pudo guardar la categoría", description: posErrorMessage(e, "Inténtalo de nuevo."), variant: "destructive" });
      throw e;
    }
  }, [permissions, actor, toast]);

  const handleDelete = useCallback(async () => {
    if (!deleteTarget || deletingRef.current) return;
    if (!permissions.has("inventory:manage_categories")) {
      toast({ title: "Sin permiso", description: "No puedes administrar categorías.", variant: "destructive" });
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setDeleteError(null);
    try {
      await inventoryService.deleteCategory(deleteTarget.id, actor);
      toast({ title: "Categoría eliminada" });
      setDeleteTarget(null);
    } catch (e) {
      if (!(e instanceof PosError)) console.error("deleteCategory", e);
      setDeleteError(posErrorMessage(e, "No se pudo eliminar la categoría."));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }, [deleteTarget, permissions, actor, toast]);

  const openNew = () => { setEditCat(null); setDialogOpen(true); };
  const openEdit = (cat: PosCategory) => { setEditCat(cat); setDialogOpen(true); };
  const askDelete = (cat: PosCategory) => { setDeleteError(null); setDeleteTarget(cat); };

  return (
    <>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold">Categorías</h3>
            <p className="text-sm text-muted-foreground">Organiza tu catálogo de productos y servicios.</p>
          </div>
          {canManage && (
            <Button onClick={openNew}>
              <PlusCircle className="mr-2 h-4 w-4" /> Nueva categoría
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <CategoryCard
            title="Categorías de Productos"
            icon={<Package className="h-4 w-4 text-white" />}
            accent="bg-blue-500"
            emptyText="Sin categorías de productos."
            categories={productCats}
            counts={counts}
            canManage={canManage}
            onEdit={openEdit}
            onDelete={askDelete}
          />
          <CategoryCard
            title="Categorías de Servicios"
            icon={<Wrench className="h-4 w-4 text-white" />}
            accent="bg-purple-500"
            emptyText="Sin categorías de servicios."
            categories={serviceCats}
            counts={counts}
            canManage={canManage}
            onEdit={openEdit}
            onDelete={askDelete}
          />
        </div>
      </div>

      <CategoryDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        category={editCat}
        usedCount={editCat ? counts.get(editCat.name) ?? 0 : 0}
        onSave={handleSave}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && !deleting && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar categoría</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Eliminar la categoría «{deleteTarget?.name}»? Si algún artículo la usa, no se podrá eliminar.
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
