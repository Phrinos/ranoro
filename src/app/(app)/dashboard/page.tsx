// src/app/(app)/dashboard/page.tsx
"use client";

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarCheck, Layers, Package, Plus, Receipt, RefreshCw, Wallet } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { StatCard } from '@/components/finance/figures';
import { RequirePermission } from '@/components/auth/RequirePermission';
import { useToast } from '@/hooks/use-toast';
import { useAuthContext } from '@/lib/contexts/auth-context';
import { serviceService, inventoryService, dashboardService, EMPTY_DASHBOARD_STATS, type DashboardStats } from '@/lib/services';
import { isActiveOnDay } from '@/lib/services/service-search.service';
import { buildMovementRows } from '@/lib/finance-reports';
import { incomeFromRows, onTimeDeliveries, workshopKpis } from '@/lib/dashboard-metrics';
import { formatDayKey, formatMonthKey, mxDayKey, mxDayRange, mxMonthKey, mxMonthRange } from '@/lib/date-mx';
import { useWorkshopConfig } from '@/lib/workshop/use-workshop-config';
import { cn, formatCurrency } from '@/lib/utils';
import type { InventoryItem, ServiceRecord } from '@/types';
import { inventoryCostsFrom } from '@/lib/services/finance.service';
import { combineMeta, useInventoryDocs, useRangeDocs, useReportServices } from '../administracion/hooks/use-finance-data';
import { DashboardCharts } from './components/DashboardCharts';
import { PromisesPanel, StagePanel } from './components/workshop-panels';

const isPermissionDenied = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === 'permission-denied';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Las escuchas en vivo del tablero que no son por rango; el tablero sale del skeleton cuando todas respondieron, con datos
// o con error: ninguna escucha que falle (p. ej. un permission-denied) puede dejarlo cargando para siempre.
const LIVE_SOURCES = ['active', 'stats', 'inventory'] as const;
type LiveSource = (typeof LIVE_SOURCES)[number];

function DashboardContent() {
  const { currentUser } = useAuthContext();
  const { toast } = useToast();
  const { config } = useWorkshopConfig();
  const isSuperAdmin = currentUser?.role === 'Superadministrador';

  const [activeServices, setActiveServices] = useState<ServiceRecord[]>([]);
  const [allInventory, setAllInventory] = useState<InventoryItem[]>([]);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_DASHBOARD_STATS);
  const [loadedSources, setLoadedSources] = useState<ReadonlySet<LiveSource>>(() => new Set());
  const [failedSources, setFailedSources] = useState<ReadonlySet<LiveSource>>(() => new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    const markLoaded = (source: LiveSource) =>
      setLoadedSources((prev) => (prev.has(source) ? prev : new Set(prev).add(source)));
    const markFailed = (source: LiveSource) => (error: unknown) => {
      console.warn(`Tablero: no se pudo leer «${source}»`, error);
      setFailedSources((prev) => (prev.has(source) ? prev : new Set(prev).add(source)));
      markLoaded(source);
    };
    const unsubs = [
      serviceService.onActiveServicesUpdate((data) => { setActiveServices(data); markLoaded('active'); }, markFailed('active')),
      dashboardService.onDashboardStatsUpdate((data) => { setStats(data); markLoaded('stats'); }, markFailed('stats')),
      inventoryService.onItemsUpdate((data) => { setAllInventory(data); markLoaded('inventory'); }, markFailed('inventory')),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  // Ingresos del día y entregas del mes con las mismas consultas por rango y la misma definición que Caja.
  const todayKey = mxDayKey();
  const monthKey = mxMonthKey();
  const todayRange = useMemo(() => mxDayRange(todayKey), [todayKey]);
  const monthRange = useMemo(() => mxMonthRange(monthKey), [monthKey]);
  const todayServices = useReportServices(todayRange);
  const todaySales = useRangeDocs('sales', todayRange);
  const monthDelivered = useRangeDocs('serviceRecords', monthRange);
  // Costos de todo el inventario, archivados incluidos, como Caja › Movimientos: la utilidad del día sale igual.
  const inventoryDocs = useInventoryDocs();

  // Las ventas solo las leen Superadmin y Asesor (firestore.rules): para otro rol no aplican, no es una falla.
  const salesMeta = todaySales.meta.error && isPermissionDenied(todaySales.meta.error) ? { ...todaySales.meta, error: null } : todaySales.meta;
  const rangeMeta = combineMeta(todayServices.meta, salesMeta, monthDelivered.meta, inventoryDocs.meta);
  const isLoading = loadedSources.size < LIVE_SOURCES.length || !rangeMeta.loaded;
  const hasFailures = failedSources.size > 0 || rangeMeta.error !== null;

  const income = useMemo(() => {
    const rows = buildMovementRows(
      { services: todayServices.docs, sales: salesMeta.error === null ? todaySales.docs : [], purchases: [], cash: [] },
      todayRange,
      inventoryCostsFrom(inventoryDocs.items),
    );
    return incomeFromRows(rows);
  }, [todayServices.docs, todaySales.docs, salesMeta.error, todayRange, inventoryDocs.items]);

  const workshop = useMemo(
    () => workshopKpis(activeServices, new Date(), { closures: config.closedDates }),
    [activeServices, config.closedDates],
  );
  const onTime = useMemo(() => onTimeDeliveries(monthDelivered.docs), [monthDelivered.docs]);
  const activeToday = useMemo(() => activeServices.filter((s) => isActiveOnDay(s, todayKey)).length, [activeServices, todayKey]);
  const lowStock = useMemo(
    () => allInventory.filter((i) => !i.isService && (i.quantity || 0) <= (i.lowStockThreshold || 0)).length,
    [allInventory],
  );

  const firstName = currentUser?.name?.trim().split(/\s+/)[0] ?? null;
  const monthLabel = formatMonthKey(monthKey, 'MMMM').replace(/^./, (c) => c.toUpperCase());

  const handleGenerateStats = async () => {
    if (!isSuperAdmin) {
      toast({ title: 'Sin permiso', description: 'Solo el Superadministrador puede recalcular las gráficas.', variant: 'destructive' });
      return;
    }
    try {
      setIsRefreshing(true);
      toast({ title: 'Recalculando gráficas…', description: 'Tarda unos segundos.' });
      await dashboardService.forceGenerateDashboardStats();
      toast({ title: 'Gráficas recalculadas', variant: 'success' });
    } catch (e) {
      toast({ title: 'No se pudieron recalcular', description: e instanceof Error ? e.message : 'Falló el servidor.', variant: 'destructive' });
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="type-eyebrow">{formatDayKey(todayKey, "EEEE d 'de' MMMM")}</p>
          <h1 className="type-display mt-2 text-3xl md:text-4xl">Tablero</h1>
          <p className="mt-1 text-muted-foreground">
            {firstName ? `Hola, ${firstName}. ` : ''}Así va el taller hoy.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/servicios/nuevo"><Plus className="mr-2 h-4 w-4" aria-hidden /> Nueva orden</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/punto-de-venta/nueva-venta"><Receipt className="mr-2 h-4 w-4" aria-hidden /> Punto de venta</Link>
          </Button>
          {isSuperAdmin && (
            <Button variant="outline" onClick={handleGenerateStats} disabled={isRefreshing} title="Las gráficas se recalculan solas cada día a las 00:05">
              <RefreshCw className={cn('mr-2 h-4 w-4', isRefreshing && 'animate-spin')} aria-hidden />
              Recalcular gráficas
            </Button>
          )}
        </div>
      </header>

      {hasFailures && (
        <Alert variant="warning" role="status">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertDescription>
            Algunos datos del tablero no se pudieron cargar. Recarga la página; si sigue igual, revisa tu conexión o tus permisos.
          </AlertDescription>
        </Alert>
      )}

      <section aria-label="Indicadores del día" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Ingresos del día · con IVA"
          icon={Wallet}
          loading={isLoading}
          value={formatCurrency(income.revenue)}
          caption={<>Utilidad sin IVA: <span className="font-semibold text-foreground tabular-nums">{formatCurrency(income.profit)}</span></>}
          footer={
            <div className="space-y-1 text-muted-foreground">
              <p className="flex justify-between gap-2"><span>Órdenes entregadas ({income.serviceCount})</span><span className="tabular-nums">{formatCurrency(income.services)}</span></p>
              {income.retainedCount > 0 && (
                <p className="flex justify-between gap-2"><span>Anticipos retenidos ({income.retainedCount})</span><span className="tabular-nums">{formatCurrency(income.retainedDeposits)}</span></p>
              )}
              <p className="flex justify-between gap-2"><span>Ventas ({income.saleCount})</span><span className="tabular-nums">{formatCurrency(income.sales)}</span></p>
            </div>
          }
        />
        <StatCard
          label="Piezas en proceso"
          icon={Layers}
          loading={isLoading}
          value={workshop.piecesInProcess}
          caption={workshop.vehiclesInShop > 0 ? `En ${plural(workshop.vehiclesInShop, 'vehículo', 'vehículos')} de carrocería en el taller` : 'Ningún vehículo de carrocería dentro del taller'}
          footer={
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span title="Con anticipo, esperando pintura, piezas o la cita de ingreso">Por ingresar: <span className="font-semibold text-foreground">{workshop.awaitingIntake}</span></span>
              <Link href="/servicios" className="font-semibold text-foreground underline-offset-4 hover:underline">Órdenes →</Link>
            </div>
          }
        />
        <StatCard
          label="Entregas a tiempo"
          icon={CalendarCheck}
          loading={isLoading}
          value={onTime.rate === null ? '—' : `${onTime.rate} %`}
          caption={
            onTime.delivered > 0
              ? `${monthLabel}: ${onTime.onTime} de ${plural(onTime.delivered, 'entrega', 'entregas')} en la fecha compromiso`
              : `${monthLabel}: sin entregas con fecha compromiso`
          }
          footer={
            workshop.latePromises > 0 ? (
              <p className="flex items-center gap-1.5 font-semibold text-warning">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                {plural(workshop.latePromises, 'orden atrasada', 'órdenes atrasadas')} de carrocería
              </p>
            ) : (
              <p className="text-muted-foreground">Ninguna orden de carrocería va atrasada.</p>
            )
          }
        />
        <StatCard
          label="Órdenes del día"
          icon={Package}
          loading={isLoading}
          value={activeToday}
          caption="En taller, con cita hoy y autorizadas"
          footer={
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span className={cn(lowStock > 0 && 'font-semibold text-warning')}>
                Stock bajo: {plural(lowStock, 'artículo', 'artículos')}
              </span>
              <Link href="/punto-de-venta?tab=inventario" className="font-semibold text-foreground underline-offset-4 hover:underline">Surtir →</Link>
            </div>
          }
        />
      </section>

      <section aria-label="Taller" className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <StagePanel stages={workshop.byStage} vehicles={workshop.vehiclesInShop} loading={isLoading} className="lg:col-span-3" />
        <PromisesPanel promises={workshop.promises} loading={isLoading} className="lg:col-span-2" />
      </section>

      <DashboardCharts stats={stats} loading={!loadedSources.has('stats')} />
    </div>
  );
}

// El tablero muestra cifras de dinero (FIN-07): solo con finances:view. Quien no lo tiene (el Técnico) va a su inicio.
export default function DashboardPage() {
  return (
    <RequirePermission permission="finances:view" redirectToHome>
      <DashboardContent />
    </RequirePermission>
  );
}
