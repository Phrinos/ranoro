// src/lib/services/personnel.service.ts

import {
  collection,
  onSnapshot,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  getDocs,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import type { Personnel, Area, User } from "@/types";
import { cleanObjectForFirestore } from '../forms';
import type { UserFormValues } from '@/schemas/user-form-schema';

// --- Unified Personnel ---
const onPersonnelUpdate = (callback: (personnel: Personnel[]) => void): (() => void) => {
    if (!db) return () => {};
    const unsub = onSnapshot(query(collection(db, "users")), (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Personnel)));
    });
    return () => unsub();
};

const onPersonnelUpdatePromise = async (): Promise<Personnel[]> => {
    if (!db) return [];
    const snapshot = await getDocs(collection(db, "users"));
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Personnel));
};

const savePersonnel = async (data: UserFormValues, id?: string): Promise<User> => {
    if (!db) throw new Error("Database not initialized.");
    const dataToSave: Partial<User> = { 
        ...data, 
        hireDate: data.hireDate ? new Date(data.hireDate).toISOString() : undefined,
        functions: data.functions ?? [],
        isArchived: data.isArchived ?? false,
    };
    if (id) {
        await updateDoc(doc(db, 'users', id), cleanObjectForFirestore(dataToSave));
        return { id, ...dataToSave } as User;
    }
    const fullData = { ...cleanObjectForFirestore(dataToSave), createdAt: new Date().toISOString() };
    const docRef = await addDoc(collection(db, 'users'), fullData);
    return { id: docRef.id, ...fullData } as User;
};

const archivePersonnel = async (id: string, isArchived: boolean): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    // El personal vive en la colección 'users', no en 'personnel' (inexistente).
    await updateDoc(doc(db, 'users', id), { isArchived });
};

// --- Areas ---
const onAreasUpdate = (callback: (areas: Area[]) => void): (() => void) => {
    if (!db) return () => {};
    const unsub = onSnapshot(collection(db, "workAreas"), (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any)));
    });
    return unsub;
};

const saveArea = async (data: Omit<Area, 'id'>, id?: string): Promise<Area> => {
    if (!db) throw new Error("Database not initialized.");
    if (id) {
        await updateDoc(doc(db, 'workAreas', id), data as any);
        return { id, ...data } as any;
    }
    const docRef = await addDoc(collection(db, 'workAreas'), data as any);
    return { id: docRef.id, ...data } as any;
};

const deleteArea = async (id: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    await deleteDoc(doc(db, 'workAreas', id));
};

export const personnelService = {
    onPersonnelUpdate,
    onPersonnelUpdatePromise,
    savePersonnel,
    archivePersonnel,
    onAreasUpdate,
    saveArea,
    deleteArea,
};
