// Qué órdenes suman al tablero y en qué mes, con el mismo criterio que los reportes del cliente
// (buildMovementRows de src/lib/finance-reports.ts): la orden entregada por su fecha de entrega y el anticipo retenido
// de una cancelada (D31) por su fecha de cancelación. Puro (solo importa ./shared): lo usa dashboard.ts y lo prueba
// tests/unit/dashboard-finance.test.ts sin Firestore.
import {
  isDeliveredService,
  retainedDepositMetrics,
  retainedDepositOf,
  serviceMetrics,
  type CostLookup,
  type DocMetrics,
} from './shared/finance-metrics';
import { serviceLineOf, type ServiceLine } from './shared/bodywork';

export type Row = Record<string, unknown> & { id: string };

/** Une listas de documentos de la misma colección sin repetir id (la última gana: es la misma orden). */
export function mergeById(...lists: ReadonlyArray<readonly Row[]>): Row[] {
  const byId = new Map<string, Row>();
  for (const list of lists) for (const row of list) byId.set(row.id, row);
  return [...byId.values()];
}

export interface ServiceRevenue {
  monthKey: string;
  line: ServiceLine;
  metrics: DocMetrics;
  /** Anticipo retenido de una orden cancelada; si no, es una orden entregada. */
  retainedDeposit: boolean;
  service: Row;
}

/**
 * Una entrada por orden que cuenta: entregada (por `deliveryDateTime`) o cancelada con anticipo retenido (por
 * `cancellationTimestamp`). Son excluyentes por estado, y las órdenes repetidas entre las dos consultas se cuentan una
 * vez. `monthOf` decide el mes en CDMX; sin mes válido la orden no cuenta.
 */
export function serviceRevenueEntries(
  services: readonly Row[],
  costs: CostLookup,
  monthOf: (value: unknown) => string | null,
): ServiceRevenue[] {
  const entries: ServiceRevenue[] = [];
  for (const s of mergeById(services)) {
    const line = serviceLineOf({ serviceLine: s.serviceLine });
    if (isDeliveredService(s)) {
      const monthKey = monthOf(s.deliveryDateTime);
      if (monthKey) entries.push({ monthKey, line, metrics: serviceMetrics(s, costs), retainedDeposit: false, service: s });
    } else if (retainedDepositOf(s) > 0) {
      const monthKey = monthOf(s.cancellationTimestamp);
      if (monthKey) entries.push({ monthKey, line, metrics: retainedDepositMetrics(s), retainedDeposit: true, service: s });
    }
  }
  return entries;
}
