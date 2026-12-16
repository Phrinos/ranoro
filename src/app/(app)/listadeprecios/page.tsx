// src/app/(app)/listadeprecios/page.tsx
"use client";

import React, { useState, useEffect, useCallback } from "react";
import { withSuspense } from "@/lib/withSuspense";
import { Loader2, Info } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import { pricingService } from "@/lib/services";
import { PricingRuleError, oilUsage, type OilChanges } from "@/lib/pricing/catalog";
import type { PricingGroup, OilType, PartTypeCatalogEntry } from "@/types";
import { VehiclesListTab } from "./components/vehicles-list-tab";
import { GlobalPricesTab } from "./components/global-prices-tab";
import { GroupDetail } from "./components/group-detail";

type TabId = "vehiculos" | "global";

// CAT-18: el mismo permiso que el enlace del menú; cada escritura vuelve a comprobar el suyo.
const VIEW_PERMISSIONS = ["inventory:view", "inventory:create", "inventory:edit"];

function ListaDePreciosHeader({ groupCount }: { groupCount?: number }) {
  return (
    <div className="mb-6 space-y-2">
      <h1 className="type-display text-3xl text-foreground md:text-4xl">Lista de precios</h1>
      <p className="text-muted-foreground text-sm">Precios de mecánica por grupo de vehículos: aceites, insumos y trabajos.</p>
      {groupCount !== undefined && (
        <p className="text-xs text-muted-foreground">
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
        <div role="note" className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning-soft p-4 text-sm text-warning">
          <Info className="h-5 w-5 shrink-0" aria-hidden />
          <p>
            La lista de precios es de mecánica, que está apagada. Las órdenes de enderezado y pintura se cotizan por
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
    toast({ title: "Sin permiso", description: "No tienes permiso para cambiar la lista de precios.", variant: "destructive" });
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

    const u1 = pricingService.onPricingGroupsUpdate(data => { setGroups(data); done(); });
    const u2 = pricingService.onOilsCatalogUpdate(data => { setOils(data); done(); });
    const u3 = pricingService.onPartTypesCatalogUpdate(data => { setPartTypes(data); done(); });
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
      const id = await pricingService.savePricingGroup(newGroup);
      toast({ title: "Grupo creado ✓" });
      // Open the new group detail immediately
      setOpenGroup({ ...newGroup as PricingGroup, id });
    } catch {
      toast({ title: "Error al crear", variant: "destructive" });
    }
  }, [toast, canCreate, denied]);

  const handleSaveGroup = useCallback(async (updated: PricingGroup): Promise<boolean> => {
    if (!canEdit) { denied(); return false; }
    try {
      await pricingService.savePricingGroup(updated, updated.id);
      setOpenGroup(updated);
      toast({ title: "Guardado ✓" });
      return true;
    } catch (e) {
      console.error("[listadeprecios] guardar grupo", e);
      toast({ title: "Error al guardar", variant: "destructive" });
      return false;
    }
  }, [toast, canEdit, denied]);

  const handleDeleteGroup = useCallback(async (id: string) => {
    if (!canDelete) { denied(); return; }
    try {
      await pricingService.deletePricingGroup(id);
      toast({ title: "Grupo eliminado" });
    } catch {
      toast({ title: "Error al eliminar", variant: "destructive" });
    }
  }, [toast, canDelete, denied]);

  // ── Oils ──────────────────────────────────────────────────
  const handleSaveOils = useCallback(async (changes: OilChanges): Promise<boolean> => {
    if (!canEdit) { denied(); return false; }
    if (changes.removedIds.length > 0 && !canDelete) { denied(); return false; }
    const blocked = changes.removedIds.find(id => oilUsage(groups, id).length > 0);
    if (blocked) {
      toast({ title: "Ese aceite está en uso", description: `Lo usan: ${oilUsage(groups, blocked).join(", ")}.`, variant: "destructive" });
      return false;
    }
    try {
      await pricingService.saveOilChanges(changes);
      toast({ title: "Aceites guardados ✓" });
      return true;
    } catch (e) {
      console.error("[listadeprecios] guardar aceites", e);
      toast({ title: "Error al guardar aceites", description: e instanceof PricingRuleError ? e.message : undefined, variant: "destructive" });
      return false;
    }
  }, [toast, canEdit, canDelete, denied, groups]);

  // ── Part types ────────────────────────────────────────────
  const handleSavePartType = useCallback(async (
    entry: Omit<PartTypeCatalogEntry, "id">,
    id?: string
  ) => {
    if (!canEdit) { denied(); return; }
    try {
      await pricingService.savePartType(entry, id);
    } catch {
      toast({ title: "Error al guardar insumo", variant: "destructive" });
    }
  }, [toast, canEdit, denied]);

  const handleSeedPartTypes = useCallback(async () => {
    if (!canEdit) { denied(); return; }
    try {
      const added = await pricingService.seedDefaultPartTypes();
      toast({ title: added > 0 ? `${added} tipos agregados ✓` : "Ya estaban todos los tipos" });
    } catch (e) {
      console.error("[listadeprecios] cargar tipos", e);
      toast({ title: "Error al cargar los tipos", variant: "destructive" });
    }
  }, [toast, canEdit, denied]);

  const handleDeletePartType = useCallback(async (id: string) => {
    if (!canDelete) { denied(); return; }
    try {
      await pricingService.deletePartType(id);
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

  // La lista se queda montada (oculta) mientras se edita un grupo: así el borrador de aceites no se pierde (CAT-31).
  const latestGroup = openGroup ? (groups.find(g => g.id === openGroup.id) ?? openGroup) : null;
  return (
    <>
      {openGroup && latestGroup && (
        <GroupDetail
          key={openGroup.id}
          group={latestGroup}
          oils={oils}
          partTypes={partTypes}
          onSave={handleSaveGroup}
          onBack={() => setOpenGroup(null)}
          canEdit={canEdit}
        />
      )}
      <div className="space-y-6" hidden={Boolean(openGroup)}>
        <ListaDePreciosHeader groupCount={groups.length} />

        <div className="flex gap-1 bg-muted rounded-lg p-1 w-fit">
          {(["vehiculos", "global"] as TabId[]).map(t => (
            <button
              key={t}
              onClick={() => setActiveTab(t)}
              className={`px-5 py-2 rounded-lg text-sm font-semibold transition-all ${
                activeTab === t ? "bg-card font-semibold text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t === "vehiculos" ? "Vehículos" : "Precios globales"}
            </button>
          ))}
        </div>

        <div hidden={activeTab !== "vehiculos"}>
          <VehiclesListTab
            groups={groups}
            oils={oils}
            onOpen={setOpenGroup}
            onCreate={handleCreateGroup}
            onDelete={handleDeleteGroup}
            canCreate={canCreate}
            canDelete={canDelete}
          />
        </div>

        <div hidden={activeTab !== "global"}>
          <GlobalPricesTab
            groups={groups}
            oils={oils}
            partTypes={partTypes}
            onSaveOils={handleSaveOils}
            onSavePartType={handleSavePartType}
            onSeedPartTypes={handleSeedPartTypes}
            onDeletePartType={handleDeletePartType}
            canEdit={canEdit}
            canDelete={canDelete}
          />
        </div>
      </div>
    </>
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
