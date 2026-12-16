// src/app/(app)/vehiculos/page.tsx
"use client";
import { withSuspense } from "@/lib/withSuspense";
import React, { useState, useEffect } from 'react';
import { Loader2 } from "lucide-react";
import type { Vehicle } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { VehiclesTable } from './components/vehicles-table';
import { VehicleCatalogManager } from './components/vehicle-catalog-manager';
import { VehicleAuditManager } from './components/vehicle-audit-manager';
import { vehicleService } from '@/lib/services';
import { VehicleDialog } from './components/vehicle-dialog';
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { cn } from "@/lib/utils";
import type { VehicleFormValues } from "@/schemas/vehicle-form-schema";
import { VEHICLE_PAGE_PERMISSIONS, vehicleAccess } from "@/lib/vehicles/permissions";
import { VehicleRuleError, logVehicleError, vehicleErrorMessage } from "@/lib/vehicles/errors";

type ActiveView = "vehiculos" | "marcas" | "auditoria";

const TABS: { value: ActiveView; label: string }[] = [
  { value: "vehiculos", label: "Directorio de vehículos" },
  { value: "auditoria", label: "Auditoría de datos" },
  { value: "marcas", label: "Catálogo de marcas y modelos" }
];

function PageInner() {
  const { toast } = useToast();
  const userPermissions = usePermissions();
  const { currentUser } = useAuthContext();
  const { canManage, canDelete } = vehicleAccess(userPermissions, currentUser?.role);

  const [activeView, setActiveView] = useState<ActiveView>("vehiculos");
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const [allVehicles, setAllVehicles] = useState<Vehicle[]>([]);

  const [isVehicleDialogOpen, setIsVehicleDialogOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Partial<Vehicle> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unsub = vehicleService.onVehiclesUpdate(
      (data) => {
        if (cancelled) return;
        setAllVehicles(data);
        setLoadState('ready');
      },
      // Un permission-denied pasajero (renovación del token) no borra la lista ya cargada; solo sin datos se
      // ofrece reintentar.
      () => {
        if (!cancelled) setLoadState((prev) => (prev === 'ready' ? prev : 'error'));
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [reloadKey]);

  const handleSaveVehicle = async (data: VehicleFormValues) => {
    if (!canManage) throw new VehicleRuleError("No tienes permiso para registrar o editar vehículos.");
    const isEdit = Boolean(editingVehicle?.id);
    await vehicleService.saveVehicle(data, editingVehicle?.id);
    toast({ title: `Vehículo ${isEdit ? 'actualizado' : 'registrado'} correctamente` });
  };

  const handleDeleteVehicle = async (id: string) => {
    if (!canDelete) {
      toast({ title: "Sin permiso", description: "No tienes permiso para eliminar vehículos.", variant: "destructive" });
      return;
    }
    try {
      await vehicleService.deleteVehicle(id);
      toast({ title: "Vehículo eliminado" });
    } catch (error) {
      logVehicleError("Error deleting vehicle:", error);
      toast({
        title: "No se eliminó el vehículo",
        description: vehicleErrorMessage(error, "No se pudo eliminar el vehículo. Intenta de nuevo."),
        variant: "destructive",
      });
    }
  };

  const handleOpenVehicleDialog = (vehicle: Partial<Vehicle> | null = null) => {
    if (!canManage) {
      toast({ title: "Sin permiso", description: "No tienes permiso para registrar o editar vehículos.", variant: "destructive" });
      return;
    }
    setEditingVehicle(vehicle);
    setIsVehicleDialogOpen(true);
  };

  if (loadState === 'loading') {
    return (
      <div className="flex justify-center flex-col items-center h-[60vh] gap-4">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
        <p className="text-muted-foreground text-sm font-medium animate-pulse">Cargando directorio...</p>
      </div>
    );
  }

  if (loadState === 'error') {
    return (
      <div className="flex justify-center flex-col items-center h-[60vh] gap-4 text-center">
        <p className="text-slate-700 font-semibold">No se pudo cargar el directorio de vehículos.</p>
        <Button variant="outline" onClick={() => { setLoadState('loading'); setReloadKey((key) => key + 1); }}>
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">

      {/* ── Top Header Row (Title + Tabs) ────────────────────── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="type-display text-3xl text-foreground md:text-4xl">Directorio de vehículos</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-lg">
            Administra los vehículos de tus clientes y el catálogo de marcas y modelos.
          </p>
        </div>

        {/* ── Pill tab navigation ─────────────────────────────────── */}
        <div className="flex min-w-0 max-w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1" role="group" aria-label="Secciones de vehículos">
          {TABS.map((tab) => (
            <button
              type="button"
              key={tab.value}
              aria-pressed={activeView === tab.value}
              onClick={() => setActiveView(tab.value)}
              className={cn(
                "min-h-touch flex-1 whitespace-nowrap rounded-md px-3 text-sm ring-offset-background transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-control sm:px-4",
                activeView === tab.value
                  ? "bg-card font-semibold text-foreground shadow-sm"
                  : "font-medium text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ─────────────────────────────────────────────── */}
      {activeView === 'vehiculos' && (
        <VehiclesTable
          vehicles={allVehicles}
          permissions={userPermissions}
          onDelete={handleDeleteVehicle}
          onAdd={() => handleOpenVehicleDialog()}
          onEdit={(v) => handleOpenVehicleDialog(v)}
        />
      )}

      {activeView === 'marcas' && (
        <VehicleCatalogManager canManage={canManage} />
      )}

      {activeView === 'auditoria' && (
        <VehicleAuditManager
          vehicles={allVehicles}
          permissions={userPermissions}
          onEdit={(v) => handleOpenVehicleDialog(v)}
          onDelete={handleDeleteVehicle}
        />
      )}

      <VehicleDialog
        open={isVehicleDialogOpen}
        onOpenChange={(open) => {
          setIsVehicleDialogOpen(open);
          if (!open) setEditingVehicle(null);
        }}
        onSave={handleSaveVehicle}
        vehicle={editingVehicle}
      />
    </div>
  );
}

const SuspendedPage = withSuspense(PageInner, null);

export default function VehiclesPage() {
  return (
    <RequirePermission permission={VEHICLE_PAGE_PERMISSIONS}>
      <SuspendedPage />
    </RequirePermission>
  );
}
