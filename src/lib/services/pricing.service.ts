// src/lib/services/pricing.service.ts
// Lista de precios de mecánica (módulo apagado con features.mecanica=false): grupos, aceites e insumos.

import {
  collection,
  onSnapshot,
  doc,
  addDoc,
  updateDoc,
  deleteDoc as fbDeleteDoc,
  getDocs,
  getDocsFromServer,
  query,
  serverTimestamp,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { OilType, PartTypeCatalogEntry, PricingGroup } from '@/types';
import { cleanObjectForFirestore } from '../forms';
import {
  PricingRuleError,
  applyOilChanges,
  hasOilChanges,
  oilUsage,
  planPartTypeSeed,
  type OilChanges,
} from '../pricing/catalog';

const PRICING_GROUPS_COLLECTION = 'pricingGroups';
const OILS_DOC = 'main';

const onPricingGroupsUpdate = (callback: (groups: PricingGroup[]) => void): (() => void) => {
  if (!db) return () => {};
  return onSnapshot(query(collection(db, PRICING_GROUPS_COLLECTION)), (snapshot) => {
    callback(snapshot.docs.map((d) => ({ ...(d.data() as Omit<PricingGroup, 'id'>), id: d.id })));
  });
};

const savePricingGroup = async (group: Partial<PricingGroup>, id?: string): Promise<string> => {
  if (!db) throw new Error('Database not initialized.');
  const { id: _id, ...withoutId } = group;
  const dataToSave = { ...cleanObjectForFirestore(withoutId), updatedAt: serverTimestamp() };
  if (id) {
    await updateDoc(doc(db, PRICING_GROUPS_COLLECTION, id), dataToSave);
    return id;
  }
  const ref = await addDoc(collection(db, PRICING_GROUPS_COLLECTION), { ...dataToSave, createdAt: serverTimestamp() });
  return ref.id;
};

const deletePricingGroup = async (id: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');
  await fbDeleteDoc(doc(db, PRICING_GROUPS_COLLECTION, id));
};

// Aceites: un solo documento (oilsCatalog/main) con el arreglo `oils`.
const onOilsCatalogUpdate = (callback: (oils: OilType[]) => void): (() => void) => {
  if (!db) return () => {};
  return onSnapshot(doc(db, 'oilsCatalog', OILS_DOC), (snap) => {
    const oils = snap.exists() ? snap.data()?.oils : [];
    callback(Array.isArray(oils) ? (oils as OilType[]) : []);
  });
};

/**
 * Guarda solo lo que el usuario cambió, fusionado por id dentro de una transacción que lee lo vigente: dos usuarios
 * que editan aceites distintos no se pisan. Un aceite que algún trabajo usa no se borra (CAT-16).
 */
const saveOilChanges = async (changes: OilChanges): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');
  if (!hasOilChanges(changes)) return;
  const database = db;
  if (changes.removedIds.length > 0) {
    const groups = await getDocsFromServer(query(collection(database, PRICING_GROUPS_COLLECTION)));
    const rows = groups.docs.map((d) => d.data() as Pick<PricingGroup, 'name' | 'services'>);
    for (const id of changes.removedIds) {
      const used = oilUsage(rows, id);
      if (used.length > 0) throw new PricingRuleError(`Ese aceite lo usan estos trabajos: ${used.join(', ')}. Quítalo de ahí antes de borrarlo.`);
    }
  }
  const ref = doc(database, 'oilsCatalog', OILS_DOC);
  await runTransaction(database, async (tx) => {
    const snap = await tx.get(ref);
    const stored = snap.exists() ? snap.data()?.oils : [];
    const merged = applyOilChanges(Array.isArray(stored) ? (stored as OilType[]) : [], changes);
    tx.set(ref, { oils: cleanObjectForFirestore(merged) });
  });
};

const onPartTypesCatalogUpdate = (callback: (types: PartTypeCatalogEntry[]) => void): (() => void) => {
  if (!db) return () => {};
  return onSnapshot(query(collection(db, 'partTypesCatalog')), (snap) => {
    callback(snap.docs.map((d) => ({ ...(d.data() as Omit<PartTypeCatalogEntry, 'id'>), id: d.id })));
  });
};

const savePartType = async (entry: Omit<PartTypeCatalogEntry, 'id'>, id?: string): Promise<string> => {
  if (!db) throw new Error('Database not initialized.');
  if (id) {
    await updateDoc(doc(db, 'partTypesCatalog', id), { ...entry });
    return id;
  }
  const ref = await addDoc(collection(db, 'partTypesCatalog'), { ...entry });
  return ref.id;
};

/** Un solo lote: lee lo que hay, agrega lo que falta con `order` consecutivo y lo escribe junto (CAT-32). */
const seedDefaultPartTypes = async (): Promise<number> => {
  if (!db) throw new Error('Database not initialized.');
  const existing = await getDocs(collection(db, 'partTypesCatalog'));
  const missing = planPartTypeSeed(existing.docs.map((d) => ({ name: String(d.get('name') ?? '') })));
  if (missing.length === 0) return 0;
  const batch = writeBatch(db);
  for (const entry of missing) batch.set(doc(collection(db, 'partTypesCatalog')), entry);
  await batch.commit();
  return missing.length;
};

const deletePartType = async (id: string): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');
  await fbDeleteDoc(doc(db, 'partTypesCatalog', id));
};

export const pricingService = {
  onPricingGroupsUpdate,
  savePricingGroup,
  deletePricingGroup,
  onOilsCatalogUpdate,
  saveOilChanges,
  onPartTypesCatalogUpdate,
  savePartType,
  seedDefaultPartTypes,
  deletePartType,
};
