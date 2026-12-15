import { doc, onSnapshot } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../firebaseClient';

// Lo que escribe el cron del tablero (functions/src/dashboard.ts) en system/dashboard_stats. Los ingresos y las
// órdenes del día ya no salen de aquí: el tablero los lee por rango, con la misma definición que Caja (Corte 17).

/** Un mes de «Rendimiento del taller»: con IVA los ingresos; sin IVA la ganancia y la utilidad (D25). */
export interface FinancialMonth {
  name: string;
  ingresos?: number;
  ivaTrasladado?: number;
  costoInsumos?: number;
  comisiones?: number;
  gananciaBruta?: number;
  gastosFijos?: number;
  utilidadNeta?: number;
}

/** Conteo de órdenes por tipo de servicio y de ventas POS de un mes; `name` es el mes. */
export type OperationalMonth = { name: string } & Record<string, number | string>;

export type RevenueLine = 'bodywork' | 'mechanical' | 'pos';

export interface LineRevenue {
  line: RevenueLine;
  name: string;
  revenue: number;
  count: number;
}

export type MonthLineRevenue = { month: string; name: string } & Partial<Record<RevenueLine, number>>;

export interface PanelRevenue {
  panel: string;
  name: string;
  revenue: number;
  count: number;
}

export interface DashboardStats {
  financialData: FinancialMonth[];
  operationalData: { lineData: OperationalMonth[]; pieData: Array<{ name: string; value: number }> };
  /** Corte 9: ingresos por línea; falta hasta que el cron nuevo corre por primera vez. */
  serviceLineData?: { totals: LineRevenue[]; byMonth: MonthLineRevenue[] };
  /** Corte 9: piezas de las órdenes entregadas en el periodo. */
  panelData?: PanelRevenue[];
}

export const EMPTY_DASHBOARD_STATS: DashboardStats = { financialData: [], operationalData: { lineData: [], pieData: [] } };

const onDashboardStatsUpdate = (callback: (stats: DashboardStats) => void, onError?: (error: unknown) => void): (() => void) => {
  if (!db) return () => {};
  const ref = doc(db, 'system', 'dashboard_stats');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callback(EMPTY_DASHBOARD_STATS);
        return;
      }
      const data = snap.data() as Partial<DashboardStats>;
      callback({
        financialData: Array.isArray(data.financialData) ? data.financialData : [],
        operationalData: {
          lineData: Array.isArray(data.operationalData?.lineData) ? data.operationalData.lineData : [],
          pieData: Array.isArray(data.operationalData?.pieData) ? data.operationalData.pieData : [],
        },
        serviceLineData: data.serviceLineData,
        panelData: Array.isArray(data.panelData) ? data.panelData : undefined,
      });
    },
    (err) => {
      console.warn('Error listening to dashboard_stats:', err);
      onError?.(err);
    }
  );
};

const forceGenerateDashboardStats = async () => {
  const functions = getFunctions(app);
  const generateStats = httpsCallable(functions, 'forceGenerateDashboardStats');
  await generateStats();
};

export const dashboardService = {
  onDashboardStatsUpdate,
  forceGenerateDashboardStats,
};
