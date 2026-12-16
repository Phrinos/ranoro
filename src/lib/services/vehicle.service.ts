// src/lib/services/vehicle.service.ts

import {
  collection,
  onSnapshot,
  doc,
  getDoc,
  addDoc,
  updateDoc,
  deleteDoc as fbDeleteDoc,
  query,
  getDocs,
  where,
  limit,
  getDocFromServer,
  getDocsFromServer,
  runTransaction,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { Vehicle } from "@/types";
import { cleanObjectForFirestore } from '../forms';
import { VEHICLE_COLLECTION } from '../vehicle-constants';
import { normalizePlate } from '../vehicles/plate';
import { plateLookupCandidates } from '../vehicles/plate-lookup';
import { VehicleRuleError } from '../vehicles/errors';
import { addModel, normalizeMakeName, removeModel, renameModel, sameCatalogName, type CatalogMake } from '../vehicles/catalog';

// ── Vehículos ────────────────────────────────────────────────────────────────
const onVehiclesUpdate = (
    callback: (vehicles: Vehicle[]) => void,
    onError?: (error: unknown) => void
): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, "vehicles"));
    return onSnapshot(q, (snapshot) => {
        const vehicles = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Vehicle));
        vehicles.sort((a, b) => {
            const dateA = a.lastServiceDate ? new Date(a.lastServiceDate).getTime() : 0;
            const dateB = b.lastServiceDate ? new Date(b.lastServiceDate).getTime() : 0;
            return dateB - dateA;
        });
        callback(vehicles);
    }, (error) => {
        console.warn("Error listening to vehicles:", error);
        onError?.(error);
    });
};

const onVehicleDocUpdate = (
    id: string,
    callback: (vehicle: Vehicle | null) => void,
    onError?: (error: unknown) => void
): (() => void) => {
    if (!db || !id) return () => {};
    return onSnapshot(doc(db, "vehicles", id), (docSnap) => {
        callback(docSnap.exists() ? ({ id: docSnap.id, ...docSnap.data() } as Vehicle) : null);
    }, (error) => {
        console.warn(`Error listening to vehicle ${id}:`, error);
        onError?.(error);
    });
};


const getVehicleById = async (id: string): Promise<Vehicle | undefined> => {
    if (!db) return undefined;
    const docSnap = await getDoc(doc(db, "vehicles", id));
    return docSnap.exists() ? { id: docSnap.id, ...docSnap.data() } as Vehicle : undefined;
};

const describeVehicle = (vehicle: Partial<Vehicle>): string => {
    const car = [vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(' ');
    const owner = vehicle.ownerName?.trim();
    return [car, owner ? `de ${owner}` : ''].filter(Boolean).join(' ') || 'sin datos';
};

// Los chequeos que protegen una escritura leen del servidor: con la caché persistente, un getDocs sin red puede
// contestar con datos viejos y dejar pasar un duplicado o un borrado.
const findOtherVehicleWithPlate = async (rawPlate: string, ownId?: string): Promise<Vehicle | null> => {
    const candidates = plateLookupCandidates(rawPlate);
    if (candidates.length === 0) return null;
    const snapshot = await getDocsFromServer(
        query(collection(db, "vehicles"), where("licensePlate", "in", candidates), limit(5))
    );
    const match = snapshot.docs.find((d) => d.id !== ownId);
    return match ? ({ id: match.id, ...match.data() } as Vehicle) : null;
};

// La placa se guarda normalizada y no se permite dar de alta (ni cambiar a) una placa que ya tiene otro vehículo.
// Al editar sin cambiar la placa no se vuelve a revisar: los duplicados viejos se deben poder corregir.
const prepareVehicleData = async (data: Partial<Vehicle>, id?: string): Promise<Partial<Vehicle>> => {
    const { id: _ignoredId, ...rest } = data;
    if (rest.licensePlate === undefined) return rest;

    const plate = normalizePlate(rest.licensePlate);
    if (plate.length < 3) throw new VehicleRuleError("La placa debe tener al menos 3 letras o números.");

    if (id) {
        const current = await getDocFromServer(doc(db, "vehicles", id));
        if (!current.exists()) throw new VehicleRuleError("Este vehículo ya no existe; recarga la página.");
        if (normalizePlate(current.data().licensePlate) === plate) return { ...rest, licensePlate: plate };
    }

    const other = await findOtherVehicleWithPlate(rest.licensePlate, id);
    if (other) {
        throw new VehicleRuleError(
            `La placa ${plate} ya está registrada en otro vehículo (${describeVehicle(other)}). ` +
            "Selecciona ese vehículo en lugar de registrarlo de nuevo, o corrige la placa."
        );
    }
    return { ...rest, licensePlate: plate };
};

const saveVehicle = async (data: Partial<Vehicle>, id?: string): Promise<Vehicle> => {
    if (!db) throw new Error("Database not initialized.");
    const payload = cleanObjectForFirestore(await prepareVehicleData(data, id));
    if (id) {
        const vehicleRef = doc(db, 'vehicles', id);
        await updateDoc(vehicleRef, payload);
        const updatedDoc = await getDoc(vehicleRef);
        if (!updatedDoc.exists()) throw new Error("Failed to retrieve updated vehicle");
        return { id, ...updatedDoc.data() } as Vehicle;
    }
    const docRef = await addDoc(collection(db, 'vehicles'), payload);
    const newDoc = await getDoc(docRef);
    if (!newDoc.exists()) throw new Error("Failed to create or retrieve new vehicle");
    return { id: docRef.id, ...newDoc.data() } as Vehicle;
};

const addVehicle = (data: Partial<Vehicle>): Promise<Vehicle> => saveVehicle(data);

const deleteVehicle = async (id: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    const [services, appointments] = await Promise.all([
        getDocsFromServer(query(collection(db, "serviceRecords"), where("vehicleId", "==", id), limit(1))),
        getDocsFromServer(query(collection(db, "appointments"), where("vehicleId", "==", id), limit(1))),
    ]);
    if (!services.empty) {
        throw new VehicleRuleError("Este vehículo tiene órdenes de servicio o cotizaciones; no se puede eliminar.");
    }
    if (!appointments.empty) {
        throw new VehicleRuleError("Este vehículo tiene citas en la agenda; no se puede eliminar.");
    }
    await fbDeleteDoc(doc(db, "vehicles", id));
};

// ── Catálogo de marcas y modelos (vehicleData/{MARCA}) ────────────────────

const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
let catalogCache: { loadedAt: number; promise: Promise<CatalogMake[]> } | null = null;

const invalidateVehicleCatalog = () => {
    catalogCache = null;
};

const getVehicleCatalog = async (): Promise<CatalogMake[]> => {
    if (!db) return [];
    const snapshot = await getDocs(collection(db, VEHICLE_COLLECTION));
    return snapshot.docs.map((d) => {
        const models = d.data().models;
        return { make: d.id, models: Array.isArray(models) ? models : [] };
    });
};

// El formulario de vehículo se abre muchas veces: comparte una sola lectura del catálogo por unos minutos.
const getVehicleCatalogCached = (): Promise<CatalogMake[]> => {
    if (catalogCache && Date.now() - catalogCache.loadedAt < CATALOG_CACHE_TTL_MS) return catalogCache.promise;
    const promise = getVehicleCatalog().catch((error) => {
        catalogCache = null;
        throw error;
    });
    catalogCache = { loadedAt: Date.now(), promise };
    return promise;
};

const createNewMake = async (makeName: string): Promise<string> => {
    if (!db) throw new Error("Database not initialized.");
    const make = normalizeMakeName(makeName);
    const existing = await getDocsFromServer(collection(db, VEHICLE_COLLECTION));
    const clash = existing.docs.find((d) => sameCatalogName(d.id, make));
    if (clash) throw new VehicleRuleError(`La marca ${clash.id} ya existe.`);

    const makeRef = doc(db, VEHICLE_COLLECTION, make);
    await runTransaction(db, async (tx) => {
        const snap = await tx.get(makeRef);
        if (snap.exists()) throw new VehicleRuleError(`La marca ${make} ya existe.`);
        tx.set(makeRef, { models: [] });
    });
    invalidateVehicleCatalog();
    return make;
};

const deleteMake = async (makeName: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    await fbDeleteDoc(doc(db, VEHICLE_COLLECTION, makeName));
    invalidateVehicleCatalog();
};

const updateMakeModels = async (makeName: string, change: (models: unknown[]) => unknown[]): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    const makeRef = doc(db, VEHICLE_COLLECTION, makeName);
    await runTransaction(db, async (tx) => {
        const snap = await tx.get(makeRef);
        if (!snap.exists()) throw new VehicleRuleError(`La marca ${makeName} ya no existe; recarga el catálogo.`);
        const models = snap.data().models;
        tx.update(makeRef, { models: change(Array.isArray(models) ? models : []) });
    });
    invalidateVehicleCatalog();
};

const addMakeModel = (makeName: string, modelName: string): Promise<void> =>
    updateMakeModels(makeName, (models) => addModel(models, modelName));

const renameMakeModel = (makeName: string, oldName: string, newName: string): Promise<void> =>
    updateMakeModels(makeName, (models) => renameModel(models, oldName, newName));

const deleteMakeModel = (makeName: string, modelName: string): Promise<void> =>
    updateMakeModels(makeName, (models) => removeModel(models, modelName));

export const vehicleService = {
  onVehiclesUpdate,
  onVehicleDocUpdate,
  getVehicleById,
  addVehicle,
  saveVehicle,
  deleteVehicle,
  getVehicleCatalog,
  getVehicleCatalogCached,
  createNewMake,
  deleteMake,
  addMakeModel,
  renameMakeModel,
  deleteMakeModel,
};
