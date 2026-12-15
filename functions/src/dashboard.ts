import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { subMonths, getDaysInMonth, isValid } from 'date-fns';
import { toZonedTime, formatInTimeZone } from 'date-fns-tz';
import { es } from 'date-fns/locale';

const TZ = 'America/Mexico_City';

function getCardCommissionRate(method: string | undefined): number {
  if (method === 'Tarjeta 24 MSI') return 0.3364;
  if (method === 'Tarjeta 18 MSI') return 0.2668;
  if (method === 'Tarjeta 12 MSI') return 0.1972;
  if (method === 'Tarjeta 9 MSI') return 0.17052;
  if (method === 'Tarjeta 6 MSI') return 0.12992;
  if (method === 'Tarjeta 3 MSI' || method === 'Tarjeta MSI') return 0.09512;
  if (method === 'Tarjeta') return 0.0406;
  return 0;
}

function calcPaymentsCommission(total: number, payments?: any[], fallbackMethod?: string): number {
  let commission = 0;
  if (Array.isArray(payments) && payments.length > 0) {
    for (const p of payments) {
      commission += (Number(p?.amount) || 0) * getCardCommissionRate(p?.method);
    }
  } else if (fallbackMethod) {
    commission += total * getCardCommissionRate(fallbackMethod);
  }
  return Math.round(commission * 100) / 100;
}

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
  const d = new Date(dateVal);
  return isNaN(d.getTime()) ? null : d;
};

async function executeDashboardGeneration() {
    logger.info('Starting dashboard stats generation...');
    const db = getFirestore();
    const now = new Date();

    
    // We want data for the last 3 months
    const threeMonthsAgo = subMonths(now, 3);
    const threeMonthsAgoISO = threeMonthsAgo.toISOString();

    const [servicesSnap, salesSnap, inventorySnap, fixedExpSnap, personnelSnap] = await Promise.all([
      db.collection('serviceRecords').where('updatedAt', '>=', threeMonthsAgo).get(),
      db.collection('sales').where('saleDate', '>=', threeMonthsAgoISO).get(),
      db.collection('inventoryItems').get(), // inventory is small enough for backend
      db.collection('fixedMonthlyExpenses').get(),
      db.collection('users').get()
    ]);

    const services = servicesSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    const sales = salesSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    const inventory = inventorySnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    const fixedExpenses = fixedExpSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    const personnel = personnelSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));

    const inventoryMap = new Map(inventory.map((i: any) => [i.id, i]));

    // --- FINANCIAL DATA ---
    const nowMx = toZonedTime(now, TZ);
    const dataByMonth: { [key: string]: any } = {};
    for (let i = 2; i >= 0; i--) {
        const date = subMonths(now, i);
        const monthKey = formatInTimeZone(date, TZ, 'yyyy-MM');
        const monthName = formatInTimeZone(date, TZ, 'MMM yy', { locale: es });
        dataByMonth[monthKey] = { name: monthName, ingresos: 0, costoInsumos: 0, comisiones: 0, gananciaBruta: 0, gastosFijos: 0, utilidadNeta: 0 };
    }

    services.forEach((s: any) => {
        if (s.status !== 'Entregado') return;
        const completionDate = parseDate(s.deliveryDateTime) ?? parseDate(s.serviceDate) ?? parseDate(s.receptionDateTime);
        
        if (completionDate && isValid(completionDate)) {
            const monthKey = formatInTimeZone(completionDate, TZ, 'yyyy-MM');
            if (dataByMonth[monthKey]) {
                const grossRevenue = (Array.isArray(s.payments) && s.payments.length > 0)
                        ? s.payments.reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0)
                        : Number(s.totalCost) || 0;
                
                const costOfGoods = s.serviceItems?.reduce((totalCost: number, item: any) => {
                    const itemSuppliesCost = item.suppliesUsed?.reduce((supplySum: number, supply: any) => {
                        return supplySum + ((supply.unitPrice || 0) * (supply.quantity || 0));
                    }, 0) || 0;
                    return totalCost + itemSuppliesCost;
                }, 0) || 0;

                const commission = calcPaymentsCommission(grossRevenue, s.payments, s.paymentMethod);

                dataByMonth[monthKey].ingresos += grossRevenue;
                dataByMonth[monthKey].costoInsumos += costOfGoods;
                dataByMonth[monthKey].comisiones += commission;
            }
        }
    });

    sales.forEach((s: any) => {
        if (s.status === 'Cancelado' || !s.saleDate) return;
        const saleDate = parseDate(s.saleDate);
        if (saleDate && isValid(saleDate)) {
            const monthKey = formatInTimeZone(saleDate, TZ, 'yyyy-MM');
            if (dataByMonth[monthKey]) {
                const income = Number(s.totalAmount) || 0;
                // Preferir el costo denormalizado de la venta; si no existe, recalcular
                // desde inventoryItems usando costPrice (campo canónico; unitPrice es legacy).
                const costOfGoods = Number(s.totalCost) > 0
                  ? Number(s.totalCost)
                  : (s.items?.reduce((sum: number, item: any) => {
                      const invItem = inventoryMap.get(item.inventoryItemId);
                      const itemUnitCost = (invItem as any)?.costPrice ?? (invItem as any)?.unitPrice ?? 0;
                      return sum + (itemUnitCost * item.quantity);
                    }, 0) ?? 0);

                const commission = calcPaymentsCommission(income, s.payments, s.paymentMethod);
                
                dataByMonth[monthKey].ingresos += income;
                dataByMonth[monthKey].costoInsumos += costOfGoods;
                dataByMonth[monthKey].comisiones += commission;
            }
        }
    });

    const totalMonthlyFixedSalaries = personnel.filter((p: any) => !p.isArchived).reduce((sum: any, p: any) => sum + (Number(p.monthlySalary) || 0), 0);
    const totalOtherFixedExpenses = fixedExpenses
      .filter((exp: any) => exp.isActive !== false && exp.active !== false)
      .reduce((sum: number, exp: any) => {
        const rawAmount = exp.amount ?? exp.monto ?? exp.monthlyAmount ?? exp.cost ?? 0;
        const freq = exp.frequency ?? exp.frecuencia ?? 'mensual';
        const mult = freq === 'quincenal' ? 2 : freq === 'semanal' ? 4.33 : 1;
        return sum + (Number(rawAmount) || 0) * mult;
      }, 0);
    const totalMonthlyFixedExpenses = totalMonthlyFixedSalaries + totalOtherFixedExpenses;

    Object.keys(dataByMonth).forEach(monthKey => {
        const monthData = dataByMonth[monthKey];
        monthData.gananciaBruta = monthData.ingresos - monthData.costoInsumos - monthData.comisiones;
        
        const [year, month] = monthKey.split('-').map(Number);
        const monthStartDate = new Date(year, month - 1, 1);
        
        if (year > nowMx.getFullYear() || (year === nowMx.getFullYear() && month - 1 > nowMx.getMonth())) {
            monthData.gastosFijos = 0;
        } else if (year === nowMx.getFullYear() && month - 1 === nowMx.getMonth()) {
            const daysInMonth = getDaysInMonth(monthStartDate);
            const dayOfMonth = nowMx.getDate();
            const expenseFactor = dayOfMonth / daysInMonth;
            monthData.gastosFijos = totalMonthlyFixedExpenses * expenseFactor;
        } else {
            monthData.gastosFijos = totalMonthlyFixedExpenses;
        }
        
        monthData.utilidadNeta = monthData.gananciaBruta - monthData.gastosFijos;
    });

    const financialData = Object.values(dataByMonth);

    // --- OPERATIONAL DATA ---
    const opDataByMonth: { [key: string]: any } = {};
    const serviceTypeCounts: { [key: string]: number } = {};

    for (let i = 2; i >= 0; i--) {
        const date = subMonths(now, i);
        const monthKey = formatInTimeZone(date, TZ, 'yyyy-MM');
        const monthName = formatInTimeZone(date, TZ, 'MMM yy', { locale: es });
        opDataByMonth[monthKey] = { name: monthName };
    }

    services.forEach((s: any) => {
        if (s.status !== 'Entregado') return;
        const opDate = parseDate(s.deliveryDateTime) ?? parseDate(s.serviceDate);
        if (opDate && isValid(opDate)) {
            const monthKey = formatInTimeZone(opDate, TZ, 'yyyy-MM');
            if (opDataByMonth[monthKey]) {
                const type = s.serviceType || 'Servicio General';
                opDataByMonth[monthKey][type] = (opDataByMonth[monthKey][type] || 0) + 1;
                serviceTypeCounts[type] = (serviceTypeCounts[type] || 0) + 1;
            }
        }
    });

    sales.forEach((s: any) => {
        if (s.status === 'Cancelado' || !s.saleDate) return;
        const opDate = parseDate(s.saleDate);
        if (opDate && isValid(opDate)) {
            const monthKey = formatInTimeZone(opDate, TZ, 'yyyy-MM');
            if (opDataByMonth[monthKey]) {
                const type = 'Ventas POS';
                opDataByMonth[monthKey][type] = (opDataByMonth[monthKey][type] || 0) + 1;
                serviceTypeCounts[type] = (serviceTypeCounts[type] || 0) + 1;
            }
        }
    });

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
