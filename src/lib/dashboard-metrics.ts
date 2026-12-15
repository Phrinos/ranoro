// src/lib/dashboard-metrics.ts
// Indicadores del tablero de carrocería (Corte 17). Puro: lee las órdenes y las filas de Movimientos que ya existen;
// el dinero sale de finance-metrics por medio de buildMovementRows, la misma definición que Caja.
import { BODYWORK_STAGES, getBodyPanel, serviceLineOf, type BodyworkStageId } from './bodywork';
import { hasDeposit } from './bodywork-flow';
import { isStageId } from './bodywork-order';
import type { BusinessDayOptions } from './business-days';
import { round2 } from './money';
import { displayServiceFolio } from './service-folio';
import { promiseStatus } from './service-promise';
import type { MovementRow } from './finance-reports';

type Loose = Record<string, unknown>;

const isBodywork = (s: Loose) => serviceLineOf(s) === 'bodywork';

const promiseFields = (s: Loose) => ({
  serviceLine: s.serviceLine,
  status: s.status,
  promisedDeliveryDate: s.promisedDeliveryDate,
  deliveryDateTime: s.deliveryDateTime,
});

/** Partidas de la orden que son una pieza del catálogo de carrocería (reparada, pintada o de reemplazo). */
export function bodyPanelCount(service: Loose): number {
  const items = Array.isArray(service.serviceItems) ? (service.serviceItems as Loose[]) : [];
  return items.filter((item) => typeof item?.panel === 'string' && getBodyPanel(item.panel) !== null).length;
}

/** Etapa en la que está una orden de carrocería en el taller; sin etapa guardada, Recepción (así arranca al ingresar). */
export function currentStage(service: Loose): BodyworkStageId {
  return isStageId(service.bodyworkStage) ? service.bodyworkStage : 'reception';
}

export interface StageCount {
  id: BodyworkStageId;
  label: string;
  vehicles: number;
  pieces: number;
}

export interface PromiseItem {
  id: string;
  /** Folio para mostrar (RNR, o los últimos 6 del id en órdenes viejas). */
  folio: string;
  vehicle: string;
  promisedDeliveryDate: string;
  tone: 'on-track' | 'due-soon' | 'today' | 'late';
  label: string;
  daysLeft: number;
}

export interface WorkshopKpis {
  /** Piezas de las órdenes de carrocería que están En Taller. */
  piecesInProcess: number;
  vehiclesInShop: number;
  byStage: StageCount[];
  /** Con anticipo y antes del ingreso: Autorizado, o Agendado con la cita de ingreso. */
  awaitingIntake: number;
  /** Fechas compromiso de lo que está en el taller, de la más urgente a la más lejana. */
  promises: PromiseItem[];
  latePromises: number;
}

const vehicleText = (s: Loose): string => {
  const v = (s.vehicle ?? null) as Loose | null;
  const name = [v?.make, v?.model, v?.year].filter((x) => x !== undefined && x !== null && x !== '').join(' ');
  const plate = String(v?.licensePlate ?? s.vehiclePlate ?? s.licensePlate ?? '').trim();
  const ident = String(s.vehicleIdentifier ?? '').trim();
  return [name, plate].filter(Boolean).join(' · ') || ident || 'Vehículo';
};

/** Lo que pasa hoy en el taller de carrocería, a partir de las órdenes activas (las que ya lee el tablero). */
export function workshopKpis(
  active: readonly (Loose & { id: string })[],
  now: Date = new Date(),
  options: BusinessDayOptions = {},
): WorkshopKpis {
  const byStage = new Map<BodyworkStageId, StageCount>(
    BODYWORK_STAGES.map((st) => [st.id, { id: st.id, label: st.label, vehicles: 0, pieces: 0 }]),
  );
  let piecesInProcess = 0;
  let vehiclesInShop = 0;
  let awaitingIntake = 0;
  const promises: PromiseItem[] = [];

  for (const s of active) {
    if (!isBodywork(s)) continue;
    if (s.status === 'Autorizado' || (s.status === 'Agendado' && hasDeposit(s))) awaitingIntake++;
    if (s.status !== 'En Taller') continue;
    const pieces = bodyPanelCount(s);
    piecesInProcess += pieces;
    vehiclesInShop++;
    const stage = byStage.get(currentStage(s));
    if (stage) {
      stage.vehicles++;
      stage.pieces += pieces;
    }
    const status = promiseStatus(promiseFields(s), now, options);
    if (status && status.daysLeft !== null && status.tone !== 'delivered-on-time' && status.tone !== 'delivered-late') {
      promises.push({
        id: s.id,
        folio: displayServiceFolio(s),
        vehicle: vehicleText(s),
        promisedDeliveryDate: String(s.promisedDeliveryDate),
        tone: status.tone,
        label: status.label,
        daysLeft: status.daysLeft,
      });
    }
  }

  promises.sort((a, b) => a.promisedDeliveryDate.localeCompare(b.promisedDeliveryDate) || a.id.localeCompare(b.id));
  return {
    piecesInProcess,
    vehiclesInShop,
    byStage: [...byStage.values()],
    awaitingIntake,
    promises,
    latePromises: promises.filter((p) => p.tone === 'late').length,
  };
}

export interface OnTimeKpi {
  /** Órdenes de carrocería entregadas con fecha compromiso. */
  delivered: number;
  onTime: number;
  late: number;
  /** Porcentaje entregado a tiempo (0 a 100); null sin entregas que medir. */
  rate: number | null;
}

/**
 * Entregas a tiempo frente a la fecha compromiso, de las órdenes que se le pasen (las entregadas del periodo): a tiempo
 * si el día de entrega en CDMX no pasa del comprometido, como el contador de la lista de órdenes.
 */
export function onTimeDeliveries(delivered: readonly Loose[]): OnTimeKpi {
  let onTime = 0;
  let late = 0;
  for (const s of delivered) {
    if (!isBodywork(s) || s.status !== 'Entregado') continue;
    const tone = promiseStatus(promiseFields(s))?.tone;
    if (tone === 'delivered-on-time') onTime++;
    else if (tone === 'delivered-late') late++;
  }
  const total = onTime + late;
  return { delivered: total, onTime, late, rate: total > 0 ? Math.round((onTime / total) * 100) : null };
}

export interface IncomeKpi {
  /** Cobrado con IVA: órdenes entregadas, anticipos retenidos (D31) y ventas del periodo. */
  revenue: number;
  /** Utilidad sin IVA (D25) de esas mismas filas. */
  profit: number;
  services: number;
  serviceCount: number;
  retainedDeposits: number;
  retainedCount: number;
  sales: number;
  saleCount: number;
}

/**
 * Ingresos de documentos del periodo a partir de las filas de Movimientos (buildMovementRows): las mismas cifras que
 * Caja › Movimientos para órdenes, anticipos retenidos y ventas. Las entradas manuales de caja no son de la operación
 * y no entran.
 */
export function incomeFromRows(rows: readonly MovementRow[]): IncomeKpi {
  let services = 0, serviceCount = 0, retainedDeposits = 0, retainedCount = 0, sales = 0, saleCount = 0, profit = 0;
  for (const r of rows) {
    if (r.kind === 'Servicio' && r.retainedDeposit) { retainedDeposits += r.amount; retainedCount++; }
    else if (r.kind === 'Servicio') { services += r.amount; serviceCount++; }
    else if (r.kind === 'Venta') { sales += r.amount; saleCount++; }
    else continue;
    profit += r.profit ?? 0;
  }
  return {
    revenue: round2(services + retainedDeposits + sales),
    profit: round2(profit),
    services: round2(services),
    serviceCount,
    retainedDeposits: round2(retainedDeposits),
    retainedCount,
    sales: round2(sales),
    saleCount,
  };
}
