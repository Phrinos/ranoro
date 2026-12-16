"use client";

import React, { useMemo, useState } from 'react';
import type { Vehicle } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { format, differenceInDays } from 'date-fns';
import { es } from 'date-fns/locale';
import { parseDate } from '@/lib/forms';
import {
  AlertTriangle, Check, Car,
  Wrench, Edit2, Trash2,
  SearchX, CopyMinus, UserX, ShieldQuestion, CalendarX
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { vehicleAccess } from "@/lib/vehicles/permissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { groupDuplicatePlates } from "@/lib/vehicles/directory";

interface VehicleAuditManagerProps {
  vehicles: Vehicle[];
  permissions: Set<string>;
  onEdit: (v: Vehicle) => void;
  onDelete: (id: string) => Promise<void>;
}

const serviceTime = (v: Vehicle) => (v.lastServiceDate ? parseDate(v.lastServiceDate)?.getTime() || 0 : 0);

function getServiceData(v: Vehicle) {
  if (!v.lastServiceDate) return { label: 'Sin registros', color: 'text-subtle-foreground' };
  const d = parseDate(v.lastServiceDate);
  if (!d) return { label: 'Sin registros', color: 'text-subtle-foreground' };
  const str = format(d, 'dd MMM yyyy', { locale: es });
  const days = differenceInDays(new Date(), d);
  let color = 'text-success';
  if (days > 90) color = 'text-warning';
  if (days > 180) color = 'text-destructive';
  return { label: `${str} (hace ${days}d)`, color };
}

export function VehicleAuditManager({ vehicles, permissions, onEdit, onDelete }: VehicleAuditManagerProps) {
  const [activeTab, setActiveTab] = useState<"duplicados" | "incompletos" | "sin-servicios">("duplicados");
  const { currentUser } = useAuthContext();
  const { canManage, canDelete } = vehicleAccess(permissions, currentUser?.role);

  // ── Duplicate Analysis (placa normalizada: «ABC-123» y «abc 123» chocan) ──
  const duplicateGroups = useMemo(() => {
    return groupDuplicatePlates(vehicles)
      .map((group) => ({
        plate: group.plate,
        vehicles: [...group.vehicles].sort((a, b) => serviceTime(b) - serviceTime(a)),
      }))
      .sort((a, b) => b.vehicles.length - a.vehicles.length);
  }, [vehicles]);

  // ── Incomplete Analysis ─────────────────────────────────────────────
  const incompleteVehicles = useMemo(() => {
    return vehicles.map(v => {
      const issues: string[] = [];
      if (!v.make || v.make.trim() === '') issues.push("Falta Marca");
      if (!v.model || v.model.trim() === '') issues.push("Falta Modelo");
      if (!v.ownerName || v.ownerName.trim() === '') issues.push("Sin Propietario Asignado");
      if (!v.ownerPhone || v.ownerPhone.trim() === '') issues.push("Falta Teléfono");
      return { vehicle: v, issues };
    }).filter(item => item.issues.length > 0)
      .sort((a, b) => b.issues.length - a.issues.length);
  }, [vehicles]);

  // ── No Services Analysis ────────────────────────────────────────────
  const abandonedVehicles = useMemo(() => {
    return vehicles.filter(v => !v.lastServiceDate).sort((a, b) => {
      return (a.ownerName || '').localeCompare(b.ownerName || '');
    });
  }, [vehicles]);

  const tabs = [
    {
      id: 'duplicados' as const,
      label: 'Placas Duplicadas',
      icon: CopyMinus,
      count: duplicateGroups.length,
      activeClass: 'bg-card text-violet shadow-xs border border-violet/30',
      countClass: 'bg-violet-soft text-violet',
    },
    {
      id: 'incompletos' as const,
      label: 'Datos Faltantes',
      icon: SearchX,
      count: incompleteVehicles.length,
      activeClass: 'bg-card text-warning shadow-xs border border-warning/30',
      countClass: 'bg-warning-soft text-warning',
    },
    {
      id: 'sin-servicios' as const,
      label: 'Sin Servicios',
      icon: CalendarX,
      count: abandonedVehicles.length,
      activeClass: 'bg-card text-foreground shadow-xs border border-border',
      countClass: 'bg-secondary text-foreground',
    },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-500">

      {/* Banner */}
      <Card className="overflow-hidden relative">
        <CardContent className="p-6 md:p-8 relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2 mb-2">
              <ShieldQuestion className="w-5 h-5 text-violet" aria-hidden />
              <span className="type-eyebrow">Motor de Inteligencia de Datos</span>
            </div>
            <h2 className="text-2xl font-black text-foreground">Auditoría del Directorio</h2>
            <p className="text-muted-foreground text-sm max-w-xl">
              Detecta expedientes duplicados y perfiles con datos críticos faltantes para mantener tu operación impecable.
            </p>
          </div>
          <div className="flex gap-4 shrink-0">
            <div className="bg-muted rounded-2xl p-4 flex flex-col items-center justify-center min-w-[100px] border border-border">
              <span className={cn("type-figure text-3xl", duplicateGroups.length > 0 ? "text-violet" : "text-foreground")}>{duplicateGroups.length}</span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Placas Clónicas</span>
            </div>
            <div className="bg-muted rounded-2xl p-4 flex flex-col items-center justify-center min-w-[100px] border border-border">
              <span className={cn("type-figure text-3xl", incompleteVehicles.length > 0 ? "text-warning" : "text-foreground")}>{incompleteVehicles.length}</span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Incompletos</span>
            </div>
            <div className="bg-muted rounded-2xl p-4 flex flex-col items-center justify-center min-w-[100px] border border-border">
              <span className="type-figure text-3xl text-foreground">{abandonedVehicles.length}</span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sin Citas</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Pill Tab Navigation */}
      <div className="inline-flex items-center gap-1 p-1 bg-muted rounded-xl border border-border">
        {tabs.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "px-5 py-2 rounded-lg text-sm font-semibold transition-all duration-200 flex items-center gap-2",
                isActive ? tab.activeClass : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
              <span className={cn(
                "px-1.5 py-0.5 rounded-full text-[10px] font-black",
                isActive ? tab.countClass : "bg-secondary text-muted-foreground"
              )}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tab: Duplicados */}
      {activeTab === 'duplicados' && (
        <div className="space-y-6">
          {duplicateGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <div className="w-16 h-16 bg-success-soft rounded-full flex items-center justify-center mb-4">
                <Check className="w-8 h-8 text-success" />
              </div>
              <h3 className="text-xl font-bold text-foreground">Cero Placas Duplicadas</h3>
              <p className="text-muted-foreground mt-2">Tu base de datos está libre de choques de placas identificadas.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6">
              {duplicateGroups.map(group => (
                <Card key={group.plate} className="border-violet/30 shadow-xs overflow-hidden border-2">
                  <div className="bg-violet-soft border-b border-violet/30 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-card shadow-xs border border-violet/30">
                        <CopyMinus className="h-5 w-5 text-violet" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-violet leading-none mb-1">Conflicto Identificado</p>
                        <p className="text-2xl font-black text-foreground tracking-widest">{group.plate}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="bg-violet-soft text-violet border-violet/30 py-1 px-3 pointer-events-none">
                      {group.vehicles.length} registros usan esta placa
                    </Badge>
                  </div>
                  <div className="p-4 bg-muted">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {group.vehicles.map((v, idx) => {
                        const sd = getServiceData(v);
                        return (
                          <div key={v.id} className={cn("bg-card border rounded-xl p-4 shadow-xs flex flex-col relative", idx === 0 && "border-violet/30 ring-1 ring-violet-soft")}>
                            {idx === 0 && (
                              <span className="absolute -top-3 -right-2 bg-violet text-violet-foreground text-[10px] uppercase font-bold py-0.5 px-2 rounded-full shadow-sm border-2 border-card pointer-events-none">
                                Perfil Más Activo
                              </span>
                            )}
                            <div className="flex justify-between items-start mb-4">
                              <div>
                                <p className="font-bold text-foreground text-lg leading-tight">{v.make || 'Sin Marca'} {v.model}</p>
                                <p className="text-xs text-muted-foreground tabular-nums mt-0.5">ID: {v.id}</p>
                              </div>
                              <div className="flex items-center gap-1">
                                {canManage && (
                                  <Button size="icon" variant="outline" aria-label={`Editar ${v.licensePlate || 'vehículo'}`} className="h-8 w-8 hover:bg-info-soft hover:text-info hover:border-info/30" onClick={() => onEdit(v)}>
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </Button>
                                )}
                                {canDelete && (
                                  <ConfirmDialog
                                    triggerButton={
                                      <Button size="icon" variant="outline" aria-label={`Eliminar ${v.licensePlate || 'vehículo'}`} className="h-8 w-8 hover:bg-destructive-soft hover:text-destructive hover:border-destructive/30">
                                        <Trash2 className="w-3.5 h-3.5 text-destructive" />
                                      </Button>
                                    }
                                    title={`¿Eliminar este registro de ${group.plate}?`}
                                    description={`${v.make || 'Sin marca'} ${v.model || ''} · ${v.ownerName || 'sin dueño'}. Solo se pueden eliminar registros sin órdenes de servicio ni citas. Esta acción no se puede deshacer.`}
                                    confirmText="Eliminar"
                                    onConfirm={() => onDelete(v.id)}
                                  />
                                )}
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-y-3 gap-x-2 text-sm flex-1">
                              <div>
                                <p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wider flex items-center gap-1">
                                  <UserX className="w-3 h-3" /> Dueño
                                </p>
                                <p className="font-medium text-foreground truncate">
                                  {v.ownerName || <span className="italic text-subtle-foreground">Desconocido</span>}
                                </p>
                                {v.ownerPhone && <p className="text-xs text-muted-foreground tabular-nums mt-0.5">{v.ownerPhone}</p>}
                              </div>
                              <div>
                                <p className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wider flex items-center gap-1">
                                  <Wrench className="w-3 h-3" /> Último Servicio
                                </p>
                                <p className={cn("font-medium", sd.color)}>{sd.label}</p>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-4 p-3 bg-violet-soft rounded-lg text-sm text-violet flex gap-3">
                      <AlertTriangle className="w-5 h-5 shrink-0 opacity-70" />
                      <p>
                        <strong>Resolución recomendada:</strong> Compara los dueños y el historial de servicios. Si la placa de un registro está mal capturada, corrígela. Solo se puede eliminar un registro sin órdenes de servicio ni citas; si los dos tienen historial, consérvalos por ahora: la fusión de registros aún no está disponible.
                      </p>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab: Incompletos */}
      {activeTab === 'incompletos' && (
        <div className="space-y-6">
          {incompleteVehicles.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <div className="w-16 h-16 bg-success-soft rounded-full flex items-center justify-center mb-4">
                <Check className="w-8 h-8 text-success" />
              </div>
              <h3 className="text-xl font-bold text-foreground">Calidad de Datos Perfecta</h3>
              <p className="text-muted-foreground mt-2">Todos tus registros tienen Marca, Modelo y Propietario vigentes.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {incompleteVehicles.map(({ vehicle: v, issues }) => (
                <Card key={v.id} className="border-warning/30 shadow-xs hover:shadow-sm transition-shadow flex flex-col">
                  <CardHeader className="p-4 pb-2 border-b bg-warning-soft/50 flex flex-row items-center justify-between space-y-0 relative">
                    <div>
                      <CardTitle className="text-base flex items-center gap-2 text-foreground">
                        <Car className="w-4 h-4 text-subtle-foreground" />
                        {v.licensePlate || <span className="italic text-subtle-foreground font-normal text-sm">Sin Placa</span>}
                      </CardTitle>
                      <CardDescription className="tabular-nums text-xs mt-1">ID: {v.id.slice(-6)}</CardDescription>
                    </div>
                    {canManage && (
                      <div className="absolute right-4 top-4">
                        <Button size="icon" variant="ghost" aria-label={`Editar ${v.licensePlate || 'vehículo'}`} className="h-8 w-8 hover:bg-warning-soft hover:text-warning" onClick={() => onEdit(v)}>
                          <Edit2 className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="p-4 flex-1 flex flex-col bg-card">
                    {v.ownerName && (
                      <div className="mb-4">
                        <p className="text-[10px] uppercase text-muted-foreground font-bold">A Nombre de:</p>
                        <p className="text-sm font-medium">
                          {v.ownerName}
                          {v.ownerPhone && <span className="text-xs text-muted-foreground ml-1">({v.ownerPhone})</span>}
                        </p>
                      </div>
                    )}
                    <div className="mt-auto space-y-2 border-t pt-3">
                      <p className="text-xs font-bold text-warning uppercase tracking-wider mb-1 flex items-center gap-1">
                        <SearchX className="w-3.5 h-3.5" /> Detectado:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {issues.map(issue => (
                          <Badge key={issue} variant="outline" className="bg-warning-soft text-warning border-warning/30">
                            {issue}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab: Sin Servicios */}
      {activeTab === 'sin-servicios' && (
        <div className="space-y-6">
          {abandonedVehicles.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <div className="w-16 h-16 bg-success-soft rounded-full flex items-center justify-center mb-4">
                <Check className="w-8 h-8 text-success" />
              </div>
              <h3 className="text-xl font-bold text-foreground">Cero Coches Sin Servicios</h3>
              <p className="text-muted-foreground mt-2">Todos los coches registrados tienen por lo menos un servicio documentado.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {abandonedVehicles.map(v => (
                <Card key={v.id} className="border-border shadow-xs hover:shadow-sm transition-shadow flex flex-col">
                  <CardHeader className="p-4 pb-2 border-b bg-muted flex flex-row items-center justify-between space-y-0 relative">
                    <div>
                      <CardTitle className="text-base flex items-center gap-2 text-foreground">
                        <Car className="w-4 h-4 text-subtle-foreground" />
                        {v.licensePlate || <span className="italic text-subtle-foreground font-normal text-sm">Sin Placa</span>}
                      </CardTitle>
                      <CardDescription className="tabular-nums text-xs mt-1">
                        {v.make || 'Sin Marca'} {v.model} {v.year ? `· ${v.year}` : ''}
                      </CardDescription>
                    </div>
                    {canManage && (
                      <div className="absolute right-4 top-4">
                        <Button size="icon" variant="ghost" aria-label={`Editar ${v.licensePlate || 'vehículo'}`} className="h-8 w-8 hover:bg-secondary hover:text-foreground" onClick={() => onEdit(v)}>
                          <Edit2 className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="p-4 flex-1 flex flex-col bg-card">
                    {v.ownerName && (
                      <div className="mb-4">
                        <p className="text-[10px] uppercase text-muted-foreground font-bold">A Nombre de:</p>
                        <p className="text-sm font-medium">
                          {v.ownerName}
                          {v.ownerPhone && <span className="text-xs text-muted-foreground ml-1">({v.ownerPhone})</span>}
                        </p>
                      </div>
                    )}
                    <div className="mt-auto space-y-2 border-t pt-3">
                      <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1 flex items-center gap-1">
                        <CalendarX className="w-3.5 h-3.5" /> Estado Cero
                      </p>
                      <p className="text-sm text-muted-foreground">Este vehículo no tiene ningún servicio completado en el historial.</p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
