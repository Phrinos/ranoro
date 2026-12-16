// src/app/(app)/dashboard/components/DashboardCharts.tsx
"use client";

import React from 'react';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { DashboardStats, OperationalMonth, RevenueLine } from '@/lib/services';
import { formatCurrency } from '@/lib/utils';
import { useWorkshopConfig } from '@/lib/workshop/use-workshop-config';

// Series con los tokens chart-1..5 del sistema de diseño (contraste ≥ 3:1 sobre la tarjeta, medido en el Corte 5).
// Sin animación: recharts la corre en JS e ignora prefers-reduced-motion; un tablero de cifras no la necesita.
const CHART = (n: 1 | 2 | 3 | 4 | 5) => `hsl(var(--chart-${n}))`;
const SERIES = [CHART(1), CHART(2), CHART(3), CHART(4), CHART(5)];
const GRID = 'hsl(var(--border))';
const TICK = { fontSize: 12, fill: 'hsl(var(--muted-foreground))' };
const TOOLTIP = {
  contentStyle: {
    background: 'hsl(var(--popover))',
    border: '1px solid hsl(var(--border))',
    borderRadius: 8,
    color: 'hsl(var(--popover-foreground))',
    fontSize: 13,
  },
  cursor: { fill: 'hsl(var(--muted))' },
};
const LEGEND = { wrapperStyle: { fontSize: 12, color: 'hsl(var(--muted-foreground))' } };

const compactMXN = (value: number) =>
  new Intl.NumberFormat('es-MX', { notation: 'compact', compactDisplay: 'short', style: 'currency', currency: 'MXN' }).format(value);
const moneyTooltip = (value: unknown) => formatCurrency(Number(value ?? 0));

function ChartCard({ title, description, note, empty, children, className }: {
  title: string;
  description: string;
  note?: string;
  empty: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {empty ? (
          <p className="flex h-[200px] items-center justify-center rounded-md border border-dashed border-border-strong px-4 text-center text-sm text-muted-foreground">
            Aún no hay datos. Se llenan con el siguiente cálculo de las gráficas (cada día a las 00:05).
          </p>
        ) : (
          children
        )}
        {note && !empty ? <p className="mt-2 text-xs text-subtle-foreground">{note}</p> : null}
      </CardContent>
    </Card>
  );
}

const FINANCIAL_SERIES = [
  { key: 'ingresos', name: 'Ingresos (con IVA)', color: CHART(1), width: 2 },
  { key: 'costoInsumos', name: 'Costo de insumos', color: CHART(3), width: 2 },
  { key: 'gananciaBruta', name: 'Ganancia bruta (sin IVA)', color: CHART(4), width: 2 },
  { key: 'gastosFijos', name: 'Gastos fijos y nómina', color: CHART(5), width: 2 },
  { key: 'utilidadNeta', name: 'Utilidad neta (sin IVA)', color: CHART(2), width: 3 },
] as const;

const LINE_SERIES: ReadonlyArray<{ key: RevenueLine; color: string }> = [
  { key: 'bodywork', color: CHART(1) },
  { key: 'mechanical', color: CHART(4) },
  { key: 'pos', color: CHART(3) },
];

const PANELS_SHOWN = 8;

export const DashboardCharts = React.memo(function DashboardCharts({ stats, loading }: { stats: DashboardStats; loading: boolean }) {
  const financial = stats.financialData;
  const byMonth = stats.serviceLineData?.byMonth ?? [];
  const lineNames = new Map((stats.serviceLineData?.totals ?? []).map((t) => [t.line, t.name]));
  const linesShown = LINE_SERIES.filter((l) => byMonth.some((m) => Number(m[l.key] ?? 0) > 0));
  const { config } = useWorkshopConfig();
  // D13: con la mecánica apagada no se nombra, salvo que el periodo traiga cobros históricos de esa línea.
  const showMechanical = config.features.mecanica || linesShown.some((l) => l.key === 'mechanical');
  const linesDescription = showMechanical
    ? 'Cobrado con IVA por mes: enderezado y pintura, mecánica y punto de venta.'
    : 'Cobrado con IVA por mes: enderezado y pintura y punto de venta.';
  const panels = [...(stats.panelData ?? [])].sort((a, b) => b.count - a.count || b.revenue - a.revenue).slice(0, PANELS_SHOWN);
  const volume: OperationalMonth[] = stats.operationalData.lineData;
  const volumeKeys = volume.length > 0 ? Object.keys(volume[0]).filter((key) => key !== 'name') : [];

  if (loading) {
    return (
      <section aria-label="Gráficas" className="rounded-lg border bg-card p-10 text-center text-sm text-muted-foreground" aria-live="polite">
        Cargando gráficas…
      </section>
    );
  }

  return (
    <section aria-labelledby="graficas-titulo" className="space-y-4">
      <div>
        <h2 id="graficas-titulo" className="text-2xl font-bold tracking-tight">Últimos 3 meses</h2>
        <p className="text-sm text-muted-foreground">Se recalculan solas cada día a las 00:05 (hora del centro).</p>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          className="lg:col-span-2"
          title="Rendimiento del taller"
          description="Ingresos, costos y utilidad por mes."
          note="La ganancia y la utilidad van sin el IVA trasladado (16 %)."
          empty={financial.length === 0}
        >
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={financial} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
              <XAxis dataKey="name" tick={TICK} stroke={GRID} />
              <YAxis tickFormatter={compactMXN} width={80} tick={TICK} stroke={GRID} />
              <Tooltip formatter={moneyTooltip} {...TOOLTIP} />
              <Legend {...LEGEND} />
              {FINANCIAL_SERIES.map((s) => (
                <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={s.width} dot={{ r: 3 }} isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Ingresos por línea" description={linesDescription} empty={linesShown.length === 0}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={byMonth} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={TICK} stroke={GRID} />
              <YAxis tickFormatter={compactMXN} width={80} tick={TICK} stroke={GRID} />
              <Tooltip formatter={moneyTooltip} {...TOOLTIP} />
              <Legend {...LEGEND} />
              {linesShown.map((l) => (
                <Bar key={l.key} dataKey={l.key} name={lineNames.get(l.key) ?? l.key} stackId="lineas" fill={l.color} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Piezas más trabajadas" description="Piezas de las órdenes entregadas en los últimos 3 meses." empty={panels.length === 0}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={panels} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid stroke={GRID} strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={TICK} stroke={GRID} />
              <YAxis type="category" dataKey="name" width={170} tick={TICK} stroke={GRID} />
              <Tooltip
                {...TOOLTIP}
                formatter={(value: unknown, _name: unknown, item: { payload?: { revenue?: number } }) => [
                  `${Number(value ?? 0)} · ${formatCurrency(item.payload?.revenue ?? 0)}`,
                  'Piezas · cobrado',
                ]}
              />
              <Bar dataKey="count" name="Piezas" fill={CHART(1)} radius={[0, 4, 4, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          className="lg:col-span-2"
          title="Órdenes y ventas por mes"
          description="Órdenes entregadas por tipo de servicio y ventas del punto de venta."
          empty={volumeKeys.length === 0}
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={volume} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={TICK} stroke={GRID} />
              <YAxis allowDecimals={false} tick={TICK} stroke={GRID} />
              <Tooltip {...TOOLTIP} />
              <Legend {...LEGEND} />
              {volumeKeys.map((key, index) => (
                <Bar key={key} dataKey={key} name={key} fill={SERIES[index % SERIES.length]} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </section>
  );
});

DashboardCharts.displayName = 'DashboardCharts';
