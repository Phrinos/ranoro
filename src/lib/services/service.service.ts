
// src/lib/services/service.service.ts
import {
  collection,
  onSnapshot,
  doc,
  getDoc,
  writeBatch,
  query,
  where,
  getDocs,
  orderBy,
  serverTimestamp,
  type WriteBatch,
  addDoc,
  updateDoc,
  increment,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { ServiceRecord, Vehicle, InventoryItem, User } from '@/types';
import { cleanObjectForFirestore, parseDate } from '../forms';
import { inventoryService } from './inventory.service';
import { adminService } from './admin.service';
import { nanoid } from 'nanoid';
import { getCardCommissionRate } from '../money-helpers';
import { generateTicketId } from '../utils';
import { deliveryDatePatch } from '../service-delivery-date';

const toNumber = (v: any): number =>
  typeof v === 'number'
    ? (Number.isFinite(v) ? v : 0)
    : typeof v === 'string'
      ? (Number(v.replace(/[^\d.-]/g, '')) || 0)
      : 0;

const pickTotal = (o: any): number => {
  if (!o) return 0;
  const candidates = [o.total, o.totalCost, o.Total, o.serviceTotal];
  for (const c of candidates) {
    const n = toNumber(c);
    if (n > 0) return n;
  }
  return 0;
};

const buildVehicleIdentifier = (v: any | null | undefined) => {
  if (!v) return undefined;
  const parts = [v.make, v.model].filter(Boolean).join(' ');
  const year = v.year ? ` (${v.year})` : '';
  const plate = v.licensePlate ? ` ${v.licensePlate}` : '';
  const out = `${parts}${year}${plate}`.trim();
  return out || undefined;
};

// --- DENORMALIZATION: Central function to enrich service data ---
async function denormalizeService(base: any): Promise<any> {
  const serviceData = { ...base };
  // Caja y reportes cuentan la orden por su fecha de entrega: una «Entregado» sin ella no existe para el dinero.
  Object.assign(serviceData, deliveryDatePatch(serviceData));

  // 1. Vehicle Denormalization
  let vehicle = serviceData.vehicle || null;
  if (!vehicle && serviceData.vehicleId) {
    vehicle = (await inventoryService.getVehicleById(serviceData.vehicleId)) || null;
  }
  if (vehicle) {
    serviceData.vehicleIdentifier = buildVehicleIdentifier(vehicle);
    serviceData.customerName = vehicle.ownerName || serviceData.customerName;
    const vp = (vehicle as any).ownerPhone;
    if (vp !== null && vp !== undefined && String(vp).trim()) {
      serviceData.customerPhone = String(vp);
    }
  }

  // 2. User (Advisor/Technician) Denormalization
  const getUser = async (id?: string, name?: string): Promise<User | null> => {
    if (id) {
      const userDoc = await adminService.getDocById('users', id);
      if (userDoc) return userDoc as User;
    }
    if (name) {
      const users = await adminService.onUsersUpdatePromise();
      const normName = name.toLowerCase().trim();
      return users.find((u) => u.name.toLowerCase().trim() === normName) || null;
    }
    return null;
  };

  // Advisor
  const advisor = await getUser(serviceData.serviceAdvisorId, serviceData.serviceAdvisorName);
  if (advisor) {
    serviceData.serviceAdvisorId = advisor.id;
    serviceData.serviceAdvisorName = advisor.name;
    serviceData.serviceAdvisorSignatureDataUrl = advisor.signatureDataUrl || null;
  }

  // Technician
  const technician = await getUser(serviceData.technicianId, serviceData.technicianName);
  if (technician) {
    serviceData.technicianId = technician.id;
    serviceData.technicianName = technician.name;
  }

  // 3. Financial Denormalization
  serviceData.totalCost = pickTotal(serviceData);

  return serviceData;
}

// --- PUBLIC DATA: Structure for the public-facing document ---
function buildPublicData(svc: any) {
  return {
    serviceId: svc.id, // Reference to the main service document
    folio: svc.folio || null,
    status: svc.status || null,
    subStatus: svc.subStatus ?? null,
    customerName: svc.customerName || null,
    customerPhone: svc.customerPhone || null,
    serviceAdvisorName: svc.serviceAdvisorName || null,
    serviceAdvisorSignatureDataUrl: svc.serviceAdvisorSignatureDataUrl || null,
    vehicleId: svc.vehicleId || null,
    vehicleIdentifier: svc.vehicleIdentifier || null,
    receptionDateTime: svc.receptionDateTime || null,
    deliveryDateTime: svc.deliveryDateTime || null,
    appointmentDateTime: svc.appointmentDateTime || null,
    appointmentStatus: svc.appointmentStatus || null,
    serviceItems: Array.isArray(svc.serviceItems)
      ? svc.serviceItems.map((item: any) => ({
          name: item.name,
          itemName: item.itemName,
          sellingPrice: item.sellingPrice,
        }))
      : [],
    totalCost: toNumber(svc.totalCost),
    recommendations: svc.recommendations || null,
    customerSignatureReception: svc.customerSignatureReception || null,
    customerSignatureDelivery: svc.customerSignatureDelivery || null,
    isPublic: true,
    updatedAt: serverTimestamp(),
    createdAt: svc.createdAt || serverTimestamp(),
    workshopInfo: svc.workshopInfo,
    nextServiceInfo: svc.nextServiceInfo,
    mileage: svc.mileage,
  };
}

const onServicesUpdate = (callback: (services: ServiceRecord[]) => void): (() => void) => {
  if (!db) return () => {};
  const q = query(collection(db, 'serviceRecords'), orderBy('serviceDate', 'desc'));
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord)));
  });
};

const onActiveServicesUpdate = (callback: (services: ServiceRecord[]) => void): (() => void) => {
  if (!db) return () => {};
  // Recovers only the active states to prevent fetching thousands of historical records.
  // The 'in' operator handles up to 10 equalities.
  const q = query(
    collection(db, 'serviceRecords'),
    where('status', 'in', ['Agendado', 'En Taller', 'Cotizacion']),
    orderBy('serviceDate', 'desc')
  );
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord)));
  });
};

const onHistoricalServicesUpdate = (
  startDateISO: string, 
  endDateISO: string, 
  callback: (services: ServiceRecord[]) => void,
  /** Which date field to query by. Defaults to 'serviceDate' (reception date). */
  dateField: 'serviceDate' | 'deliveryDateTime' = 'serviceDate'
): (() => void) => {
  if (!db) return () => {};
  const q = query(
    collection(db, 'serviceRecords'),
    where(dateField, '>=', startDateISO),
    where(dateField, '<=', endDateISO),
    orderBy(dateField, 'desc')
  );
  return onSnapshot(q, (snapshot) => {
    const data = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord));
    callback(data.filter(s => s.status === 'Entregado' || s.status === 'Cancelado'));
  });
};

const onServicesUpdatePromise = async (): Promise<ServiceRecord[]> => {
  if (!db) return [];
  const snapshot = await getDocs(query(collection(db, 'serviceRecords')));
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord));
};

const onServicesForVehicleUpdate = (
  vehicleId: string,
  callback: (services: ServiceRecord[]) => void
): (() => void) => {
  if (!db || !vehicleId) return () => {};
  const q = query(
    collection(db, 'serviceRecords'),
    where('vehicleId', '==', vehicleId),
    orderBy('serviceDate', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      callback(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord)));
    },
    (error) => {
      console.error(`Error listening to services for vehicle ${vehicleId}:`, error.message);
      callback([]);
    }
  );
};

const getDocById = async (collectionName: 'serviceRecords', id: string): Promise<any> => {
  if (!db) throw new Error('Database not initialized.');
  const ref = doc(db, collectionName, id);
  const snap = await getDoc(ref);
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as any) : null;
};

const saveService = async (data: ServiceRecord): Promise<ServiceRecord> => {
  if (!db) throw new Error('Database not initialized.');

  const isNew = !data.id;
  const serviceId = isNew ? generateTicketId() : (data.id as string);

  const serviceData: any = {
    ...data,
    id: serviceId,
    publicId: data.publicId || nanoid(10), // Ensure publicId exists
    updatedAt: serverTimestamp(),
    createdAt: (data as any).createdAt?.toDate
      ? (data as any).createdAt
      : (data as any).createdAt || serverTimestamp(),
  };

  const denormalizedData = await denormalizeService(serviceData);

  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const publicRef = doc(db, 'publicServices', denormalizedData.publicId);

  const batch = writeBatch(db);
  batch.set(serviceRef, cleanObjectForFirestore(denormalizedData), { merge: true });
  batch.set(publicRef, cleanObjectForFirestore(buildPublicData(denormalizedData)), { merge: true });

  // If status is 'Entregado', update lastServiceDate on the vehicle
  if (denormalizedData.status === 'Entregado' && denormalizedData.vehicleId) {
    const vehicleRef = doc(db, 'vehicles', denormalizedData.vehicleId);
    batch.update(vehicleRef, {
      lastServiceDate: denormalizedData.deliveryDateTime || new Date().toISOString(),
    });
  }

  await batch.commit();

  const saved = await getDoc(serviceRef);
  if (!saved.exists()) throw new Error('Failed to save or retrieve the document.');
  return { ...saved.data(), id: serviceId } as ServiceRecord;
};

const updateService = async (id: string, data: Partial<ServiceRecord>) => {
  if (!db) throw new Error('Database not initialized.');

  const serviceRef = doc(db, 'serviceRecords', id);
  const serviceSnap = await getDoc(serviceRef);
  if (!serviceSnap.exists()) throw new Error('Service to update not found.');

  const merged = { ...(serviceSnap.data() as any), ...data, id };
  const denormalized = await denormalizeService(merged);

  const batch = writeBatch(db);

  batch.set(serviceRef, cleanObjectForFirestore(denormalized), { merge: true });

  const publicId = denormalized.publicId || id;
  const publicRef = doc(db, 'publicServices', publicId);
  batch.set(publicRef, cleanObjectForFirestore(buildPublicData(denormalized)), { merge: true });

  await batch.commit();
};

const completeService = async (service: ServiceRecord, paymentDetails: any, batch?: WriteBatch) => {
  const manageBatch = !batch;
  const workBatch = batch || writeBatch(db);

  const serviceRef = doc(db, 'serviceRecords', service.id);
  if (manageBatch) {
    const currentSnap = await getDoc(serviceRef);
    if (currentSnap.exists() && currentSnap.data()?.status === 'Entregado') {
      return;
    }
  }
  const publicServiceRef = doc(db, 'publicServices', (service as any).publicId || service.id);

  const suppliesToDiscount = (service.serviceItems || [])
    .flatMap((item: any) => item.suppliesUsed || [])
    .filter((supply: any) => !supply.isService && supply.supplyId && supply.quantity > 0);

  // Optimización de concurrencia: Agrupamos por supplyId para que los suministros repetidos no se sobreescriban en el batch.
  const aggregatedSupplies = suppliesToDiscount.reduce((acc: Record<string, number>, supply: any) => {
    acc[supply.supplyId] = (acc[supply.supplyId] || 0) + supply.quantity;
    return acc;
  }, {});

  for (const [supplyId, quantity] of Object.entries(aggregatedSupplies)) {
    const itemRef = doc(db, 'inventoryItems', supplyId);
    workBatch.update(itemRef, { stock: increment(-quantity) });
  }

  const cleanedNextServiceInfo = cleanObjectForFirestore(paymentDetails.nextServiceInfo);
  const deliveryTime = new Date().toISOString();

  const updateData = {
    status: 'Entregado' as const,
    payments: paymentDetails.payments,
    deliveryDateTime: deliveryTime,
    updatedAt: serverTimestamp(),
    nextServiceInfo: cleanedNextServiceInfo,
  };

  workBatch.update(serviceRef, updateData);
  workBatch.set(publicServiceRef, {
    status: 'Entregado',
    deliveryDateTime: deliveryTime,
    payments: paymentDetails.payments,
    updatedAt: serverTimestamp(),
  }, { merge: true });

  // Update last service date on vehicle
  if (service.vehicleId) {
    const vehicleRef = doc(db, 'vehicles', service.vehicleId);
    workBatch.update(vehicleRef, { lastServiceDate: deliveryTime });
  }

  for (const payment of paymentDetails.payments) {
    if (payment.amount > 0 && payment.method !== 'Crédito') {
      const cashTransactionRef = doc(collection(db, 'cashDrawerTransactions'));
      workBatch.set(cashTransactionRef, {
        date: deliveryTime,
        type: 'Entrada',
        amount: payment.amount,
        concept: `Pago de servicio #${(service as any).folio || service.id.slice(-6)}`,
        userId: service.serviceAdvisorId,
        userName: service.serviceAdvisorName,
        relatedType: 'Servicio',
        relatedId: service.id,
        paymentMethod: payment.method,
      });
    }
    const commissionRate = getCardCommissionRate(payment.method);
    if (commissionRate > 0) {
      const commAmount = Math.round((payment.amount || 0) * commissionRate * 100) / 100;
      if (commAmount > 0) {
        const commTransactionRef = doc(collection(db, 'cashDrawerTransactions'));
        workBatch.set(commTransactionRef, {
          date: deliveryTime,
          type: 'Salida',
          amount: commAmount,
          concept: `Comisión Terminal (${payment.method}) - Servicio #${(service as any).folio || service.id.slice(-6)}`,
          userId: service.serviceAdvisorId,
          userName: service.serviceAdvisorName,
          relatedType: 'Servicio',
          relatedId: service.id,
          paymentMethod: payment.method,
        });
      }
    }
  }

  if (manageBatch) {
    await workBatch.commit();
  }
};

const deleteService = async (id: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');
  const serviceRef = doc(db, 'serviceRecords', id);
  const serviceSnap = await getDoc(serviceRef);
  const serviceData = serviceSnap.exists() ? (serviceSnap.data() as ServiceRecord) : null;

  const batch = writeBatch(db);
  if (serviceData?.status === 'Entregado') {
    const suppliesToReturn = (serviceData.serviceItems || [])
      .flatMap((item: any) => item.suppliesUsed || [])
      .filter((supply: any) => !supply.isService && supply.supplyId && supply.quantity > 0);
    const aggregatedSupplies = suppliesToReturn.reduce((acc: Record<string, number>, supply: any) => {
      acc[supply.supplyId] = (acc[supply.supplyId] || 0) + supply.quantity;
      return acc;
    }, {});
    for (const [supplyId, quantity] of Object.entries(aggregatedSupplies)) {
      batch.update(doc(db, 'inventoryItems', supplyId), { stock: increment(quantity) });
    }
  }

  const cashDocs = await getDocs(
    query(collection(db, 'cashDrawerTransactions'), where('relatedId', '==', id))
  );
  cashDocs.forEach((d) => batch.delete(d.ref));

  const publicId = serviceData?.publicId || id;
  batch.delete(serviceRef);
  batch.delete(doc(db, 'publicServices', publicId));
  if (publicId !== id) {
    batch.delete(doc(db, 'publicServices', id));
  }
  await batch.commit();
};

const saveMigratedServices = async (services: ServiceRecord[], vehicles: Vehicle[]): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');

  let batch = writeBatch(db);
  let opsCount = 0;
  const flushIfNeeded = async (needed = 1) => {
    if (opsCount + needed > 450) {
      await batch.commit();
      batch = writeBatch(db);
      opsCount = 0;
    }
  };

  for (const vehicle of vehicles) {
    await flushIfNeeded(1);
    const vehicleRef = doc(db, 'vehicles', vehicle.id);
    batch.set(vehicleRef, cleanObjectForFirestore(vehicle));
    opsCount += 1;
  }

  for (const service of services) {
    await flushIfNeeded(2);
    const serviceRef = doc(db, 'serviceRecords', service.id);
    const denormalizedData = await denormalizeService(service);
    batch.set(serviceRef, cleanObjectForFirestore(denormalizedData));

    const publicId = (service as any).publicId || service.id;
    const publicRef = doc(db, 'publicServices', publicId);
    batch.set(publicRef, cleanObjectForFirestore(buildPublicData(denormalizedData)));
    opsCount += 2;
  }

  if (opsCount > 0) {
    await batch.commit();
  }
};

const cancelService = async (serviceId: string, reason: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');

  const serviceRef = doc(db, 'serviceRecords', serviceId);
  const serviceDoc = await getDoc(serviceRef);

  if (!serviceDoc.exists()) {
    throw new Error('Service not found.');
  }

  const service = serviceDoc.data() as ServiceRecord;
  if (service.status === 'Cancelado') return;
  const batch = writeBatch(db);

  // IMPORTANTE: Solo devolvemos stock y caja si el servicio *ya* estaba en estado 'Entregado'.
  if (service.status === 'Entregado') {
    const suppliesToReturn = (service.serviceItems || [])
      .flatMap((item: any) => item.suppliesUsed || [])
      .filter((supply: any) => !supply.isService && supply.supplyId && supply.quantity > 0);

    const aggregatedSupplies = suppliesToReturn.reduce((acc: Record<string, number>, supply: any) => {
      acc[supply.supplyId] = (acc[supply.supplyId] || 0) + supply.quantity;
      return acc;
    }, {});

    for (const [supplyId, quantity] of Object.entries(aggregatedSupplies)) {
      const itemRef = doc(db, 'inventoryItems', supplyId);
      batch.update(itemRef, { stock: increment(quantity) });
    }

    const cashDocs = await getDocs(
      query(collection(db, 'cashDrawerTransactions'), where('relatedId', '==', serviceId))
    );
    cashDocs.forEach((d) => batch.delete(d.ref));
  }

  // Update service status
  const updateData = {
    status: 'Cancelado' as const,
    cancellationReason: reason,
    cancellationTimestamp: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  };
  batch.update(serviceRef, updateData);

  // Update public document (merge para no fallar si no existe)
  const publicId = service.publicId || serviceId;
  const publicRef = doc(db, 'publicServices', publicId);
  batch.set(publicRef, {
    status: 'Cancelado',
    updatedAt: serverTimestamp(),
  }, { merge: true });

  await batch.commit();
};

/**
 * Returns a real-time listener for scheduled (Agendado) services only.
 * This is used by the Agenda module to display scheduled appointments
 * without loading the full active services set.
 */
const onScheduledServicesUpdate = (callback: (services: ServiceRecord[]) => void): (() => void) => {
  if (!db) return () => {};
  const q = query(
    collection(db, 'serviceRecords'),
    where('status', '==', 'Agendado'),
    orderBy('appointmentDateTime', 'asc')
  );
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord)));
  });
};

export const serviceService = {
  onServicesUpdate,
  onActiveServicesUpdate,
  onHistoricalServicesUpdate,
  onServicesUpdatePromise,
  onServicesForVehicleUpdate,
  onScheduledServicesUpdate,
  getDocById,
  saveService,
  updateService,
  completeService,
  deleteService,
  saveMigratedServices,
  cancelService,
};
