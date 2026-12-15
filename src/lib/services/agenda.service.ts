// src/lib/services/agenda.service.ts
// Citas de la Agenda interna (colección "appointments") y las órdenes en estado Agendado que la Agenda fusiona (D27).
// Ninguna consulta pide índice compuesto: igualdad sola o rango sobre un solo campo ordenado por ese mismo campo.

import {
  collection,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  getDocs,
  type FirestoreError,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { Appointment, ServiceRecord, Vehicle } from '@/types';
import { normalizePlate } from '../vehicles/plate';
import { plateLookupCandidates } from '../vehicles/plate-lookup';

const COLLECTION = 'appointments';
const PLATE_PREFIX_LIMIT = 20;

type ErrorHandler = (error: FirestoreError) => void;

const fromDoc = (d: QueryDocumentSnapshot): Appointment => ({ id: d.id, ...d.data() } as Appointment);

// ── Listeners ────────────────────────────────────────────────────────────────
// En un error solo se registra y se avisa: quien escucha conserva lo último que tenía (un permission-denied durante la
// renovación del token es pasajero).

/** Citas con `appointmentDateTime` en [startISO, endISO) (ISO en UTC, como se guardan). */
const onAppointmentsInRange = (
  startISO: string,
  endISO: string,
  callback: (appointments: Appointment[]) => void,
  onError?: ErrorHandler
): (() => void) => {
  if (!db) return () => {};

  const q = query(
    collection(db, COLLECTION),
    where('appointmentDateTime', '>=', startISO),
    where('appointmentDateTime', '<', endISO),
    orderBy('appointmentDateTime', 'asc')
  );

  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map(fromDoc)),
    (err) => {
      console.error('Error escuchando citas por rango:', err.message);
      onError?.(err);
    }
  );
};

/** Citas desde un instante en adelante (para «Sin confirmar» y los vehículos de hoy, sin importar el mes visible). */
const onAppointmentsFrom = (
  startISO: string,
  callback: (appointments: Appointment[]) => void,
  onError?: ErrorHandler
): (() => void) => {
  if (!db) return () => {};

  const q = query(
    collection(db, COLLECTION),
    where('appointmentDateTime', '>=', startISO),
    orderBy('appointmentDateTime', 'asc')
  );

  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map(fromDoc)),
    (err) => {
      console.error('Error escuchando citas próximas:', err.message);
      onError?.(err);
    }
  );
};

/**
 * Órdenes en estado Agendado (las citas que el cliente pide desde el portal llegan así). Sin orderBy a propósito:
 * status + appointmentDateTime pediría un índice compuesto; se ordena en el cliente.
 */
const onScheduledServicesUpdate = (
  callback: (services: ServiceRecord[]) => void,
  onError?: ErrorHandler
): (() => void) => {
  if (!db) return () => {};

  const q = query(collection(db, 'serviceRecords'), where('status', '==', 'Agendado'));

  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord))),
    (err) => {
      console.error('Error escuchando órdenes agendadas:', err.message);
      onError?.(err);
    }
  );
};

// ── CRUD ─────────────────────────────────────────────────────────────────────

const createAppointment = async (data: Omit<Appointment, 'id'>): Promise<Appointment> => {
  if (!db) throw new Error('DB not initialized');

  const payload = {
    ...data,
    status: data.status || 'Pendiente',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const ref = await addDoc(collection(db, COLLECTION), payload);
  return { ...payload, id: ref.id } as Appointment;
};

/** `clearFields`: los campos que el usuario vació se borran del documento (updateDoc no borra un undefined). */
const updateAppointment = async (
  id: string,
  data: Partial<Omit<Appointment, 'id'>>,
  clearFields: readonly string[] = []
): Promise<void> => {
  if (!db) throw new Error('DB not initialized');
  const ref = doc(db, COLLECTION, id);
  const cleared = Object.fromEntries(clearFields.map((field) => [field, deleteField()]));
  await updateDoc(ref, { ...data, ...cleared, updatedAt: new Date().toISOString() });
};

const deleteAppointment = async (id: string): Promise<void> => {
  if (!db) throw new Error('DB not initialized');
  await deleteDoc(doc(db, COLLECTION, id));
};

/**
 * Cotizaciones (ServiceRecord con status='Cotizacion') de un vehículo, de la más reciente a la más vieja.
 */
const getQuotesForVehicle = async (vehicleId: string): Promise<ServiceRecord[]> => {
  if (!db || !vehicleId) return [];
  const q = query(
    collection(db, 'serviceRecords'),
    where('vehicleId', '==', vehicleId),
    where('status', '==', 'Cotizacion'),
    orderBy('serviceDate', 'desc')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceRecord));
};

/**
 * Vehículos por placa sin descargar la colección: primero la placa exacta (con sus formas guardadas: normalizada, con
 * guion o con espacio) y después las que EMPIEZAN con lo escrito en su forma normalizada. Una placa vieja guardada con
 * guiones solo aparece con la placa completa.
 */
const searchVehiclesByPlate = async (raw: string): Promise<Vehicle[]> => {
  if (!db) return [];
  const normalized = normalizePlate(raw);
  if (!normalized) return [];
  const candidates = plateLookupCandidates(raw);

  const [exactSnap, prefixSnap] = await Promise.all([
    candidates.length
      ? getDocs(query(collection(db, 'vehicles'), where('licensePlate', 'in', candidates), limit(10)))
      : null,
    getDocs(
      query(
        collection(db, 'vehicles'),
        where('licensePlate', '>=', normalized),
        where('licensePlate', '<', `${normalized}`),
        orderBy('licensePlate', 'asc'),
        limit(PLATE_PREFIX_LIMIT)
      )
    ),
  ]);

  const found = new Map<string, Vehicle>();
  for (const d of [...(exactSnap?.docs ?? []), ...prefixSnap.docs]) {
    if (!found.has(d.id)) found.set(d.id, { id: d.id, ...d.data() } as Vehicle);
  }
  return [...found.values()];
};

// ── Exports ───────────────────────────────────────────────────────────────────

export const agendaService = {
  onAppointmentsInRange,
  onAppointmentsFrom,
  onScheduledServicesUpdate,
  createAppointment,
  updateAppointment,
  deleteAppointment,
  getQuotesForVehicle,
  searchVehiclesByPlate,
};
