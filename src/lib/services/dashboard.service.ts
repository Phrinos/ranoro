import { doc, onSnapshot, collection, query, where, orderBy } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { startOfDay } from 'date-fns';
import { toZonedTime, fromZonedTime } from 'date-fns-tz';
import { app, db } from '../firebaseClient';
import type { ServiceRecord, SaleReceipt } from '@/types';

const TZ = 'America/Mexico_City';

function getTodayStartMxIso(): string {
  const nowMx = toZonedTime(new Date(), TZ);
  return fromZonedTime(startOfDay(nowMx), TZ).toISOString();
}

const onDashboardStatsUpdate = (callback: (stats: any) => void, onError?: (error: unknown) => void): (() => void) => {
  if (!db) return () => {};
  const ref = doc(db, 'system', 'dashboard_stats');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        callback(snap.data());
      } else {
        callback({ financialData: [], operationalData: { lineData: [], pieData: [] } });
      }
    },
    (err) => {
      console.warn('Error listening to dashboard_stats:', err);
      onError?.(err);
    }
  );
};

const onSalesTodayUpdate = (callback: (sales: SaleReceipt[]) => void, onError?: (error: unknown) => void): (() => void) => {
  if (!db) return () => {};
  const todayStart = getTodayStartMxIso();
  const q = query(
    collection(db, 'sales'),
    where('saleDate', '>=', todayStart),
    orderBy('saleDate', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const activeSales = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as SaleReceipt))
        .filter((s) => s.status !== 'Cancelado');
      callback(activeSales);
    },
    (err) => {
      console.warn('Error listening to today sales:', err);
      onError?.(err);
    }
  );
};

const onServicesCompletedTodayUpdate = (callback: (services: ServiceRecord[]) => void): (() => void) => {
  if (!db) return () => {};
  const todayStart = getTodayStartMxIso();

  const q = query(
    collection(db, 'serviceRecords'),
    where('deliveryDateTime', '>=', todayStart)
  );

  return onSnapshot(
    q,
    (snap) => {
      const services = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as ServiceRecord))
        .filter((s) => s.status === 'Entregado');
      callback(services);
    },
    (err) => {
      console.warn('Error getting completed today services:', err);
      callback([]);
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
  onSalesTodayUpdate,
  onServicesCompletedTodayUpdate,
  forceGenerateDashboardStats,
};
