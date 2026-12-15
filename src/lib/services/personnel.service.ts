// src/lib/services/personnel.service.ts

import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebaseClient';

const archivePersonnel = async (id: string, isArchived: boolean): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    // El personal vive en la colección 'users', no en 'personnel' (inexistente).
    await updateDoc(doc(db, 'users', id), { isArchived });
};

export const personnelService = {
    archivePersonnel,
};
