import { onSchedule } from "firebase-functions/v2/scheduler";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";

const db = getFirestore();

export const generateDailyVehicleStats = onSchedule(
  {
    schedule: "0 12 * * *", // 12:00 every day
    timeZone: "America/Mexico_City",
  },
  async () => {
    logger.info("Starting daily aggregate job for vehicles...");
    try {
      const now = new Date();
      let total = 0;
      let recientes = 0;
      let vencidos = 0;
      let sinContacto = 0;

      const duplicateMap = new Map<string, string[]>();

      // Paginar la colección para no cargar miles de vehículos en memoria de golpe.
      const PAGE = 500;
      let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
      for (;;) {
        let q = db.collection("vehicles").orderBy("__name__").limit(PAGE);
        if (lastDoc) q = q.startAfter(lastDoc);
        const snapshot = await q.get();
        if (snapshot.empty) break;

        snapshot.docs.forEach((doc) => {
        total++;
        const data = doc.data();

        // Calcular fechas de forma segura (soporta Timestamp, { seconds } e ISO/YYYY-MM-DD)
        let parsedServiceDate: Date | null = null;
        if (data.lastServiceDate) {
          const raw = data.lastServiceDate;
          if (raw instanceof Date) {
            parsedServiceDate = raw;
          } else if (typeof raw === "object") {
            if (typeof raw.toDate === "function") {
              parsedServiceDate = raw.toDate();
            } else if (typeof raw.seconds === "number") {
              parsedServiceDate = new Date(raw.seconds * 1000);
            }
          } else if (typeof raw === "string") {
            const parts = raw.split("-");
            if (parts.length === 3 && !raw.includes("T")) {
              parsedServiceDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
            } else {
              parsedServiceDate = new Date(raw);
            }
          }
        }

        if (parsedServiceDate && !isNaN(parsedServiceDate.getTime())) {
          const diffDays = Math.floor((now.getTime() - parsedServiceDate.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays >= 0 && diffDays <= 60) recientes++;
          if (diffDays > 180) vencidos++;
        } else {
          vencidos++;
        }
        
        // Contactos
        if (!data.ownerName || !data.ownerPhone) {
          sinContacto++;
        }
        
        // Para check duplicados
        if (data.licensePlate) {
          const p = data.licensePlate.trim().toUpperCase();
          if (p) {
             const existing = duplicateMap.get(p) || [];
             existing.push(doc.id);
             duplicateMap.set(p, existing);
          }
        }
        });

        lastDoc = snapshot.docs[snapshot.docs.length - 1];
        if (snapshot.size < PAGE) break;
      }

      let dupsCount = 0;
      duplicateMap.forEach((ids) => {
        if (ids.length > 1) {
           // 'dups' = placas sobrantes (N-1 por grupo duplicado), no el total del grupo.
           dupsCount += ids.length - 1;
        }
      });

      const stats = {
         total,
         recientes,
         vencidos,
         sinContacto,
         dups: dupsCount,
         lastUpdated: FieldValue.serverTimestamp()
      };
      
      await db.doc("systemStats/vehicles").set(stats, { merge: true });
      logger.info("Daily vehicle stats successfully generated.", stats);
      
    } catch (err) {
      logger.error("Error generating daily vehicle stats:", err);
    }
  }
);
