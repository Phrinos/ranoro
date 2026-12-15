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
  serverTimestamp,
  setDoc,
  limit,
  getCountFromServer,
  getDocFromServer,
  getDocsFromServer,
  orderBy,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { InventoryItem, ServiceTypeRecord, InventoryCategory, Supplier, Vehicle } from "@/types";
import { cleanObjectForFirestore } from '../forms';
import { VEHICLE_COLLECTION, MASTER_CATALOG_COLLECTION } from '../vehicle-constants';
import { normalizePlate } from '../vehicles/plate';
import { plateLookupCandidates } from '../vehicles/plate-lookup';
import { VehicleRuleError } from '../vehicles/errors';
import { addModel, normalizeMakeName, removeModel, renameModel, sameCatalogName, type CatalogMake } from '../vehicles/catalog';
import type { CashActor } from '../finance-reversal';
import { round2, toNumber } from '../money';
import { PosError } from '../pos/errors';
import { isArchivedItem, itemStock, roundQty } from '../pos/inventory-math';
import { logAudit } from './admin.service';

type Loose = Record<string, unknown>;
export type InventoryDoc = Loose & { id: string };

function requireActor(actor: CashActor | null | undefined): CashActor {
  if (!actor?.id) throw new PosError('NO_ACTOR', 'No hay sesión activa.');
  return { id: actor.id, name: actor.name ?? '' };
}

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

// ── Artículos ────────────────────────────────────────────────────────────────
/** Forma vieja (InventoryItem) para el tablero y el editor de órdenes. Los archivados no aparecen (antes se borraban). */
function toLegacyItem(id: string, data: Loose): InventoryItem {
  return {
    id,
    name: String(data.name ?? ''),
    category: String(data.category ?? ''),
    supplier: String(data.supplierName ?? data.supplier ?? ''),
    sku: data.sku as string | undefined,
    brand: data.brand as string | undefined,
    isService: data.isService === true,
    unitType: data.unitType as string | undefined,
    description: data.description as string | undefined,
    quantity: itemStock(data),
    unitPrice: toNumber(data.costPrice ?? data.unitPrice),
    sellingPrice: toNumber(data.salePrice ?? data.sellingPrice),
    lowStockThreshold: toNumber(data.lowStockThreshold ?? 5),
  };
}

const onItemsUpdate = (callback: (items: InventoryItem[]) => void, onError?: (error: unknown) => void): (() => void) => {
    if (!db) return () => {};
    return onSnapshot(collection(db, "inventoryItems"), (snapshot) => {
        callback(snapshot.docs.filter((d) => !isArchivedItem(d.data())).map((d) => toLegacyItem(d.id, d.data())));
    }, onError);
};

const onItemsUpdatePromise = async (): Promise<InventoryItem[]> => {
    if (!db) return [];
    const snapshot = await getDocs(collection(db, "inventoryItems"));
    return snapshot.docs.filter((d) => !isArchivedItem(d.data())).map((d) => toLegacyItem(d.id, d.data()));
};

/** Catálogo crudo del punto de venta (incluye archivados: la pantalla decide si los muestra). */
const onItemDocsUpdate = (callback: (docs: InventoryDoc[]) => void, onError?: (error: Error) => void): (() => void) =>
  onSnapshot(
    query(collection(db, 'inventoryItems'), orderBy('name')),
    (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as Loose), id: d.id }))),
    (err) => {
      console.warn('[inventoryItems]', err.message);
      onError?.(err);
    },
  );

/** Lectura única del catálogo sin archivados (para buscadores que no reciben la lista). */
const getActiveItemDocs = async (): Promise<InventoryDoc[]> => {
  const snap = await getDocs(query(collection(db, 'inventoryItems'), orderBy('name')));
  return snap.docs.map((d) => ({ ...(d.data() as Loose), id: d.id })).filter((d) => !isArchivedItem(d));
};

export interface ItemInput {
  name: string;
  category: string;
  isService: boolean;
  costPrice: number;
  salePrice: number;
  lowStockThreshold?: number | null;
  unitType?: string | null;
  sku?: string | null;
  brand?: string | null;
  description?: string | null;
  supplierId?: string | null;
  supplierName?: string | null;
  /** Solo al crear: existencia inicial. Después, el stock cambia con compras, ventas y `adjustStock`. */
  stock?: number | null;
}

function cleanItemInput(input: ItemInput): Loose {
  const name = isNonEmptyString(input.name) ? input.name.trim() : '';
  if (!name) throw new PosError('INVALID', 'El nombre es obligatorio.');
  const costPrice = round2(toNumber(input.costPrice));
  const salePrice = round2(toNumber(input.salePrice));
  if (costPrice < 0 || salePrice < 0) throw new PosError('INVALID', 'Los precios no pueden ser negativos.');
  const supplierId = isNonEmptyString(input.supplierId) && input.supplierId !== 'none' ? input.supplierId : '';
  return {
    name,
    category: isNonEmptyString(input.category) ? input.category.trim() : '',
    isService: input.isService === true,
    costPrice,
    salePrice,
    lowStockThreshold: input.isService ? 0 : roundQty(Math.max(0, toNumber(input.lowStockThreshold))),
    unitType: input.unitType ?? '',
    sku: input.sku?.trim() ?? '',
    brand: input.brand?.trim() ?? '',
    description: input.description?.trim() ?? '',
    supplierId,
    supplierName: supplierId ? (input.supplierName?.trim() ?? '') : '',
  };
}

/**
 * Crea o edita un artículo (POS-14, POS-16, POS-26). Al editar NUNCA escribe `stock`: dos pestañas abiertas pisarían
 * una venta hecha entre medio; el conteo físico va por `adjustStock`.
 */
const saveItem = async (input: ItemInput, id: string | undefined, actorInput: CashActor | null): Promise<string> => {
  const actor = requireActor(actorInput);
  const data = cleanItemInput(input);
  if (id) {
    await updateDoc(doc(db, 'inventoryItems', id), cleanObjectForFirestore({ ...data, updatedAt: serverTimestamp() }));
    await logAudit('Editar', `Editó el artículo «${String(data.name)}».`, { entityType: 'Inventario', entityId: id, userId: actor.id, userName: actor.name });
    return id;
  }
  const stock = data.isService ? 0 : roundQty(Math.max(0, toNumber(input.stock)));
  const ref = doc(collection(db, 'inventoryItems'));
  const batch = writeBatch(db);
  batch.set(ref, cleanObjectForFirestore({ ...data, stock, isArchived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  if (stock > 0) {
    batch.set(doc(collection(db, 'inventoryMovements')), {
      itemId: ref.id,
      itemName: data.name,
      type: 'initial',
      quantityChanged: stock,
      date: new Date().toISOString(),
      userId: actor.id,
      userName: actor.name,
    });
  }
  await batch.commit();
  await logAudit('Crear', `Creó el artículo «${String(data.name)}»${stock > 0 ? ` con ${stock} en stock` : ''}.`, { entityType: 'Inventario', entityId: ref.id, userId: actor.id, userName: actor.name });
  return ref.id;
};

const addItem = async (data: Partial<InventoryItem>): Promise<InventoryItem> => {
    if (!db) throw new Error("Database not initialized.");
    const dataToSave = { ...cleanObjectForFirestore(data), isArchived: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    const docRef = await addDoc(collection(db, 'inventoryItems'), dataToSave);
    const docSnap = await getDoc(docRef);
    return { id: docSnap.id, ...docSnap.data() } as InventoryItem;
};

/**
 * Ajuste de inventario (POS-14): el conteo físico reemplaza al stock dentro de una transacción y queda un movimiento
 * `adjustment` con la diferencia, el motivo y el autor.
 */
const adjustStock = async (itemId: string, input: { counted: number; reason: string; actor: CashActor | null }): Promise<{ delta: number }> => {
  const actor = requireActor(input.actor);
  const counted = roundQty(toNumber(input.counted, NaN));
  if (!Number.isFinite(counted) || counted < 0) throw new PosError('INVALID', 'El conteo debe ser un número mayor o igual a 0.');
  const reason = isNonEmptyString(input.reason) ? input.reason.trim() : '';
  if (!reason) throw new PosError('INVALID', 'Escribe el motivo del ajuste.');
  const ref = doc(db, 'inventoryItems', itemId);
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new PosError('NOT_FOUND', 'El artículo ya no existe.');
    const data = snap.data() as Loose;
    if (data.isService === true) throw new PosError('INVALID', 'Un servicio no lleva stock.');
    const previous = itemStock(data);
    const delta = roundQty(counted - previous);
    if (delta === 0) return { delta, previous, name: String(data.name ?? '') };
    tx.update(ref, { stock: counted, updatedAt: serverTimestamp() });
    tx.set(doc(collection(db, 'inventoryMovements')), {
      itemId,
      itemName: String(data.name ?? ''),
      type: 'adjustment',
      quantityChanged: delta,
      previousStock: previous,
      newStock: counted,
      reason,
      date: new Date().toISOString(),
      userId: actor.id,
      userName: actor.name,
    });
    return { delta, previous, name: String(data.name ?? '') };
  });
  if (result.delta !== 0) {
    await logAudit('Editar', `Ajustó el stock de «${result.name}» de ${result.previous} a ${counted} (${result.delta > 0 ? '+' : ''}${result.delta}). Motivo: ${reason}`, {
      entityType: 'Inventario',
      entityId: itemId,
      userId: actor.id,
      userName: actor.name,
    });
  }
  return { delta: result.delta };
};

/** POS-13: un artículo no se borra (lo citan ventas, compras y órdenes); se archiva y deja de ofrecerse. */
const setItemArchived = async (itemId: string, archived: boolean, actorInput: CashActor | null): Promise<void> => {
  const actor = requireActor(actorInput);
  const ref = doc(db, 'inventoryItems', itemId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new PosError('NOT_FOUND', 'El artículo ya no existe.');
  await updateDoc(ref, {
    isArchived: archived,
    archivedAt: archived ? new Date().toISOString() : null,
    archivedBy: archived ? { userId: actor.id, userName: actor.name } : null,
    updatedAt: serverTimestamp(),
  });
  await logAudit(archived ? 'Archivar' : 'Restaurar', `${archived ? 'Archivó' : 'Restauró'} el artículo «${String(snap.get('name') ?? '')}».`, {
    entityType: 'Inventario',
    entityId: itemId,
    userId: actor.id,
    userName: actor.name,
  });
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

// ── Categorías ───────────────────────────────────────────────────────────────
// Los artículos guardan el NOMBRE de su categoría, no su id: renombrar arrastra a los artículos y borrar una en uso
// los dejaría huérfanos (POS-15).
const onCategoriesUpdate = (callback: (categories: InventoryCategory[]) => void, onError?: (error: Error) => void): (() => void) => {
    if (!db) return () => {};
    return onSnapshot(query(collection(db, "inventoryCategories"), orderBy('name')), (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryCategory)));
    }, (err) => {
        console.warn('[inventoryCategories]', err.message);
        onError?.(err);
    });
};

const onCategoriesUpdatePromise = async (): Promise<InventoryCategory[]> => {
    if (!db) return [];
    const snapshot = await getDocs(query(collection(db, "inventoryCategories")));
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryCategory));
};

const BATCH_LIMIT = 450;

const countItemsInCategory = async (name: string): Promise<number> =>
  (await getCountFromServer(query(collection(db, 'inventoryItems'), where('category', '==', name)))).data().count;

const categoryNameKey = (name: string) => name.trim().toLocaleLowerCase('es-MX');

const saveCategory = async (input: Omit<InventoryCategory, 'id'>, id: string | undefined, actorInput: CashActor | null): Promise<{ id: string; itemsRenamed: number }> => {
  const actor = requireActor(actorInput);
  const name = isNonEmptyString(input.name) ? input.name.trim() : '';
  if (!name) throw new PosError('INVALID', 'El nombre de la categoría es obligatorio.');
  const type = input.type === 'service' ? 'service' : 'product';
  const all = (await getDocs(collection(db, 'inventoryCategories'))).docs;
  const current = id ? all.find((d) => d.id === id) : undefined;
  if (id && !current) throw new PosError('NOT_FOUND', 'La categoría ya no existe.');
  const oldName = current ? String(current.get('name') ?? '') : '';
  const others = all.filter((d) => d.id !== id).map((d) => String(d.get('name') ?? ''));
  // Producción ya trae nombres repetidos: editar el tipo de uno de ellos sin cambiarle el nombre sigue permitido.
  if (name !== oldName && others.some((n) => categoryNameKey(n) === categoryNameKey(name))) {
    throw new PosError('IN_USE', `Ya existe la categoría «${name}».`);
  }

  if (!id) {
    const ref = await addDoc(collection(db, 'inventoryCategories'), { name, type });
    await logAudit('Crear', `Creó la categoría «${name}».`, { entityType: 'Inventario', entityId: ref.id, userId: actor.id, userName: actor.name });
    return { id: ref.id, itemsRenamed: 0 };
  }
  const ref = doc(db, 'inventoryCategories', id);
  await updateDoc(ref, { name, type });
  let itemsRenamed = 0;
  // Si otro documento conserva el nombre viejo, los artículos siguen siendo suyos: renombrar no se los lleva.
  if (oldName && oldName !== name && !others.includes(oldName)) {
    const items = await getDocs(query(collection(db, 'inventoryItems'), where('category', '==', oldName)));
    for (let i = 0; i < items.docs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      items.docs.slice(i, i + BATCH_LIMIT).forEach((d) => batch.update(d.ref, { category: name, updatedAt: serverTimestamp() }));
      await batch.commit();
    }
    itemsRenamed = items.size;
  }
  await logAudit('Editar', `Editó la categoría «${oldName}»${oldName !== name ? ` → «${name}» (${itemsRenamed} artículo(s) actualizados)` : ''}.`, {
    entityType: 'Inventario',
    entityId: id,
    userId: actor.id,
    userName: actor.name,
  });
  return { id, itemsRenamed };
};

const deleteCategory = async (id: string, actorInput: CashActor | null): Promise<void> => {
  const actor = requireActor(actorInput);
  const ref = doc(db, 'inventoryCategories', id);
  const current = await getDoc(ref);
  if (!current.exists()) return;
  const name = String(current.get('name') ?? '');
  const twin = name ? await getDocs(query(collection(db, 'inventoryCategories'), where('name', '==', name), limit(2))) : null;
  const hasTwin = Boolean(twin?.docs.some((d) => d.id !== id));
  const inUse = name && !hasTwin ? await countItemsInCategory(name) : 0;
  if (inUse > 0) throw new PosError('IN_USE', `La categoría «${name}» la usan ${inUse} artículo(s): cámbialos de categoría antes de borrarla.`);
  await fbDeleteDoc(ref);
  await logAudit('Eliminar', `Borró la categoría «${name}».`, { entityType: 'Inventario', entityId: id, userId: actor.id, userName: actor.name });
};

// ── Proveedores ──────────────────────────────────────────────────────────────
const onSuppliersUpdate = (callback: (suppliers: Supplier[]) => void, onError?: (error: Error) => void): (() => void) => {
    if (!db) return () => {};
    return onSnapshot(query(collection(db, "suppliers"), orderBy('name')), (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Supplier)));
    }, (err) => {
        console.warn('[suppliers]', err.message);
        onError?.(err);
    });
};

const onSuppliersUpdatePromise = async (): Promise<Supplier[]> => {
    if (!db) return [];
    const snapshot = await getDocs(query(collection(db, "suppliers")));
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Supplier));
};

export type SupplierInput = Omit<Supplier, 'id' | 'debtAmount'>;

/** La deuda (`debtAmount`) solo la mueven compras a crédito, pagos y anulaciones: el formulario nunca la escribe. */
const saveSupplier = async (input: SupplierInput, id: string | undefined, actorInput: CashActor | null): Promise<string> => {
  const actor = requireActor(actorInput);
  const name = isNonEmptyString(input.name) ? input.name.trim() : '';
  if (!name) throw new PosError('INVALID', 'El nombre del proveedor es obligatorio.');
  const data = cleanObjectForFirestore({
    name,
    contactPerson: input.contactPerson?.trim() ?? '',
    phone: input.phone?.trim() ?? '',
    email: input.email?.trim() ?? '',
    address: input.address?.trim() ?? '',
    rfc: input.rfc?.trim().toUpperCase() ?? '',
    taxRegime: input.taxRegime?.trim() ?? '',
    description: input.description?.trim() ?? '',
    updatedAt: serverTimestamp(),
  });
  if (id) {
    await updateDoc(doc(db, 'suppliers', id), data);
    await logAudit('Editar', `Editó el proveedor «${name}».`, { entityType: 'Proveedor', entityId: id, userId: actor.id, userName: actor.name });
    return id;
  }
  const ref = await addDoc(collection(db, 'suppliers'), { ...data, debtAmount: 0, createdAt: serverTimestamp() });
  await logAudit('Crear', `Registró el proveedor «${name}».`, { entityType: 'Proveedor', entityId: ref.id, userId: actor.id, userName: actor.name });
  return ref.id;
};

/** Con saldo por pagar no se borra; sus compras conservan el nombre, así que el historial no se pierde. */
const deleteSupplier = async (id: string, actorInput: CashActor | null): Promise<void> => {
  const actor = requireActor(actorInput);
  const ref = doc(db, 'suppliers', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const debt = round2(toNumber(snap.get('debtAmount')));
  if (debt > 0) throw new PosError('IN_USE', 'El proveedor tiene saldo por pagar: liquida o anula sus cuentas antes de borrarlo.');
  await fbDeleteDoc(ref);
  await logAudit('Eliminar', `Borró el proveedor «${String(snap.get('name') ?? '')}».`, { entityType: 'Proveedor', entityId: id, userId: actor.id, userName: actor.name });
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
  onItemsUpdate,
  onItemsUpdatePromise,
  onItemDocsUpdate,
  getActiveItemDocs,
  saveItem,
  addItem,
  adjustStock,
  setItemArchived,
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
  onOilsCatalogUpdate,
  saveOilsCatalog,
  // Part Types Catalog
  onPartTypesCatalogUpdate,
  savePartType,
  deletePartType,
};
