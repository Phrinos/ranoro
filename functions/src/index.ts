
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { startOfDay, endOfDay } from 'date-fns';
import { toZonedTime, fromZonedTime, formatInTimeZone } from 'date-fns-tz';

initializeApp();

const db = getFirestore();
const TZ = 'America/Mexico_City';

// --- Daily Rental Charges Generation ---
export const generateDailyRentalCharges = onSchedule(
  {
    schedule: '0 15 * * *', // 15:00 (3:00 PM) every day (Mexico City Time)
    timeZone: TZ,
  },
  async () => {
    logger.info('Starting daily rental charge generation...');
    
    const now = new Date();
    const nowInMexico = toZonedTime(now, TZ);

    const startOfTodayInMexico = startOfDay(nowInMexico);
    const endOfTodayInMexico = endOfDay(nowInMexico);

    // Volver de hora local (Mexico) a UTC requiere fromZonedTime; usar toZonedTime
    // aquí aplicaba el offset dos veces y corrompía el rango del día.
    const startOfTodayUtc = fromZonedTime(startOfTodayInMexico, TZ);
    const endOfTodayUtc = fromZonedTime(endOfTodayInMexico, TZ);

    // formatInTimeZone espera el instante UTC (now), no nowInMexico, para no aplicar -6h dos veces.
    const dateKey = formatInTimeZone(now, TZ, 'yyyy-MM-dd');

    const activeDriversSnap = await db
      .collection('drivers')
      .where('isArchived', '==', false)
      .where('assignedVehicleId', '!=', null)
      .get();

    if (activeDriversSnap.empty) {
      logger.info('No active drivers with assigned vehicles found.');
      return;
    }

    // Pre-cargar todos los vehículos asignados en UNA lectura batch (evita el N+1).
    const driversWithVehicle = activeDriversSnap.docs.filter(
      (d) => (d.data() as any).assignedVehicleId
    );
    const uniqueVehicleIds = [
      ...new Set(driversWithVehicle.map((d) => (d.data() as any).assignedVehicleId as string)),
    ];
    const vehicleMap = new Map<string, any>();
    if (uniqueVehicleIds.length > 0) {
      const refs = uniqueVehicleIds.map((id) => db.collection('vehicles').doc(id));
      const vehicleDocs = await db.getAll(...refs);
      vehicleDocs.forEach((vd) => {
        if (vd.exists) vehicleMap.set(vd.id, vd.data());
      });
    }

    const ops = driversWithVehicle.map(async (driverDoc) => {
      const driver = driverDoc.data() as any;
      const vehicleId = driver.assignedVehicleId as string;
      const vehicle = vehicleMap.get(vehicleId);

      const dailyRentalCost = vehicle?.dailyRentalCost;
      if (!vehicle || !dailyRentalCost) {
        logger.warn(
          `Vehicle ${vehicleId} for driver ${driver.name} not found or has no daily rental cost.`
        );
        return;
      }

      const chargeId = `${driverDoc.id}_${dateKey}`;
      const chargeRef = db.collection('dailyRentalCharges').doc(chargeId);

      try {
        await chargeRef.create({
          driverId: driverDoc.id,
          vehicleId,
          amount: dailyRentalCost,
          vehicleLicensePlate: vehicle?.licensePlate || '',
          date: Timestamp.fromDate(startOfTodayUtc),
          dateKey,
          dayStartUtc: Timestamp.fromDate(startOfTodayUtc),
          dayEndUtc: Timestamp.fromDate(endOfTodayUtc),
        });
        logger.info(`Created daily charge for ${driver.name} (${dateKey}).`);
      } catch (err: any) {
        if (err?.code === 6 || err?.code === 'ALREADY_EXISTS') {
          logger.info(`Charge already exists for ${driver.name} (${dateKey}).`);
        } else {
          logger.error(`Failed to create charge for ${driver.name}:`, err);
        }
      }
    });

    await Promise.all(ops);
    logger.info('Daily rental charge generation finished successfully.');
  }
);

// --- Dashboard Stats ---
export * from './dashboard';
export * from './stats-cron';
