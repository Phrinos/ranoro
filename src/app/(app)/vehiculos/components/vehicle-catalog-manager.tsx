"use client";

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Trash2, Plus, Loader2, Car, Settings2, ChevronRight, Edit2, X, Check } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { vehicleService } from "@/lib/services";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { listModelNames, type CatalogMake } from "@/lib/vehicles/catalog";
import { logVehicleError, vehicleErrorMessage } from "@/lib/vehicles/errors";

interface MakeEntry {
  id: string;
  models: string[];
}

interface VehicleCatalogManagerProps {
  canManage: boolean;
}

export function VehicleCatalogManager({ canManage }: VehicleCatalogManagerProps) {
  const { toast } = useToast();
  const [catalog, setCatalog] = useState<CatalogMake[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reloadKey, setReloadKey] = useState(0);

  const [selectedMakeId, setSelectedMakeId] = useState<string | null>(null);

  const [newMakeName, setNewMakeName] = useState("");
  const [newModelName, setNewModelName] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const processingRef = useRef(false);

  const [editingModel, setEditingModel] = useState<string | null>(null);
  const [editingModelName, setEditingModelName] = useState("");

  useEffect(() => {
    let cancelled = false;
    vehicleService
      .getVehicleCatalog()
      .then((data) => {
        if (cancelled) return;
        setCatalog(data);
        setStatus('ready');
      })
      .catch((error) => {
        console.error("Error loading vehicle catalog:", error);
        if (cancelled) return;
        setStatus((prev) => (prev === 'ready' ? prev : 'error'));
        toast({ title: "No se pudo cargar el catálogo", variant: "destructive" });
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, toast]);

  const makes = useMemo<MakeEntry[]>(
    () =>
      catalog
        .map((entry) => ({ id: entry.make, models: listModelNames(entry.models) }))
        .sort((a, b) => a.id.localeCompare(b.id, 'es', { sensitivity: 'base' })),
    [catalog]
  );

  const selectedMake = useMemo(
    () => makes.find((make) => make.id === selectedMakeId) ?? null,
    [makes, selectedMakeId]
  );

  const runMutation = async (action: () => Promise<void>, successTitle: string, errorTitle: string): Promise<boolean> => {
    if (!canManage) {
      toast({ title: "Sin permiso", description: "No tienes permiso para editar el catálogo.", variant: "destructive" });
      return false;
    }
    if (processingRef.current) return false;
    processingRef.current = true;
    setIsProcessing(true);
    try {
      await action();
      toast({ title: successTitle });
      setReloadKey((key) => key + 1);
      return true;
    } catch (error) {
      logVehicleError(errorTitle, error);
      toast({ title: errorTitle, description: vehicleErrorMessage(error, "Intenta de nuevo."), variant: "destructive" });
      return false;
    } finally {
      processingRef.current = false;
      setIsProcessing(false);
    }
  };

  const handleAddMake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMakeName.trim()) return;
    const added = await runMutation(
      async () => {
        const make = await vehicleService.createNewMake(newMakeName);
        setSelectedMakeId(make);
      },
      "Marca agregada",
      "No se agregó la marca"
    );
    if (added) setNewMakeName("");
  };

  const handleDeleteMake = async (makeId: string) => {
    const deleted = await runMutation(
      () => vehicleService.deleteMake(makeId),
      "Marca eliminada",
      "No se eliminó la marca"
    );
    if (deleted && selectedMakeId === makeId) setSelectedMakeId(null);
  };

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMake || !newModelName.trim()) return;
    const makeId = selectedMake.id;
    const added = await runMutation(
      () => vehicleService.addMakeModel(makeId, newModelName),
      "Modelo agregado",
      "No se agregó el modelo"
    );
    if (added) setNewModelName("");
  };

  const handleDeleteModel = async (modelName: string) => {
    if (!selectedMake) return;
    const makeId = selectedMake.id;
    await runMutation(
      () => vehicleService.deleteMakeModel(makeId, modelName),
      "Modelo eliminado",
      "No se eliminó el modelo"
    );
  };

  const handleUpdateModel = async (oldModelName: string) => {
    if (!selectedMake) return;
    const finalName = editingModelName.trim();
    if (!finalName || finalName === oldModelName) {
      setEditingModel(null);
      return;
    }
    const makeId = selectedMake.id;
    const renamed = await runMutation(
      () => vehicleService.renameMakeModel(makeId, oldModelName, finalName),
      "Modelo actualizado",
      "No se actualizó el modelo"
    );
    if (renamed) setEditingModel(null);
  };

  if (status === 'loading') {
    return (
      <div className="flex justify-center flex-col items-center h-[50vh] gap-4">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
        <p className="text-muted-foreground text-sm font-medium">Cargando catálogo...</p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="flex justify-center flex-col items-center h-[50vh] gap-4 text-center">
        <p className="text-foreground font-semibold">No se pudo cargar el catálogo de marcas y modelos.</p>
        <Button variant="outline" onClick={() => { setStatus('loading'); setReloadKey((key) => key + 1); }}>
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-full">

      {/* LEFT COLUMN: MAKES */}
      <Card className="lg:col-span-1 shadow-xs border-border/50 flex flex-col h-[70vh]">
        <CardHeader className="pb-4 border-b bg-muted/20">
          <CardTitle className="text-lg flex items-center gap-2">
            <Car className="w-5 h-5 text-primary" /> Marcas
          </CardTitle>
          <CardDescription>Selecciona para ver sus modelos</CardDescription>
        </CardHeader>
        <CardContent className="p-0 flex flex-col h-full overflow-hidden">

           {canManage && (
             <div className="p-4 border-b">
                <form onSubmit={handleAddMake} className="flex gap-2">
                  <Input
                    aria-label="Nueva marca"
                    placeholder="Ej: TOYOTA"
                    value={newMakeName}
                    onChange={e => setNewMakeName(e.target.value.toUpperCase())}
                    disabled={isProcessing}
                    className="h-9"
                  />
                  <Button type="submit" size="sm" disabled={!newMakeName.trim() || isProcessing} className="px-3 shrink-0 h-9" aria-label="Agregar marca">
                    <Plus className="w-4 h-4" />
                  </Button>
                </form>
             </div>
           )}

           <div className="flex-1 overflow-y-auto p-2 space-y-1">
             {makes.map(make => (
               <button
                 type="button"
                 key={make.id}
                 className={cn(
                   "w-full text-left flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors border border-transparent",
                   selectedMake?.id === make.id ? "bg-primary/10 border-primary/20 text-primary font-bold" : "hover:bg-muted text-foreground"
                 )}
                 onClick={() => setSelectedMakeId(make.id)}
               >
                 <span className="truncate pr-2">{make.id}</span>
                 <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] bg-card border px-1.5 py-0.5 rounded-md text-muted-foreground tabular-nums">
                      {make.models.length}
                    </span>
                    {selectedMake?.id === make.id && <ChevronRight className="w-4 h-4" />}
                 </div>
               </button>
             ))}
             {makes.length === 0 && (
                <div className="text-center p-4 text-sm text-muted-foreground italic">No hay marcas registradas.</div>
             )}
           </div>
        </CardContent>
      </Card>

      {/* RIGHT COLUMN: MODELS */}
      <Card className="lg:col-span-3 shadow-xs border-border/50 flex flex-col h-[70vh]">
        {!selectedMake ? (
           <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-6">
              <Settings2 className="w-16 h-16 opacity-20 mb-4" />
              <p className="text-lg font-medium text-muted-foreground">Selecciona una marca del menú lateral</p>
              <p className="text-sm opacity-70">{canManage ? "Para administrar sus modelos" : "Para ver sus modelos"}</p>
           </div>
        ) : (
           <>
              <CardHeader className="pb-4 border-b bg-muted/20 flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="text-xl font-black text-foreground">{selectedMake.id}</CardTitle>
                  <CardDescription>Catálogo de modelos disponibles</CardDescription>
                </div>
                {canManage && (
                  <ConfirmDialog
                    triggerButton={
                      <Button variant="ghost" className="text-destructive hover:bg-destructive-soft" disabled={isProcessing}>
                        Eliminar Marca
                      </Button>
                    }
                    title={`¿Eliminar la marca ${selectedMake.id}?`}
                    description="Se eliminará la marca con todos sus modelos del catálogo. Los vehículos ya registrados conservan su marca y modelo."
                    confirmText="Eliminar"
                    onConfirm={() => handleDeleteMake(selectedMake.id)}
                  />
                )}
              </CardHeader>

              <CardContent className="p-0 flex flex-col h-[calc(100%-80px)]">
                 {canManage && (
                   <div className="p-6 border-b bg-muted">
                      <form onSubmit={handleAddModel} className="flex gap-4 max-w-lg">
                        <Input
                          aria-label={`Nuevo modelo para ${selectedMake.id}`}
                          placeholder={`Nuevo modelo para ${selectedMake.id}...`}
                          value={newModelName}
                          onChange={e => setNewModelName(e.target.value)}
                          disabled={isProcessing}
                          
                        />
                        <Button type="submit" disabled={!newModelName.trim() || isProcessing}>
                          <Plus className="w-4 h-4 mr-2" /> Agregar Modelo
                        </Button>
                      </form>
                   </div>
                 )}

                 <div className="flex-1 overflow-y-auto p-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                       {selectedMake.models.map((model) => (
                          <div key={model} className="flex items-center justify-between p-3 border rounded-xl hover:border-border-strong transition-colors bg-card shadow-xs">
                             {editingModel === model ? (
                               <div className="flex items-center gap-2 w-full">
                                  <Input
                                    aria-label={`Nuevo nombre para ${model}`}
                                    value={editingModelName}
                                    onChange={e => setEditingModelName(e.target.value)}
                                    containerClassName="flex-1" className="h-8 py-1 px-2"
                                    autoFocus
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') handleUpdateModel(model);
                                      if (e.key === 'Escape') setEditingModel(null);
                                    }}
                                  />
                                  <div className="flex shrink-0">
                                    <Button variant="ghost" size="icon" aria-label="Guardar nombre" className="h-8 w-8 text-success hover:bg-success-soft" onClick={() => handleUpdateModel(model)} disabled={isProcessing}>
                                      <Check className="w-4 h-4" />
                                    </Button>
                                    <Button variant="ghost" size="icon" aria-label="Cancelar" className="h-8 w-8 text-subtle-foreground hover:text-muted-foreground hover:bg-muted" onClick={() => setEditingModel(null)} disabled={isProcessing}>
                                      <X className="w-4 h-4" />
                                    </Button>
                                  </div>
                               </div>
                             ) : (
                               <>
                                 <span className="font-bold text-foreground">{model}</span>
                                 {canManage && (
                                   <div className="flex items-center shrink-0">
                                     <Button variant="ghost" size="icon" aria-label={`Renombrar ${model}`} className="h-8 w-8 text-subtle-foreground hover:text-info hover:bg-info-soft" onClick={() => { setEditingModel(model); setEditingModelName(model); }} disabled={isProcessing}>
                                       <Edit2 className="w-4 h-4" />
                                     </Button>
                                     <ConfirmDialog
                                       triggerButton={
                                         <Button variant="ghost" size="icon" aria-label={`Eliminar ${model}`} className="h-8 w-8 text-subtle-foreground hover:text-destructive hover:bg-destructive-soft" disabled={isProcessing}>
                                           <Trash2 className="w-4 h-4" />
                                         </Button>
                                       }
                                       title={`¿Eliminar el modelo ${model} de ${selectedMake.id}?`}
                                       description="Se quitará del catálogo. Los vehículos ya registrados conservan su modelo."
                                       confirmText="Eliminar"
                                       onConfirm={() => handleDeleteModel(model)}
                                     />
                                   </div>
                                 )}
                               </>
                             )}
                          </div>
                       ))}
                    </div>
                    {selectedMake.models.length === 0 && (
                       <div className="text-center p-12 text-muted-foreground border-2 border-dashed rounded-xl mt-4">
                          Esta marca aún no tiene modelos registrados.
                       </div>
                    )}
                 </div>
              </CardContent>
           </>
        )}
      </Card>

    </div>
  );
}
