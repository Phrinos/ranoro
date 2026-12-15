// src/lib/services/inventory.service.ts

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
  type WriteBatch,
  serverTimestamp,
  setDoc,
  limit,
  getCountFromServer,
  increment,
  getDocFromServer,
  getDocsFromServer,
  runTransaction,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { InventoryItem, ServiceTypeRecord, InventoryCategory, Supplier, Vehicle, MonthlyFixedExpense, ServiceItem } from "@/types";
import { cleanObjectForFirestore } from '../forms';
import { VEHICLE_COLLECTION, MASTER_CATALOG_COLLECTION } from '../vehicle-constants';
import { normalizePlate } from '../vehicles/plate';
import { plateLookupCandidates } from '../vehicles/plate-lookup';
import { VehicleRuleError } from '../vehicles/errors';
import { addModel, normalizeMakeName, removeModel, renameModel, sameCatalogName, type CatalogMake } from '../vehicles/catalog';

const getDocById = async (collectionName: string, id: string): Promise<any> => {
    if (!db) throw new Error("Database not initialized.");
    const docRef = doc(db, collectionName, id);
    const docSnap = await getDoc(docRef);
    return docSnap.exists() ? { id: docSnap.id, ...docSnap.data() } : null;
};

const onItemsUpdate = (callback: (items: InventoryItem[]) => void, onError?: (error: unknown) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, "inventoryItems"));
    return onSnapshot(q, (snapshot) => {
        // Normalize PosInventoryItem fields to InventoryItem fields
        callback(snapshot.docs.map(d => {
            const data = d.data();
            return {
                id: d.id,
                name: data.name ?? '',
                category: data.category ?? '',
                supplier: data.supplierName ?? data.supplier ?? '',
                sku: data.sku,
                brand: data.brand,
                isService: data.isService ?? false,
                unitType: data.unitType,
                description: data.description,
                quantity: Number(data.stock ?? data.quantity ?? 0),
                unitPrice: Number(data.costPrice ?? data.unitPrice ?? 0),
                sellingPrice: Number(data.salePrice ?? data.sellingPrice ?? 0),
                lowStockThreshold: Number(data.lowStockThreshold ?? 5),
            } as InventoryItem;
        }));
    }, onError);
};

const onItemsUpdatePromise = async (): Promise<InventoryItem[]> => {
    if (!db) return [];
    const snapshot = await getDocs(query(collection(db, "inventoryItems")));
    return snapshot.docs.map(d => {
        const data = d.data();
        return {
            id: d.id,
            name: data.name ?? '',
            category: data.category ?? '',
            supplier: data.supplierName ?? data.supplier ?? '',
            sku: data.sku,
            brand: data.brand,
            isService: data.isService ?? false,
            unitType: data.unitType,
            description: data.description,
            quantity: Number(data.stock ?? data.quantity ?? 0),
            unitPrice: Number(data.costPrice ?? data.unitPrice ?? 0),
            sellingPrice: Number(data.salePrice ?? data.sellingPrice ?? 0),
            lowStockThreshold: Number(data.lowStockThreshold ?? 5),
        } as InventoryItem;
    });
};

const saveItem = async (data: Partial<InventoryItem>, id?: string): Promise<InventoryItem> => {
    if (!db) throw new Error("Database not initialized.");
    const dataToSave = { ...cleanObjectForFirestore(data), updatedAt: serverTimestamp() };
    if (id) {
        await updateDoc(doc(db, 'inventoryItems', id), dataToSave);
        const updatedDoc = await getDoc(doc(db, 'inventoryItems', id));
        if (!updatedDoc.exists()) throw new Error("Failed to retrieve updated item.");
        return { ...updatedDoc.data(), id } as InventoryItem;
    } else {
        const docRef = await addDoc(collection(db, 'inventoryItems'), { ...dataToSave, createdAt: serverTimestamp() });
        const newDoc = await getDoc(docRef);
        return { ...newDoc.data(), id: docRef.id } as InventoryItem;
    }
};

const addItem = async (data: Partial<InventoryItem>): Promise<InventoryItem> => {
    if (!db) throw new Error("Database not initialized.");
    const dataToSave = { ...cleanObjectForFirestore(data), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    const docRef = await addDoc(collection(db, 'inventoryItems'), dataToSave);
    const docSnap = await getDoc(docRef);
    return { id: docSnap.id, ...docSnap.data() } as InventoryItem;
};


const deleteItem = async (id: string): Promise<void> => {
  if (!db) throw new Error("Database not initialized.");
  await fbDeleteDoc(doc(db, "inventoryItems", id));
};

const updateInventoryStock = async (
    batch: WriteBatch,
    items: { id: string; quantity: number; unitPrice?: number; sellingPrice?: number }[],
    operation: 'add' | 'subtract'
) => {
    if (!db) throw new Error("Database not initialized.");

    // Aggregating by ID to prevent batch overwrites for duplicate items
    const aggregatedItems = items.reduce((acc, item) => {
        if (!item.id) {
            console.warn('updateInventoryStock received an item without an ID. Skipping.', item);
            return acc;
        }
        if (!acc[item.id]) {
            acc[item.id] = { ...item, quantity: 0 };
        }
        acc[item.id].quantity += item.quantity;
        if (item.unitPrice !== undefined) acc[item.id].unitPrice = item.unitPrice;
        if (item.sellingPrice !== undefined) acc[item.id].sellingPrice = item.sellingPrice;
        return acc;
    }, {} as Record<string, typeof items[0]>);

    const itemUpdates = Object.values(aggregatedItems).map(async (item) => {
        // inventoryItems uses 'stock' field, not 'quantity'
        const itemRef = doc(db, 'inventoryItems', item.id);
        const itemDoc = await getDoc(itemRef);

        if (itemDoc.exists()) {
            const incrementValue = operation === 'add' ? item.quantity : -item.quantity;
            const updateData: any = {
                stock: increment(incrementValue),  // 'stock' is the field in inventoryItems
                updatedAt: serverTimestamp()
            };
            // costPrice ← unitPrice, salePrice ← sellingPrice
            if (item.unitPrice !== undefined) updateData.costPrice = item.unitPrice;
            if (item.sellingPrice !== undefined) updateData.salePrice = item.sellingPrice;
            batch.update(itemRef, updateData);
        } else {
            console.warn(`Item ${item.id} not found in inventoryItems. Cannot update stock.`);
        }
    });

    await Promise.all(itemUpdates);
};


const getSuppliesCostForItem = (
    serviceItem: ServiceItem,
    inventory: InventoryItem[]
): number => {
    if (!serviceItem.suppliesUsed || serviceItem.suppliesUsed.length === 0) {
        return 0;
    }
    const inventoryMap = new Map(inventory.map(i => [i.id, i.unitPrice]));
    return serviceItem.suppliesUsed.reduce((totalCost, supply) => {
        const cost = inventoryMap.get((supply as any).supplyId) ?? supply.unitPrice ?? 0;
        return totalCost + (cost || 0) * (supply.quantity ?? 0);
    }, 0);
};

const onServiceTypesUpdate = (callback: (types: ServiceTypeRecord[]) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, "serviceTypes"));
    return onSnapshot(q, (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ServiceTypeRecord)));
    });
};

const onServiceTypesUpdatePromise = async (): Promise<ServiceTypeRecord[]> => {
    if (!db) return [];
    const snapshot = await getDocs(query(collection(db, "serviceTypes")));
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ServiceTypeRecord));
};

const saveServiceType = async (data: Omit<ServiceTypeRecord, 'id'>, id?: string): Promise<ServiceTypeRecord> => {
    if (!db) throw new Error("Database not initialized.");
    if (id) {
        await updateDoc(doc(db, 'serviceTypes', id), data as any);
        return { id, ...data };
    } else {
        const docRef = await addDoc(collection(db, 'serviceTypes'), data as any);
        return { id: docRef.id, ...data };
    }
};

const deleteServiceType = async (id: string): Promise<void> => {
  if (!db) throw new Error("Database not initialized.");
  await fbDeleteDoc(doc(db, "serviceTypes", id));
};


const onCategoriesUpdate = (callback: (categories: InventoryCategory[]) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, "inventoryCategories"));
    return onSnapshot(q, (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryCategory)));
    });
};

const onCategoriesUpdatePromise = async (): Promise<InventoryCategory[]> => {
    if (!db) return [];
    const snapshot = await getDocs(query(collection(db, "inventoryCategories")));
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryCategory));
};

const saveCategory = async (data: Omit<InventoryCategory, 'id'>, id?: string): Promise<InventoryCategory> => {
    if (!db) throw new Error("Database not initialized.");
    if (id) {
        await updateDoc(doc(db, 'inventoryCategories', id), data as any);
        return { id, ...data };
    } else {
        const docRef = await addDoc(collection(db, 'inventoryCategories'), data as any);
        return { id: docRef.id, ...data };
    }
};

const deleteCategory = async (id: string): Promise<void> => {
  if (!db) throw new Error("Database not initialized.");
  await fbDeleteDoc(doc(db, "inventoryCategories", id));
};

const onSuppliersUpdate = (callback: (suppliers: Supplier[]) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, "suppliers"));
    return onSnapshot(q, (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Supplier)));
    });
};

const onSuppliersUpdatePromise = async (): Promise<Supplier[]> => {
    if (!db) return [];
    const snapshot = await getDocs(query(collection(db, "suppliers")));
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Supplier));
};

const saveSupplier = async (data: Omit<Supplier, 'id'>, id?: string): Promise<Supplier> => {
    if (!db) throw new Error("Database not initialized.");
    if (id) {
        await updateDoc(doc(db, 'suppliers', id), data as any);
        return { id, ...data };
    } else {
        const docRef = await addDoc(collection(db, 'suppliers'), data as any);
        return { id: docRef.id, ...data };
    }
};

const deleteSupplier = async (id: string): Promise<void> => {
  if (!db) throw new Error("Database not initialized.");
  await fbDeleteDoc(doc(db, "suppliers", id));
};

const getVehicleCount = async (): Promise<number> => {
    if (!db) return 0;
    const coll = collection(db, "vehicles");
    const snapshot = await getCountFromServer(coll);
    return snapshot.data().count;
};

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

const onVehiclesUpdatePromise = async (): Promise<Vehicle[]> => {
    if (!db) return [];
    const snapshot = await getDocs(query(collection(db, "vehicles")));
    const vehicles = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Vehicle));
    return vehicles.sort((a, b) => {
        const dateA = a.lastServiceDate ? new Date(a.lastServiceDate).getTime() : 0;
        const dateB = b.lastServiceDate ? new Date(b.lastServiceDate).getTime() : 0;
        return dateB - dateA;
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

const getVehicleDocRef = (id: string) => {
    if (!db) throw new Error("Database not initialized.");
    return doc(db, 'vehicles', id);
}

// Un vehículo con órdenes (o cotizaciones) o con citas no se borra: esas órdenes quedarían apuntando a un
// vehicleId inexistente y completeService/saveService (Entregado) fallarían al actualizar vehicles/{id}, abortando
// el cobro completo (CAT-V01). La fusión de duplicados con historial es otra operación, todavía pendiente.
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

const onFixedExpensesUpdate = (callback: (expenses: MonthlyFixedExpense[]) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, "fixedMonthlyExpenses"));
    return onSnapshot(q, (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as MonthlyFixedExpense)));
    });
};

const saveFixedExpense = async (data: Omit<MonthlyFixedExpense, 'id'>, id?: string): Promise<MonthlyFixedExpense> => {
    if (!db) throw new Error("Database not initialized.");
    if (id) {
        await updateDoc(doc(db, 'fixedMonthlyExpenses', id), data as any);
        return { id, ...data } as MonthlyFixedExpense;
    } else {
        const docRef = await addDoc(collection(db, 'fixedMonthlyExpenses'), data as any);
        return { id: docRef.id, ...data } as MonthlyFixedExpense;
    }
};

const deleteFixedExpense = async (id: string): Promise<void> => {
  if (!db) throw new Error("Database not initialized.");
  await fbDeleteDoc(doc(db, "fixedMonthlyExpenses", id));
};

const onVehicleDataUpdate = (callback: (data: any[]) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, VEHICLE_COLLECTION));
    return onSnapshot(q, (snapshot) => {
      callback(snapshot.docs.map(doc => ({ make: doc.id, ...doc.data() })));
    });
};

const onVehicleMakeDataUpdate = (make: string, callback: (data: any | null) => void): (() => void) => {
    if (!db) return () => {};
    // Ensure make is properly capitalized/trimmed if needed, or matched exactly as stored.
    // Assuming 'make' here matches the document ID stored in Firestore.
    const docRef = doc(db, VEHICLE_COLLECTION, make);
    return onSnapshot(docRef, (docSnap) => {
        callback(docSnap.exists() ? { make: docSnap.id, ...docSnap.data() } : null);
    });
};

// --- Master Catalog Dedicados ---

const onMasterVehicleDataUpdate = (callback: (data: any[]) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, MASTER_CATALOG_COLLECTION));
    return onSnapshot(q, (snapshot) => {
      callback(snapshot.docs.map(doc => ({ make: doc.id, ...doc.data() })));
    });
};

const createMasterMake = async (makeName: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    const makeRef = doc(db, MASTER_CATALOG_COLLECTION, makeName.toUpperCase().trim());
    await setDoc(makeRef, { models: [] }, { merge: false });
};

const renameMasterMake = async (oldName: string, newName: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    const oldRef = doc(db, MASTER_CATALOG_COLLECTION, oldName);
    const newRef = doc(db, MASTER_CATALOG_COLLECTION, newName.toUpperCase().trim());
    
    const snap = await getDoc(oldRef);
    if (!snap.exists()) throw new Error("Source make not found.");
    
    const data = snap.data();
    await setDoc(newRef, data);
    await fbDeleteDoc(oldRef);
};

const deleteMasterMake = async (makeName: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    await fbDeleteDoc(doc(db, MASTER_CATALOG_COLLECTION, makeName));
};

// ── Lista de Precios v2 — pricingGroups ────────────────────────────────────

const PRICING_GROUPS_COLLECTION = "pricingGroups";

const onPricingGroupsUpdate = (callback: (groups: any[]) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, PRICING_GROUPS_COLLECTION));
    return onSnapshot(q, (snapshot) => {
        callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
    });
};

const savePricingGroup = async (group: Partial<any>, id?: string): Promise<string> => {
    if (!db) throw new Error("Database not initialized.");
    const { id: _id, ...dataWithoutId } = group as any;
    const dataToSave = { ...cleanObjectForFirestore(dataWithoutId), updatedAt: serverTimestamp() };
    if (id) {
        await updateDoc(doc(db, PRICING_GROUPS_COLLECTION, id), dataToSave);
        return id;
    } else {
        const ref = await addDoc(collection(db, PRICING_GROUPS_COLLECTION), { ...dataToSave, createdAt: serverTimestamp() });
        return ref.id;
    }
};

const deletePricingGroup = async (id: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    await fbDeleteDoc(doc(db, PRICING_GROUPS_COLLECTION, id));
};

// ── Oils Catalog (single doc: oilsCatalog/main) ───────────────────────────

const getOilsCatalog = async (): Promise<any[]> => {
    if (!db) return [];
    const snap = await getDoc(doc(db, "oilsCatalog", "main"));
    return snap.exists() ? (snap.data().oils ?? []) : [];
};

const onOilsCatalogUpdate = (callback: (oils: any[]) => void): (() => void) => {
    if (!db) return () => {};
    return onSnapshot(doc(db, "oilsCatalog", "main"), (snap) => {
        callback(snap.exists() ? (snap.data()?.oils ?? []) : []);
    });
};

const saveOilsCatalog = async (oils: any[]): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    await setDoc(doc(db, "oilsCatalog", "main"), { oils }, { merge: false });
};

// ── Part Types Catalog (collection: partTypesCatalog) ─────────────────────

const onPartTypesCatalogUpdate = (callback: (types: any[]) => void): (() => void) => {
    if (!db) return () => {};
    const q = query(collection(db, "partTypesCatalog"));
    return onSnapshot(q, (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
};

const savePartType = async (entry: any, id?: string): Promise<string> => {
    if (!db) throw new Error("Database not initialized.");
    const { id: _id, ...data } = entry;
    if (id) {
        await updateDoc(doc(db, "partTypesCatalog", id), data);
        return id;
    } else {
        const ref = await addDoc(collection(db, "partTypesCatalog"), data);
        return ref.id;
    }
};

const deletePartType = async (id: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    await fbDeleteDoc(doc(db, "partTypesCatalog", id));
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


export const inventoryService = {
  getDocById,
  onItemsUpdate,
  onItemsUpdatePromise,
  saveItem,
  addItem,
  deleteItem,
  updateInventoryStock,
  getSuppliesCostForItem,
  onServiceTypesUpdate,
  onServiceTypesUpdatePromise,
  saveServiceType,
  deleteServiceType,
  onCategoriesUpdate,
  onCategoriesUpdatePromise,
  saveCategory,
  deleteCategory,
  onSuppliersUpdate,
  onSuppliersUpdatePromise,
  saveSupplier,
  deleteSupplier,
  getVehicleCount,
  onVehiclesUpdate,
  onVehicleDocUpdate,
  onVehiclesUpdatePromise,
  getVehicleById,
  addVehicle,
  saveVehicle,
  deleteVehicle,
  getVehicleDocRef,
  onFixedExpensesUpdate,
  saveFixedExpense,
  deleteFixedExpense,
  onVehicleDataUpdate,
  onVehicleMakeDataUpdate,
  getVehicleCatalog,
  getVehicleCatalogCached,
  createNewMake,
  deleteMake,
  addMakeModel,
  renameMakeModel,
  deleteMakeModel,
  // Master Catalog
  onMasterVehicleDataUpdate,
  createMasterMake,
  renameMasterMake,
  deleteMasterMake,
  // Pricing Groups v2
  onPricingGroupsUpdate,
  savePricingGroup,
  deletePricingGroup,
  // Oils Catalog
  getOilsCatalog,
  onOilsCatalogUpdate,
  saveOilsCatalog,
  // Part Types Catalog
  onPartTypesCatalogUpdate,
  savePartType,
  deletePartType,
};
