// Agrupaciones del tablero por línea de servicio y por pieza (Corte 9). Puro (solo importa ./shared): lo usa
// dashboard.ts y lo prueba tests/unit/dashboard-groups.test.ts sin Firestore.
import { BODY_PANELS, SERVICE_LINE_LABELS, getBodyPanel, type BodyPanelId, type ServiceLine } from './shared/bodywork';
import { round2, toNumber } from './shared/money';

export type RevenueLine = ServiceLine | 'pos';

export const REVENUE_LINE_LABELS: Record<RevenueLine, string> = { ...SERVICE_LINE_LABELS, pos: 'Ventas POS' };

// Orden fijo: la leyenda del tablero no cambia de lugar de un día a otro.
export const REVENUE_LINES: readonly RevenueLine[] = ['bodywork', 'mechanical', 'pos'];

/** Una orden entregada o una venta del periodo: su mes (CDMX), su línea y lo cobrado con IVA (igual que `ingresos`). */
export interface RevenueEntry {
  monthKey: string;
  line: RevenueLine;
  revenue: number;
}

export interface LineRevenue {
  line: RevenueLine;
  name: string;
  revenue: number;
  count: number;
}

/** Ingreso de un mes por línea, con las líneas como llaves fijas (`bodywork`, `mechanical`, `pos`) para graficar. */
export type MonthLineRevenue = { month: string; name: string } & Record<RevenueLine, number>;

export interface ServiceLineStats {
  /** Todo el periodo del tablero (los tres meses). */
  totals: LineRevenue[];
  byMonth: MonthLineRevenue[];
}

export function serviceLineStats(
  entries: readonly RevenueEntry[],
  months: ReadonlyArray<{ key: string; name: string }>,
): ServiceLineStats {
  const zero = (): Record<RevenueLine, number> => ({ bodywork: 0, mechanical: 0, pos: 0 });
  const revenue = zero();
  const count = zero();
  const byMonth = new Map(months.map((m) => [m.key, zero()]));

  for (const entry of entries) {
    const month = byMonth.get(entry.monthKey);
    if (!month) continue;
    month[entry.line] += entry.revenue;
    revenue[entry.line] += entry.revenue;
    count[entry.line] += 1;
  }

  const rounded = (values: Record<RevenueLine, number>) =>
    Object.fromEntries(REVENUE_LINES.map((line) => [line, round2(values[line])])) as Record<RevenueLine, number>;

  return {
    totals: REVENUE_LINES.map((line) => ({ line, name: REVENUE_LINE_LABELS[line], revenue: round2(revenue[line]), count: count[line] })),
    byMonth: months.map((m) => ({ month: m.key, name: m.name, ...rounded(byMonth.get(m.key) ?? zero()) })),
  };
}

export interface PanelRevenue {
  panel: BodyPanelId;
  name: string;
  revenue: number;
  count: number;
}

const isBlank = (v: unknown) => v === null || v === undefined || v === '';

/**
 * Ingreso y número de partidas por pieza, de las partidas con `panel` de las órdenes que se le pasen (las entregadas del
 * periodo). El importe es el precio de la partida con IVA; uno vacío toma el `price` legacy. Una pieza que ya no está
 * en el catálogo cuenta como «Otra pieza».
 */
export function panelStats(services: ReadonlyArray<Record<string, unknown>>): PanelRevenue[] {
  const totals = new Map<BodyPanelId, { revenue: number; count: number }>();
  for (const service of services) {
    const items = Array.isArray(service.serviceItems) ? (service.serviceItems as unknown[]) : [];
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      if (typeof item.panel !== 'string' || item.panel.trim() === '') continue;
      const panel: BodyPanelId = getBodyPanel(item.panel)?.id ?? 'other';
      const current = totals.get(panel) ?? { revenue: 0, count: 0 };
      current.revenue += toNumber(isBlank(item.sellingPrice) ? item.price : item.sellingPrice);
      current.count += 1;
      totals.set(panel, current);
    }
  }
  const catalogOrder = (id: BodyPanelId) => BODY_PANELS.findIndex((p) => p.id === id);
  return [...totals.entries()]
    .map(([panel, t]) => ({ panel, name: getBodyPanel(panel)?.label ?? panel, revenue: round2(t.revenue), count: t.count }))
    .sort((a, b) => b.revenue - a.revenue || b.count - a.count || catalogOrder(a.panel) - catalogOrder(b.panel));
}
