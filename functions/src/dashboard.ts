import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { getDaysInMonth, isValid } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { es } from 'date-fns/locale';
import { round2, toNumber } from './shared/money';
import {
  saleMetrics,
  isDeliveredService,
  isCountedSale,
  monthlyEquivalent,
  monthlyPayroll,
} from './shared/finance-metrics';
import { HR_DOC_ID, HR_SUBCOLLECTION, payrollRows, staffHrFromData, type StaffHr } from './shared/hr';
import { panelStats, serviceLineStats, type RevenueEntry } from './dashboard-groups';
import { mergeById, serviceRevenueEntries, type Row } from './dashboard-finance';

const TZ = 'America/Mexico_City';

const parseDate = (dateVal: any): Date | null => {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return isNaN(dateVal.getTime()) ? null : dateVal;
  if (typeof dateVal === 'object') {
    if (typeof dateVal.toDate === 'function') {
      const d = dateVal.toDate();
      return isNaN(d.getTime()) ? null : d;
    }
    const secs = typeof dateVal.seconds === 'number' ? dateVal.seconds : dateVal._seconds;
    if (typeof secs === 'number') {
      const d = new Date(secs * 1000);
      return isNaN(d.getTime()) ? null : d;
    }
  }
  // Un 'yyyy-MM-dd' suelto es un día de CDMX; new Date() lo tomaría como medianoche UTC (el día anterior en CDMX).
  if (typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateVal)) return fromZonedTime(`${dateVal}T00:00:00`, TZ);
  const d = new Date(dateVal);
  return isNaN(d.getTime()) ? null : d;
};


/**
 * Dos consultas (ISO string y Timestamp) porque el campo puede estar guardado de ambas formas; se unen por id.
 * La de texto abre un día antes: un ISO con otro desfase o un 'yyyy-MM-dd' ordena distinto que el instante real.
 * El mes exacto lo decide después monthOf() en hora de CDMX.
 */
async function fetchByDate(collection: string, field: string, start: Date): Promise<Row[]> {
  const db = getFirestore();
  const stringStart = new Date(start.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [asString, asTimestamp] = await Promise.all([
    db.collection(collection).where(field, '>=', stringStart).get(),
    db.collection(collection).where(field, '>=', Timestamp.fromDate(start)).get(),
  ]);
  const byId = new Map<string, Row>();
  for (const snap of [asString, asTimestamp]) {
    for (const d of snap.docs) byId.set(d.id, { id: d.id, ...d.data() });
  }
  return [...byId.values()];
}

const shiftMonthKey = (monthKey: string, delta: number): string => {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
};

async function executeDashboardGeneration() {
    logger.info('Starting dashboard stats generation...');
    const db = getFirestore();
    const now = new Date();

    // Los meses salen de la llave del mes en curso en CDMX, no de restar meses a la hora UTC del servidor.
    const nowKey = formatInTimeZone(now, TZ, 'yyyy-MM');
    const monthKeys = [2, 1, 0].map((i) => shiftMonthKey(nowKey, -i));
    const windowStart = fromZonedTime(`${monthKeys[0]}-01T00:00:00`, TZ);

    // Las canceladas del periodo traen el anticipo retenido (D31), que es ingreso del día de la cancelación.
    const [services, cancelled, sales, inventorySnap, fixedExpSnap, usersSnap] = await Promise.all([
      fetchByDate('serviceRecords', 'deliveryDateTime', windowStart),
      fetchByDate('serviceRecords', 'cancellationTimestamp', windowStart),
      fetchByDate('sales', 'saleDate', windowStart),
      db.collection('inventoryItems').get(),
      db.collection('fixedMonthlyExpenses').get(),
      db.collection('users').select('isArchived', 'hireDate').get(),
    ]);

    const fixedExpenses = fixedExpSnap.docs.map((d) => d.data());
    // Sueldos (D26): solo de users/{uid}/private/hr; getAll devuelve los docs en el orden de las refs.
    const hrSnaps = usersSnap.empty
      ? []
      : await db.getAll(...usersSnap.docs.map((d) => d.ref.collection(HR_SUBCOLLECTION).doc(HR_DOC_ID)));
    const hrById = new Map<string, StaffHr | null>(
      usersSnap.docs.map((d, i) => [d.id, staffHrFromData(hrSnaps[i]?.exists ? hrSnaps[i].data() : null)]),
    );
    const users = payrollRows(usersSnap.docs.map((d) => ({ id: d.id, ...d.data() })), hrById);
    const costs = new Map<string, number>();
    for (const d of inventorySnap.docs) {
      const data = d.data();
      costs.set(d.id, toNumber(data.costPrice ?? data.unitPrice));
    }

    // --- FINANCIAL DATA ---
    const dataByMonth: Record<string, Record<string, number | string>> = {};
    for (const monthKey of monthKeys) {
        const monthName = formatInTimeZone(fromZonedTime(`${monthKey}-15T12:00:00`, TZ), TZ, 'MMM yy', { locale: es });
        dataByMonth[monthKey] = { name: monthName, ingresos: 0, ivaTrasladado: 0, costoInsumos: 0, comisiones: 0, gananciaBruta: 0, gastosFijos: 0, utilidadNeta: 0 };
    }

    const addMetrics = (monthKey: string, m: { revenue: number; iva: number; cost: number; commission: number; profit: number }) => {
        const row = dataByMonth[monthKey];
        row.ingresos = (row.ingresos as number) + m.revenue;
        row.ivaTrasladado = (row.ivaTrasladado as number) + m.iva;
        row.costoInsumos = (row.costoInsumos as number) + m.cost;
        row.comisiones = (row.comisiones as number) + m.commission;
        row.gananciaBruta = (row.gananciaBruta as number) + m.profit;
    };

    const monthOf = (value: unknown): string | null => {
        const d = parseDate(value);
        return d && isValid(d) ? formatInTimeZone(d, TZ, 'yyyy-MM') : null;
    };

    // Ingreso por línea (Corte 9): el mismo cobrado con IVA que `ingresos`, por orden o venta del periodo.
    const lineEntries: RevenueEntry[] = [];
    const deliveredInWindow: Row[] = [];
    for (const e of serviceRevenueEntries(mergeById(services, cancelled), costs, monthOf)) {
        if (!dataByMonth[e.monthKey]) continue;
        addMetrics(e.monthKey, e.metrics);
        lineEntries.push({ monthKey: e.monthKey, line: e.line, revenue: e.metrics.revenue });
        if (!e.retainedDeposit) deliveredInWindow.push(e.service);
    }
    for (const s of sales) {
        if (!isCountedSale(s)) continue;
        const monthKey = monthOf(s.saleDate);
        if (!monthKey || !dataByMonth[monthKey]) continue;
        const m = saleMetrics(s, costs);
        addMetrics(monthKey, m);
        lineEntries.push({ monthKey, line: 'pos', revenue: m.revenue });
    }

    const dayOfMonth = Number(formatInTimeZone(now, TZ, 'd'));
    const fixedTotal = round2(fixedExpenses.reduce((sum, e) => sum + monthlyEquivalent(e), 0));

    for (const monthKey of monthKeys) {
        const row = dataByMonth[monthKey];
        const periodEnd = fromZonedTime(`${shiftMonthKey(monthKey, 1)}-01T00:00:00`, TZ);
        const monthlyFixed = fixedTotal + monthlyPayroll(users, periodEnd);

        if (monthKey > nowKey) {
            row.gastosFijos = 0;
        } else if (monthKey === nowKey) {
            const [year, month] = monthKey.split('-').map(Number);
            row.gastosFijos = monthlyFixed * (dayOfMonth / getDaysInMonth(new Date(year, month - 1, 1)));
        } else {
            row.gastosFijos = monthlyFixed;
        }

        for (const k of ['ingresos', 'ivaTrasladado', 'costoInsumos', 'comisiones', 'gananciaBruta', 'gastosFijos']) {
            row[k] = round2(row[k] as number);
        }
        row.utilidadNeta = round2((row.gananciaBruta as number) - (row.gastosFijos as number));
    }

    const financialData = Object.values(dataByMonth);
    const serviceLineData = serviceLineStats(lineEntries, monthKeys.map((key) => ({ key, name: String(dataByMonth[key].name) })));
    const panelData = panelStats(deliveredInWindow);

    // --- OPERATIONAL DATA ---
    const opDataByMonth: Record<string, Record<string, number | string>> = {};
    const serviceTypeCounts: Record<string, number> = {};

    for (const monthKey of monthKeys) {
        opDataByMonth[monthKey] = { name: dataByMonth[monthKey].name };
    }

    const count = (monthKey: string | null, type: string) => {
        if (!monthKey || !opDataByMonth[monthKey]) return;
        opDataByMonth[monthKey][type] = ((opDataByMonth[monthKey][type] as number) || 0) + 1;
        serviceTypeCounts[type] = (serviceTypeCounts[type] || 0) + 1;
    };

    for (const s of services) {
        if (!isDeliveredService(s)) continue;
        count(monthOf(s.deliveryDateTime), String(s.serviceType || 'Servicio General'));
    }
    for (const s of sales) {
        if (!isCountedSale(s) || !s.saleDate) continue;
        count(monthOf(s.saleDate), 'Ventas POS');
    }

    const allServiceTypes = Object.keys(serviceTypeCounts);
    Object.values(opDataByMonth).forEach(monthData => {
        allServiceTypes.forEach(type => {
            if (!monthData[type]) monthData[type] = 0;
        });
    });

    const pieData = Object.entries(serviceTypeCounts)
        .map(([name, value]) => ({ name, value }))
        .sort((a,b) => b.value - a.value);

    const operationalData = {
        lineData: Object.values(opDataByMonth),
        pieData
    };

    // SAVE TO FIRESTORE
    await db.collection('system').doc('dashboard_stats').set({
        financialData,
        operationalData,
        serviceLineData,
        panelData,
        lastUpdated: FieldValue.serverTimestamp()
    });

    logger.info('Dashboard stats generated and saved to system/dashboard_stats');
    return { success: true, message: 'Stats updated.' };
}

export const generateDashboardStats = onSchedule(
  {
    schedule: 'every day 00:05',
    timeZone: TZ,
  },
  async () => {
      await executeDashboardGeneration();
  }
);

export const forceGenerateDashboardStats = onCall(async (request) => {
    if (!request.auth) {
        throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
    }
    const userSnap = await getFirestore().collection('users').doc(request.auth.uid).get();
    const userData = userSnap.exists ? userSnap.data() : null;
    if (!userData || userData.isArchived === true || userData.role !== 'Superadministrador') {
        throw new HttpsError('permission-denied', 'Requiere rol Superadministrador activo.');
    }
    return await executeDashboardGeneration();
});
