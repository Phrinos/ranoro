// src/app/(app)/listadeprecios/page.tsx
"use client";

import React, { useState, useEffect, useCallback } from "react";
import { withSuspense } from "@/lib/withSuspense";
import { Loader2, BookOpen, Info } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import { inventoryService } from "@/lib/services";
import type { PricingGroup, OilType, PartTypeCatalogEntry } from "@/types";
import { VehiclesListTab } from "./components/vehicles-list-tab";
import { GlobalPricesTab } from "./components/global-prices-tab";
import { GroupDetail } from "./components/group-detail";

type TabId = "vehiculos" | "global";

// CAT-18: el mismo permiso que el enlace del menú; cada escritura vuelve a comprobar el suyo.
const VIEW_PERMISSIONS = ["inventory:view", "inventory:create", "inventory:edit"];

function ListaDePreciosHeader({ groupCount }: { groupCount?: number }) {
  return (
    <div className="mb-6 pl-4 border-l-[3px] border-primary">
      <div className="flex items-center gap-3 mb-0.5">
        <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center">
          <BookOpen className="h-5 w-5 text-primary" />
        </div>
        <h1 className="text-2xl font-black tracking-tight">Lista de Precios</h1>
      </div>
      <p className="text-muted-foreground text-sm ml-12">Precios de mecánica por grupo de vehículos: aceites, insumos y trabajos.</p>
      {groupCount !== undefined && (
        <p className="text-xs text-muted-foreground mt-2 ml-12">
          {groupCount} grupo{groupCount !== 1 ? "s" : ""} de vehículos
        </p>
      )}
    </div>
  );
}

/** D13: con la mecánica apagada solo queda el aviso; los catálogos se conservan sin leerse ni editarse. */
function ListaDePreciosPage() {
  const { config, status } = useWorkshopConfig();
  if (status === "idle" || status === "loading") {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="animate-spin h-8 w-8 text-muted-foreground" />
      </div>
    );
  }
  if (!config.features.mecanica) {
    return (
      <div className="space-y-6">
        <ListaDePreciosHeader />
        <div role="note" className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <Info className="h-5 w-5 shrink-0" aria-hidden />
          <p>
            La Lista de Precios es de mecánica, que está apagada. Las órdenes de enderezado y pintura se cotizan por
            pieza en el editor de la orden; esta lista se conserva para cuando la mecánica vuelva.
          </p>
        </div>
      </div>
    );
  }
  return <PricingListEditor />;
}

function PricingListEditor() {
  const { toast } = useToast();
  const permissions = usePermissions();
  const canCreate = permissions.has("inventory:create");
  const canEdit = permissions.has("inventory:edit");
  const canDelete = permissions.has("inventory:delete");

  const denied = useCallback(() => {
    toast({ title: "Sin permiso", description: "No tienes permiso para cambiar la Lista de Precios.", variant: "destructive" });
  }, [toast]);

  // ── Data ──────────────────────────────────────────────────
  const [groups, setGroups] = useState<PricingGroup[]>([]);
  const [oils, setOils] = useState<OilType[]>([]);
  const [partTypes, setPartTypes] = useState<PartTypeCatalogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // ── Navigation ────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<TabId>("vehiculos");
  const [openGroup, setOpenGroup] = useState<PricingGroup | null>(null); // null = list view

  useEffect(() => {
    let loaded = 0;
    const done = () => { if (++loaded >= 3) setIsLoading(false); };

    const u1 = inventoryService.onPricingGroupsUpdate(data => { setGroups(data as PricingGroup[]); done(); });
    const u2 = inventoryService.onOilsCatalogUpdate(data => { setOils(data as OilType[]); done(); });
    const u3 = inventoryService.onPartTypesCatalogUpdate(data => { setPartTypes(data as PartTypeCatalogEntry[]); done(); });
    return () => { u1(); u2(); u3(); };
  }, []);

  // ── Group CRUD ────────────────────────────────────────────
  const handleCreateGroup = useCallback(async (
    name: string,
    vehicles: PricingGroup["vehicles"],
    oilCapacityLiters: number
  ) => {
    if (!canCreate) { denied(); return; }
    const newGroup: Partial<PricingGroup> = {
      name, vehicles, oilCapacityLiters, parts: [], services: [],
    };
    try {
      const id = await inventoryService.savePricingGroup(newGroup);
      toast({ title: "Grupo creado ✓" });
      // Open the new group detail immediately
      setOpenGroup({ ...newGroup as PricingGroup, id });
    } catch {
      toast({ title: "Error al crear", variant: "destructive" });
    }
  }, [toast, canCreate, denied]);

  const handleSaveGroup = useCallback(async (updated: PricingGroup) => {
    if (!canEdit) { denied(); return; }
    try {
      await inventoryService.savePricingGroup(updated, updated.id);
      setOpenGroup(updated);
      toast({ title: "Guardado ✓" });
    } catch (e) {
      toast({ title: "Error al guardar", variant: "destructive" });
      throw e;
    }
  }, [toast, canEdit, denied]);

  const handleDeleteGroup = useCallback(async (id: string) => {
    if (!canDelete) { denied(); return; }
    try {
      await inventoryService.deletePricingGroup(id);
      toast({ title: "Grupo eliminado" });
    } catch {
      toast({ title: "Error al eliminar", variant: "destructive" });
    }
  }, [toast, canDelete, denied]);

  // ── Oils ──────────────────────────────────────────────────
  const handleSaveOils = useCallback(async (updated: OilType[]) => {
    if (!canEdit) { denied(); return; }
    try {
      await inventoryService.saveOilsCatalog(updated);
      toast({ title: "Aceites guardados ✓" });
    } catch {
      toast({ title: "Error al guardar aceites", variant: "destructive" });
    }
  }, [toast, canEdit, denied]);

  // ── Part types ────────────────────────────────────────────
  const handleSavePartType = useCallback(async (
    entry: Omit<PartTypeCatalogEntry, "id">,
    id?: string
  ) => {
    if (!canEdit) { denied(); return; }
    try {
      await inventoryService.savePartType(entry, id);
    } catch {
      toast({ title: "Error al guardar insumo", variant: "destructive" });
    }
  }, [toast, canEdit, denied]);

  const handleDeletePartType = useCallback(async (id: string) => {
    if (!canDelete) { denied(); return; }
    try {
      await inventoryService.deletePartType(id);
    } catch {
      toast({ title: "Error al eliminar tipo", variant: "destructive" });
    }
  }, [toast, canDelete, denied]);

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="animate-spin h-8 w-8 text-muted-foreground" />
      </div>
    );
  }

  // ── Group detail view ─────────────────────────────────────
  if (openGroup) {
    // Merge with latest data from Firestore (in case it was updated)
    const latestGroup = groups.find(g => g.id === openGroup.id) ?? openGroup;
    return (
      <div className="space-y-0">
        <GroupDetail
          group={latestGroup}
          oils={oils}
          partTypes={partTypes}
          onSave={handleSaveGroup}
          onBack={() => setOpenGroup(null)}
          canEdit={canEdit}
        />
      </div>
    );
  }

  // ── Main list view ────────────────────────────────────────
  return (
    <div className="space-y-6">
      <ListaDePreciosHeader groupCount={groups.length} />

      {/* Tabs */}
      <div className="flex gap-1 bg-zinc-100 rounded-xl p-1 w-fit">
        {(["vehiculos", "global"] as TabId[]).map(t => (
          <button
            key={t}
            onClick={() => setActiveTab(t)}
            className={`px-5 py-2 rounded-lg text-sm font-semibold transition-all ${
              activeTab === t ? "bg-red-700 text-white shadow-sm" : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            {t === "vehiculos" ? "Vehículos" : "Precios Globales"}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {activeTab === "vehiculos" && (
        <VehiclesListTab
          groups={groups}
          oils={oils}
          onOpen={setOpenGroup}
          onCreate={handleCreateGroup}
          onDelete={handleDeleteGroup}
          canCreate={canCreate}
          canDelete={canDelete}
        />
      )}

      {activeTab === "global" && (
        <GlobalPricesTab
          oils={oils}
          partTypes={partTypes}
          onSaveOils={handleSaveOils}
          onSavePartType={handleSavePartType}
          onDeletePartType={handleDeletePartType}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      )}
    </div>
  );
}

function ListaDePreciosRoute() {
  return (
    <RequirePermission permission={VIEW_PERMISSIONS}>
      <ListaDePreciosPage />
    </RequirePermission>
  );
}

export default withSuspense(ListaDePreciosRoute);
