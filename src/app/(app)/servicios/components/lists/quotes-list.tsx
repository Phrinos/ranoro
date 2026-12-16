// src/app/(app)/servicios/components/lists/quotes-list.tsx
"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import type { ServiceRecord, Vehicle, User } from "@/types";
import { ServiceListCard } from "../cards/service-list-card";
import { serviceService } from "@/lib/services";
import { useTableManager } from "@/hooks/useTableManager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertTriangle, ChevronLeft, ChevronRight, FileText, Loader2, Search, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const QUOTE_SEARCH_KEYS = ["id", "vehicleIdentifier", "customerName", "serviceItems.name"];

interface QuotesListProps {
  vehicles: Vehicle[];
  personnel: User[];
  currentUser: User | null;
  onView: (service: ServiceRecord) => void;
}

export function QuotesList({ vehicles, personnel, currentUser, onView }: QuotesListProps) {
  const router = useRouter();
  const [allActive, setAllActive] = useState<ServiceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [listenFailed, setListenFailed] = useState(false);
  const [listenAttempt, setListenAttempt] = useState(0);

  // SRV-29: un error del listener apaga la carga y deja lo ya cargado (un permission-denied puede ser transitorio).
  useEffect(() => {
    return serviceService.onActiveServicesUpdate(
      (data) => {
        setAllActive(data);
        setIsLoading(false);
        setListenFailed(false);
      },
      (error) => {
        console.error("Error al escuchar las cotizaciones:", error);
        setIsLoading(false);
        setListenFailed(true);
      }
    );
  }, [listenAttempt]);

  const retry = useCallback(() => setListenAttempt((n) => n + 1), []);

  const quotes = useMemo(() => allActive.filter((s) => s.status === "Cotizacion"), [allActive]);

  const { paginatedData, ...tm } = useTableManager<ServiceRecord>({
    initialData: quotes,
    searchKeys: QUOTE_SEARCH_KEYS,
    dateFilterKey: "serviceDate",
    initialSortOption: "serviceDate_desc",
    itemsPerPage: 10,
  });

  const handleEdit = useCallback(
    (id: string) => router.push(`/servicios/${id}`),
    [router]
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label="Buscar cotizaciones"
          placeholder="Buscar por placa, cliente..."
          value={tm.searchTerm}
          onChange={(e) => tm.onSearchTermChange(e.target.value)}
          containerClassName="w-full sm:max-w-sm sm:flex-1"
          leftIcon={<Search className="h-4 w-4 text-subtle-foreground" aria-hidden />}
          rightIcon={
            tm.searchTerm ? (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => tm.onSearchTermChange("")}
                className="-mr-1 flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            ) : undefined
          }
        />
        <Select value={tm.sortOption} onValueChange={tm.onSortOptionChange}>
          <SelectTrigger className="w-full sm:w-[200px]">
            <SelectValue placeholder="Ordenar por..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="serviceDate_desc">Más Reciente</SelectItem>
            <SelectItem value="serviceDate_asc">Más Antiguo</SelectItem>
            <SelectItem value="totalCost_desc">Monto (Mayor)</SelectItem>
            <SelectItem value="totalCost_asc">Monto (Menor)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {listenFailed && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
          role="status"
        >
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              {allActive.length > 0
                ? "No se pudo actualizar la lista; se muestran los últimos datos."
                : "No se pudieron cargar las cotizaciones."}
            </span>
          </span>
          <Button type="button" size="sm" variant="outline" onClick={retry}>
            Reintentar
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-16" role="status" aria-label="Cargando cotizaciones">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : paginatedData.length > 0 ? (
        <>
          <div className="space-y-3">
            {paginatedData.map((q) => (
              <ServiceListCard
                key={q.id}
                service={q}
                vehicle={vehicles.find((v) => v.id === q.vehicleId)}
                personnel={personnel}
                currentUser={currentUser}
                onEdit={() => handleEdit(q.id)}
                onView={() => onView(q)}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <p className="text-sm tabular-nums text-muted-foreground">{tm.paginationSummary}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={tm.goToPreviousPage} disabled={!tm.canGoPrevious} className="h-touch sm:h-9">
                <ChevronLeft className="h-4 w-4" aria-hidden /> Anterior
              </Button>
              <Button size="sm" variant="outline" onClick={tm.goToNextPage} disabled={!tm.canGoNext} className="h-touch sm:h-9">
                Siguiente <ChevronRight className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          </div>
        </>
      ) : listenFailed && allActive.length === 0 ? null : (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border-strong py-16 text-center">
          <FileText className="mb-3 h-10 w-10 text-subtle-foreground" aria-hidden />
          <p className="text-lg font-semibold text-foreground">Sin cotizaciones</p>
          <p className="mt-1 text-sm text-muted-foreground">Crea una nueva cotización para comenzar.</p>
        </div>
      )}
    </div>
  );
}
