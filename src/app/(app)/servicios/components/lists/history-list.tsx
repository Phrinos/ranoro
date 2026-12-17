// src/app/(app)/servicios/components/lists/history-list.tsx
"use client";

import React, { useMemo, useCallback, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CalendarDays } from "lucide-react";
import { DatePickerWithRange } from "@/components/ui/date-picker-with-range";
import { Button } from "@/components/ui/button";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Download,
  UserX,
  DollarSign,
  Package,
  XCircle,
  Search,
  X,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { serviceMetrics } from "@/lib/finance-metrics";
import { toNumber } from "@/lib/money";
import { displayServiceFolio } from "@/lib/service-folio";
import { serviceAbilities } from "@/lib/service-permissions";
import { usePermissions } from "@/hooks/usePermissions";
import { exportToCsv } from "@/lib/services/export.service";
import {
  HISTORY_SEARCH_MAX_RESULTS,
  MIN_HISTORY_SEARCH_LENGTH,
  historyPresetRange,
  historyQueryBounds,
  searchServicesByFolioOrPlate,
  type HistoryPreset,
} from "@/lib/services/service-search.service";
import { formatMx, parseAnyDate } from "@/lib/date-mx";
import { HistorySummary } from "../shared/history-summary";
import type { ServiceRecord, Vehicle, User } from "@/types";
import { useTableManager } from "@/hooks/useTableManager";
import { ServiceListCard } from "../cards/service-list-card";
import { serviceService } from "@/lib/services";

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 400;
const HISTORY_STATUSES = new Set(["Entregado", "Cancelado"]);
const NO_SERVICES: ServiceRecord[] = [];
const SEARCH_KEYS = [
  "id",
  "folio",
  "vehicleIdentifier",
  "customerName",
  "serviceItems.name",
  "technicianName",
  "serviceAdvisorName",
];

type DateField = "serviceDate" | "deliveryDateTime";

const PRESETS: { id: HistoryPreset; label: string }[] = [
  { id: "today", label: "Hoy" },
  { id: "week", label: "Esta semana" },
  { id: "month", label: "Este mes" },
  { id: "lastMonth", label: "Mes pasado" },
];

const historyKey = (field: DateField, startIso: string, endIso: string) => `${field}|${startIso}|${endIso}`;

/** Entregada sin cobrar completo: lo pagado sin contar Crédito no llega al total (SRV-23). */
function isUncollected(s: ServiceRecord): boolean {
  if (s.status !== "Entregado") return false;
  const collected = (s.payments ?? []).reduce(
    (sum, p) => (p.method === "Crédito" ? sum : sum + toNumber(p.amount)),
    0
  );
  return collected < serviceMetrics(s).revenue - 0.01;
}

type QuickFilter = "sin-tecnico" | "sin-cobrar" | "sin-insumos" | "cancelados";

const QUICK_FILTERS: {
  id: QuickFilter;
  label: string;
  icon: React.ElementType;
}[] = [
  { id: "sin-tecnico", label: "Sin Técnico", icon: UserX },
  { id: "sin-cobrar", label: "Sin Cobrar", icon: DollarSign },
  { id: "sin-insumos", label: "Sin Insumos", icon: Package },
  { id: "cancelados", label: "Cancelados", icon: XCircle },
];

function passesQuickFilters(s: ServiceRecord, filters: ReadonlySet<QuickFilter>): boolean {
  for (const f of filters) {
    if (f === "sin-tecnico" && (s.technicianId || s.technicianName)) return false;
    if (f === "sin-cobrar" && !isUncollected(s)) return false;
    if (f === "sin-insumos") {
      const hasIns = s.serviceItems?.some(
        (i) => Array.isArray(i.suppliesUsed) && i.suppliesUsed.length > 0
      );
      if (hasIns) return false;
    }
    if (f === "cancelados" && s.status !== "Cancelado") return false;
  }
  return true;
}

interface HistorySearchState {
  term: string;
  services: ServiceRecord[];
  truncated: boolean;
  failed: boolean;
}

interface HistoryListProps {
  vehicles: Vehicle[];
  personnel: User[];
  currentUser: User | null;
  onView: (service: ServiceRecord) => void;
  onShowTicket: (service: ServiceRecord) => void;
}

export function HistoryList({
  vehicles,
  personnel,
  currentUser,
  onView,
  onShowTicket,
}: HistoryListProps) {
  const router = useRouter();
  const { toast } = useToast();
  const showProfit = serviceAbilities(usePermissions(), currentUser?.role).viewProfits;
  const [activeQuickFilters, setActiveQuickFilters] = useState<Set<QuickFilter>>(new Set());
  const [remote, setRemote] = useState<{ key: string; services: ServiceRecord[] } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [listenAttempt, setListenAttempt] = useState(0);
  const [historySearch, setHistorySearch] = useState<HistorySearchState | null>(null);
  // Por fecha de entrega: así cuadra con Finanzas y con el día real del cobro (SRV-22).
  const [dateField, setDateField] = useState<DateField>("deliveryDateTime");

  const initialRange = useMemo(() => historyPresetRange("week"), []);

  const tm = useTableManager<ServiceRecord>({
    initialData: remote?.services ?? NO_SERVICES,
    searchKeys: SEARCH_KEYS,
    // Sin dateFilterKey: el rango ya lo aplica la consulta de Firestore.
    initialSortOption: "folio_desc",
    itemsPerPage: PAGE_SIZE,
    initialDateRange: initialRange,
    minSearchLength: MIN_HISTORY_SEARCH_LENGTH,
  });

  // SRV-30: el día que pinta el selector es un día de CDMX, sin importar la zona del navegador.
  const bounds = historyQueryBounds(tm.dateRange);
  const startIso = bounds?.startIso ?? null;
  const endIso = bounds?.endIso ?? null;
  const queryKey = startIso && endIso ? historyKey(dateField, startIso, endIso) : null;

  useEffect(() => {
    if (!startIso || !endIso) return;
    const key = historyKey(dateField, startIso, endIso);
    return serviceService.onHistoricalServicesUpdate(
      startIso,
      endIso,
      (data) => {
        setRemote({ key, services: data });
        setFailedKey((k) => (k === key ? null : k));
      },
      dateField,
      // SRV-29: lo ya cargado de este rango se queda; lo de otro rango no se presenta como si fuera de este.
      () => {
        setFailedKey(key);
        setRemote((r) => (r && r.key !== key ? null : r));
      }
    );
  }, [startIso, endIso, dateField, listenAttempt]);

  const listenFailed = queryKey !== null && failedKey === queryKey;
  const hasRangeData = queryKey !== null && remote?.key === queryKey;
  const isLoadingHistory = queryKey !== null && !hasRangeData && !listenFailed;

  const retryHistory = useCallback(() => {
    setFailedKey(null);
    setListenAttempt((n) => n + 1);
  }, []);

  // SRV-36: folio y placa se buscan en toda la historia; sin consulta por tecla (debounce) y sin pisar con una
  // respuesta vieja (cancelled).
  const searchTerm = tm.searchTerm.trim();
  const searchActive = searchTerm.length >= MIN_HISTORY_SEARCH_LENGTH;

  useEffect(() => {
    if (searchTerm.length < MIN_HISTORY_SEARCH_LENGTH) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchServicesByFolioOrPlate(searchTerm)
        .then(({ services, truncated }) => {
          if (!cancelled) setHistorySearch({ term: searchTerm, services, truncated, failed: false });
        })
        .catch((error) => {
          console.error("Error al buscar en todo el historial:", error);
          if (!cancelled) setHistorySearch({ term: searchTerm, services: [], truncated: false, failed: true });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchTerm]);

  const currentSearch = searchActive && historySearch?.term === searchTerm ? historySearch : null;
  const isSearchingHistory = searchActive && !currentSearch;

  // Apply quick filters to the full filtered data, then paginate manually
  const quickFilteredData = useMemo(() => {
    if (activeQuickFilters.size === 0) return tm.fullFilteredData;
    return tm.fullFilteredData.filter((s) => passesQuickFilters(s, activeQuickFilters));
  }, [tm.fullFilteredData, activeQuickFilters]);

  const statusFilter: string = typeof tm.otherFilters["status"] === "string" ? tm.otherFilters["status"] : "all";

  // Lo que la búsqueda en toda la historia encontró y la lista del rango no muestra ya.
  const searchExtras = useMemo(() => {
    const extra: ServiceRecord[] = [];
    let open = 0;
    if (!currentSearch) return { extra, open };
    const shown = new Set(tm.fullFilteredData.map((s) => s.id));
    for (const s of currentSearch.services) {
      if (!s.status || !HISTORY_STATUSES.has(s.status)) {
        open += 1;
        continue;
      }
      if (shown.has(s.id)) continue;
      if (statusFilter !== "all" && s.status !== statusFilter) continue;
      if (!passesQuickFilters(s, activeQuickFilters)) continue;
      extra.push(s);
    }
    return { extra, open };
  }, [currentSearch, tm.fullFilteredData, statusFilter, activeQuickFilters]);

  const shownServices = useMemo(
    () => (searchExtras.extra.length ? [...quickFilteredData, ...searchExtras.extra] : quickFilteredData),
    [quickFilteredData, searchExtras.extra]
  );

  // Use tm pagination when no quick filters, otherwise paginate quickFilteredData
  const displayData = useMemo(() => {
    if (activeQuickFilters.size === 0) return tm.paginatedData;
    const start = (tm.currentPage - 1) * PAGE_SIZE;
    return quickFilteredData.slice(start, start + PAGE_SIZE);
  }, [activeQuickFilters, tm.paginatedData, tm.currentPage, quickFilteredData]);

  const toggleFilter = (id: QuickFilter) => {
    setActiveQuickFilters((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const setPreset = (p: HistoryPreset) => tm.onDateRangeChange(historyPresetRange(p));

  const handleExport = () => {
    if (!shownServices.length) {
      toast({ title: "Sin datos para exportar", variant: "destructive" });
      return;
    }
    const rows = shownServices.map((s) => {
      const v = vehicles.find((veh) => veh.id === s.vehicleId);
      const m = serviceMetrics(s);
      const payMethod = s.payments?.length
        ? Array.from(new Set(s.payments.map((p) => p.method))).join(" / ")
        : s.paymentMethod || "N/A";
      const delivered = parseAnyDate(s.deliveryDateTime);
      return {
        folio: displayServiceFolio(s),
        fecha: delivered ? formatMx(delivered, "dd/MM/yyyy HH:mm") : "",
        cliente: s.customerName || "N/A",
        telefono: s.customerPhone || "N/A",
        vehiculo: s.vehicleIdentifier || "N/A",
        placas: v?.licensePlate || "N/A",
        trabajos: s.serviceItems.map((i) => i.name).join("; "),
        metodo_pago: payMethod,
        total_cliente: m.revenue,
        costo_insumos: m.cost,
        comision_banco: m.commission,
        utilidad_sin_iva: m.profit,
        asesor: s.serviceAdvisorName || "N/A",
        tecnico: s.technicianName || "N/A",
        estatus: s.status,
        notas: s.notes || "",
      };
    });
    exportToCsv({
      data: rows,
      headers: [
        { key: "folio", label: "Folio" },
        { key: "fecha", label: "Fecha Entrega" },
        { key: "cliente", label: "Cliente" },
        { key: "telefono", label: "Teléfono" },
        { key: "vehiculo", label: "Vehículo" },
        { key: "placas", label: "Placas" },
        { key: "trabajos", label: "Trabajos" },
        { key: "metodo_pago", label: "Método de Pago" },
        { key: "total_cliente", label: "Total Cobrado" },
        ...(showProfit
          ? [
              { key: "costo_insumos", label: "Costo Insumos" },
              { key: "comision_banco", label: "Comisión Bancaria" },
              { key: "utilidad_sin_iva", label: "Utilidad (sin IVA)" },
            ]
          : []),
        { key: "asesor", label: "Asesor" },
        { key: "tecnico", label: "Técnico" },
        { key: "estatus", label: "Estatus" },
        { key: "notas", label: "Notas" },
      ],
      fileName: "historial_servicios",
    });
  };

  const handleEdit = useCallback(
    (id: string) => router.push(`/servicios/${id}`),
    [router]
  );

  const renderCard = (r: ServiceRecord) => (
    <ServiceListCard
      key={r.id}
      service={r}
      vehicle={vehicles.find((v) => v.id === r.vehicleId)}
      personnel={personnel}
      currentUser={currentUser}
      onEdit={() => handleEdit(r.id)}
      onView={() => onView(r)}
      onShowTicket={() => onShowTicket(r)}
    />
  );

  // Effective counts for pagination display
  const effectiveTotal = activeQuickFilters.size > 0 ? quickFilteredData.length : tm.totalItems;
  const effectiveTotalPages = Math.ceil(effectiveTotal / PAGE_SIZE);
  const extraCount = searchExtras.extra.length;
  const showExtras = extraCount > 0 && tm.currentPage === 1;

  return (
    <div className="space-y-4">
      {/* Summary Cards — lo que se muestra: el rango filtrado y, con búsqueda, lo encontrado en toda la historia */}
      <HistorySummary filteredServices={shownServices} showProfit={showProfit} />

      {/* ═══ LINE 1: Date range picker, date field selector, preset buttons, export button ═══ */}
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <DatePickerWithRange date={tm.dateRange} onDateChange={tm.onDateRangeChange} />
        <Select value={dateField} onValueChange={(v) => setDateField(v as DateField)}>
          <SelectTrigger className="w-full shrink-0 justify-start gap-2 sm:w-[200px] [&>span]:flex-1 [&>span]:text-left">
            <CalendarDays className="h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="serviceDate">Fecha de Recepción</SelectItem>
            <SelectItem value="deliveryDateTime">Fecha de Entrega</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map(({ id, label }) => (
            <Button
              key={id}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPreset(id)}
              className="h-touch whitespace-nowrap text-xs sm:h-control"
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="sm:ml-auto">
          <Button type="button" onClick={handleExport} variant="outline" className="w-full sm:w-auto">
            <Download className="mr-2 h-4 w-4" aria-hidden />
            Exportar
          </Button>
        </div>
      </div>

      {/* ═══ LINE 2: Search, Status filter, Sort/Folio, Quick filter buttons ═══ */}
      <div className="flex flex-col items-stretch gap-2 lg:flex-row lg:items-center">
        {/* Search — takes remaining width */}
        <Input
          aria-label="Buscar en el historial"
          placeholder="Buscar por folio, placa, nombre, vehículo…"
          value={tm.searchTerm}
          onChange={(e) => tm.onSearchTermChange(e.target.value)}
          containerClassName="w-full min-w-0 lg:flex-1"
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

        {/* Status selector */}
        <Select
          value={statusFilter}
          onValueChange={(v) => tm.setOtherFilters({ ...tm.otherFilters, status: v })}
        >
          <SelectTrigger className="w-full shrink-0 lg:w-[160px]">
            <SelectValue placeholder="Estado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            <SelectItem value="Entregado">Entregado</SelectItem>
            <SelectItem value="Cancelado">Cancelado</SelectItem>
          </SelectContent>
        </Select>

        {/* Sort selector */}
        <Select value={tm.sortOption} onValueChange={tm.onSortOptionChange}>
          <SelectTrigger className="w-full shrink-0 lg:w-[180px]">
            <SelectValue placeholder="Ordenar por..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="folio_desc">Folio (Reciente)</SelectItem>
            <SelectItem value="folio_asc">Folio (Antiguo)</SelectItem>
            <SelectItem value="deliveryDateTime_desc">Fecha (Reciente)</SelectItem>
            <SelectItem value="deliveryDateTime_asc">Fecha (Antiguo)</SelectItem>
            <SelectItem value="totalCost_desc">Costo (Mayor)</SelectItem>
            <SelectItem value="totalCost_asc">Costo (Menor)</SelectItem>
          </SelectContent>
        </Select>

        {/* Quick filter buttons — aligned left, same height as search */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {QUICK_FILTERS.map(({ id, label, icon: Ico }) => {
            const isActive = activeQuickFilters.has(id);
            return (
              <Button
                key={id}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={isActive}
                onClick={() => toggleFilter(id)}
                className={cn(
                  "h-touch gap-1.5 text-xs sm:h-control",
                  isActive &&
                    "border-primary bg-primary text-primary-foreground hover:bg-primary/85 hover:text-primary-foreground"
                )}
              >
                <Ico className="h-3.5 w-3.5" aria-hidden />
                {label}
                {isActive && <X className="ml-0.5 h-3 w-3" aria-hidden />}
              </Button>
            );
          })}
          {activeQuickFilters.size > 0 && (
            <button
              type="button"
              onClick={() => setActiveQuickFilters(new Set())}
              className="inline-flex min-h-touch items-center rounded-sm px-1.5 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:min-h-control"
            >
              Limpiar
            </button>
          )}
        </div>
      </div>

      {searchActive && (
        <div className="space-y-1 rounded-lg border border-info/25 bg-info-soft px-4 py-3 text-xs text-info" role="status" aria-live="polite">
          <p>
            <span className="font-semibold">Folio y placa</span> se buscan en toda la historia; nombre,
            vehículo, trabajos, técnico y asesor, solo en el rango de fechas elegido.
          </p>
          {isSearchingHistory && (
            <p className="flex items-center gap-1.5">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Buscando en toda la historia…
            </p>
          )}
          {currentSearch?.failed && (
            <p className="flex items-start gap-1.5 font-medium text-warning">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
              No se pudo buscar en toda la historia; solo se muestra lo del rango de fechas.
            </p>
          )}
          {currentSearch?.truncated && (
            <p>
              Hay más coincidencias por folio o placa: se muestran las {HISTORY_SEARCH_MAX_RESULTS} más recientes.
              Escribe la placa o el folio completos para acotar.
            </p>
          )}
          {searchExtras.open > 0 && (
            <p>
              {searchExtras.open === 1
                ? "1 orden abierta coincide; está en Activos o Cotizaciones."
                : `${searchExtras.open} órdenes abiertas coinciden; están en Activos o Cotizaciones.`}
            </p>
          )}
        </div>
      )}

      {listenFailed && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
          role="status"
        >
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              {hasRangeData
                ? "No se pudo actualizar el historial; se muestran los últimos datos cargados."
                : "No se pudo cargar el historial de este rango de fechas."}
            </span>
          </span>
          <Button type="button" size="sm" variant="outline" onClick={retryHistory}>
            Reintentar
          </Button>
        </div>
      )}

      {showExtras && (
        <section aria-labelledby="history-search-extras" className="space-y-3">
          <h2 id="history-search-extras" className="type-eyebrow">
            Encontradas por folio o placa en toda la historia ({extraCount})
          </h2>
          {searchExtras.extra.map(renderCard)}
        </section>
      )}

      {/* Pagination Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="type-eyebrow tabular-nums">
          {tm.isSearchActive
            ? `${effectiveTotal} en el rango de fechas${extraCount ? ` · ${extraCount} más en toda la historia` : ""}`
            : `Mostrando ${displayData.length > 0 ? (tm.currentPage - 1) * PAGE_SIZE + 1 : 0} a ${Math.min(tm.currentPage * PAGE_SIZE, effectiveTotal)} de ${effectiveTotal} resultados`}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={tm.goToPreviousPage}
            disabled={!tm.canGoPrevious}
            className="h-touch sm:h-9"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden /> Anterior
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={tm.goToNextPage}
            disabled={tm.currentPage >= effectiveTotalPages}
            className="h-touch sm:h-9"
          >
            Siguiente <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>

      {/* List */}
      <div className="relative min-h-[400px]">
        {isLoadingHistory && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-lg border bg-background/70 backdrop-blur-xs" role="status">
            <Loader2 className="mb-3 h-8 w-8 animate-spin text-primary" aria-hidden />
            <span className="text-muted-foreground font-medium">Cargando historial...</span>
          </div>
        )}
        <div className="space-y-3">
          {displayData.length > 0 ? (
            displayData.map(renderCard)
          ) : showExtras ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Ninguna coincidencia en el rango de fechas.
            </p>
          ) : (
            !isLoadingHistory && !(listenFailed && !hasRangeData) && (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border-strong py-20 text-center">
                <FileText className="mb-3 h-10 w-10 text-subtle-foreground" aria-hidden />
                <p className="text-lg font-semibold text-foreground">Sin resultados</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Ajusta los filtros o el rango de fechas.
                </p>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
