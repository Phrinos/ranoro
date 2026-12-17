// src/lib/services/admin.service.ts

import {
  collection,
  onSnapshot,
  addDoc,
  doc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch,
  deleteField,
} from 'firebase/firestore';
import { db, auth } from '../firebaseClient';
import type { User, AppRole, AuditLog, AuditLogAction } from "@/types";
import { cleanObjectForFirestore } from '../forms';
import { FIXED_ROLES, fixedRoleFromName, isSuperAdminRole, type FixedRole } from '../roles';
import { ALL_PERMISSIONS } from '../permissions';
import { HR_DOC_ID, HR_SUBCOLLECTION, staffHrError, staffHrFromData, type HrEntry, type StaffHr } from '../hr';

/**
 * Logs an audit trail entry for significant actions.
 * @param actionType - The type of action (e.g., 'Crear', 'Editar', 'Eliminar').
 * @param description - A human-readable description of the action.
 * @param details - Contextual details about the action.
 */
export const logAudit = async (
  actionType: AuditLogAction,
  description: string,
  details: Partial<Omit<AuditLog, 'id' | 'createdAt' | 'actionType' | 'description'>> = {}
): Promise<void> => {
  if (!db) {
    console.error("Audit log failed: Database not initialized.");
    return;
  }
  // El userId se sella con el uid real de Firebase Auth (no el que pase el caller),
  // para que la regla `userId == request.auth.uid` impida logs forjados a nombre de otro.
  const uid = auth?.currentUser?.uid;
  const newLog: Omit<AuditLog, "id"> = {
    ...details,
    userId: uid ?? details.userId,
    actionType,
    description,
    createdAt: new Date().toISOString(),
  };
  try {
    await addDoc(collection(db, 'auditLogs'), cleanObjectForFirestore(newLog));
  } catch (error) {
    console.error("Failed to write audit log:", error instanceof Error ? error.message : String(error));
  }
};

/**
 * Subscribes to real-time updates of the users collection.
 * @param callback - Function to be called with the array of users on each update.
 * @returns An unsubscribe function.
 */
const onUsersUpdate = (callback: (users: User[]) => void, onError?: (error: Error) => void): (() => void) => {
    if (!db) return () => {};
    const usersCollection = collection(db, 'users');
    return onSnapshot(usersCollection, (snapshot) => {
        callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as User)));
    }, (error) => {
        console.error("Error listening to users:", error instanceof Error ? error.message : String(error));
        onError?.(error);
    });
};

/** Lee `users/{id}` una vez (decide el 404 del detalle); null si no existe. */
const getUserById = async (userId: string): Promise<User | null> => {
    if (!db) throw new Error("Database not initialized.");
    const snap = await getDoc(doc(db, 'users', userId));
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as User) : null;
};

/** Escucha `users/{id}` solo para mantenerlo vivo; un documento ausente se informa como null y no decide nada. */
const onUserUpdate = (userId: string, callback: (user: User | null) => void, onError?: (error: Error) => void): (() => void) => {
    if (!db) return () => {};
    return onSnapshot(doc(db, 'users', userId), (snap) => {
        callback(snap.exists() ? ({ id: snap.id, ...snap.data() } as User) : null);
    }, (error) => {
        console.error("Error listening to user:", error instanceof Error ? error.message : String(error));
        onError?.(error);
    });
};

/**
 * Fetches the current list of users once.
 * @returns A promise that resolves to an array of users.
 */
const onUsersUpdatePromise = async (): Promise<User[]> => {
    if (!db) return [];
    const usersCollection = collection(db, 'users');
    const snapshot = await getDocs(usersCollection);
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as User));
};


/**
 * Escucha `appRoles` en vivo. `meta.fromCache` dice si la lista salió solo de la caché local (sin confirmar con el
 * servidor). Firestore cancela la escucha tras un error: quien pase `onError` decide si vuelve a suscribirse.
 */
const onRolesUpdate = (
    callback: (roles: AppRole[], meta: { fromCache: boolean }) => void,
    onError?: (error: Error) => void,
): (() => void) => {
    if (!db) return () => {};
    const rolesCollection = collection(db, 'appRoles');
    return onSnapshot(rolesCollection, { includeMetadataChanges: true }, (snapshot) => {
        callback(
            snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as AppRole)),
            { fromCache: snapshot.metadata.fromCache },
        );
    }, (error) => {
        console.error("Error listening to roles:", error instanceof Error ? error.message : String(error));
        onError?.(error);
    });
};

export interface SaveUserInput {
    /** UID de Firebase Auth: el id del documento `users/{uid}`. */
    id: string;
    name: string;
    email: string;
    role: FixedRole;
    phone?: string;
    functions?: string[];
    /** Sueldo y comisión: van a `users/{uid}/private/hr`, nunca al doc de usuario (D26). */
    hr: StaffHr;
    hireDate?: string;
    signatureDataUrl?: string;
}

const hrDocRef = (userId: string) => doc(db, 'users', userId, HR_SUBCOLLECTION, HR_DOC_ID);

/** Lee el hr de un usuario una vez; null si no hay doc. Propaga el error de Firestore (también permission-denied). */
const getStaffHr = async (userId: string): Promise<StaffHr | null> => {
    if (!db) throw new Error("Database not initialized.");
    const snap = await getDoc(hrDocRef(userId));
    return snap.exists() ? staffHrFromData(snap.data()) : null;
};

/**
 * Escucha el hr de cada usuario y emite el mapa completo cada vez que llega o cambia uno. Si un listener falla sin
 * haber entregado nada (el Técnico con el hr de otro: permission-denied), ese id queda `readable: false`; si ya había
 * dato, se conserva (un permission-denied pasajero al refrescar el token no borra lo que se ve).
 */
const onStaffHrUpdate = (userIds: readonly string[], callback: (entries: ReadonlyMap<string, HrEntry>) => void): (() => void) => {
    if (!db) return () => {};
    const entries = new Map<string, HrEntry>();
    const unsubs = userIds.map((userId) =>
        onSnapshot(
            hrDocRef(userId),
            (snap) => {
                entries.set(userId, { readable: true, hr: snap.exists() ? staffHrFromData(snap.data()) : null });
                callback(new Map(entries));
            },
            (error) => {
                console.warn(`[hr] no se pudo leer el hr de un usuario (${error.code}); se muestra «—».`);
                if (entries.has(userId)) return;
                entries.set(userId, { readable: false });
                callback(new Map(entries));
            },
        ),
    );
    return () => unsubs.forEach((unsub) => unsub());
};

/**
 * Crea o actualiza `users/{uid}` y su `private/hr` en un solo lote. `createdAt` solo se sella al crear; el id no se
 * guarda dentro del documento y la contraseña nunca llega aquí (el acceso es con Google). Al editar se borran
 * `monthlySalary` y `commissionRate` del doc de usuario: queda migrado. Solo acepta los tres roles fijos y a un
 * Superadministrador.
 */
const saveUser = async (input: SaveUserInput, isNew: boolean, adminUser: User): Promise<User> => {
    if (!db) throw new Error("Database not initialized.");
    if (!isSuperAdminRole(adminUser.role)) throw new Error("Solo un Superadministrador puede guardar usuarios.");
    if (!FIXED_ROLES.includes(input.role)) throw new Error("El rol debe ser Superadministrador, Asesor o Técnico.");

    // Al editar, `role` lo escribe el servidor junto con la guarda de último Superadministrador (syncFirebaseAuthUser).
    const { id: userId, hr, role, ...userData } = input;
    const hrError = staffHrError(hr);
    if (hrError) throw new Error(hrError);
    const cleanedData = cleanObjectForFirestore(userData);
    const userRef = doc(db, 'users', userId);
    // Las reglas exigen updatedByUid == request.auth.uid; el id del doc del Superadministrador es su uid.
    const actorUid = auth?.currentUser?.uid ?? adminUser.id;

    try {
        const batch = writeBatch(db);
        if (isNew) {
            batch.set(userRef, { ...cleanedData, role, createdAt: serverTimestamp() });
        } else {
            batch.set(userRef, { ...cleanedData, monthlySalary: deleteField(), commissionRate: deleteField() }, { merge: true });
        }
        batch.set(hrDocRef(userId), {
            monthlySalary: hr.monthlySalary,
            commissionRate: hr.commissionRate,
            updatedAt: serverTimestamp(),
            updatedByUid: actorUid,
            updatedByName: adminUser.name,
        });
        await batch.commit();

        const description = `${isNew ? 'Creó' : 'Actualizó'} al usuario "${input.name}" (Email: ${input.email}).`;
        await logAudit(isNew ? 'Crear' : 'Editar', description, { entityType: 'Usuario', entityId: userId, userId: adminUser.id, userName: adminUser.name });

        const savedUserDoc = await getDoc(userRef);
        if (!savedUserDoc.exists()) throw new Error("Failed to retrieve saved user.");
        return { id: userId, ...savedUserDoc.data() } as User;
    } catch (error) {
        console.error(`Error saving user ${input.email}:`, error instanceof Error ? error.message : String(error));
        throw new Error(`Failed to save user. ${error instanceof Error ? error.message : ''}`, { cause: error });
    }
};

/**
 * Deja constancia en la bitácora de que se archivó o restauró a un usuario. El estado `isArchived` lo escribe el
 * servidor (setUserArchivedAuthAction) en la misma transacción que la guarda de último Superadministrador.
 */
const logUserArchived = async (userId: string, archive: boolean, adminUser: User): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    try {
        const userDoc = await getDoc(doc(db, 'users', userId));
        const userName = userDoc.exists() ? userDoc.data().name : `ID ${userId}`;
        const action = archive ? 'Archivar' : 'Restaurar';
        const description = `${archive ? 'Archivó' : 'Restauró'} al usuario "${userName}".`;
        await logAudit(action, description, { entityType: 'Usuario', entityId: userId, userId: adminUser.id, userName: adminUser.name });
    } catch (error) {
        console.error(`Error logging archive of ${userId}:`, error instanceof Error ? error.message : String(error));
        throw new Error(`Failed to log archive. ${error instanceof Error ? error.message : ''}`, { cause: error });
    }
};

/**
 * Guarda SOLO los permisos de un rol fijo (D26): no crea, renombra ni borra roles. Si el documento del rol no existe
 * (`roleId` ausente) lo crea con el nombre canónico. Solo guarda ids del catálogo.
 */
const saveRolePermissions = async (role: FixedRole, permissions: readonly string[], adminUser: User, roleId?: string): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    if (!isSuperAdminRole(adminUser.role)) throw new Error("Solo un Superadministrador puede cambiar permisos.");
    if (!FIXED_ROLES.includes(role)) throw new Error("Rol no válido.");
    if (role === 'Superadministrador') throw new Error("Los permisos del Superadministrador no se editan.");

    const valid = new Set(ALL_PERMISSIONS.map((p) => p.id));
    const clean = Array.from(new Set(permissions)).filter((id) => valid.has(id));

    try {
        let id = roleId;
        if (roleId) {
            await updateDoc(doc(db, 'appRoles', roleId), { permissions: clean });
        } else {
            const ref = await addDoc(collection(db, 'appRoles'), { name: role, permissions: clean });
            id = ref.id;
        }
        await logAudit(roleId ? 'Editar' : 'Crear', `Actualizó los permisos del rol "${role}".`, { entityType: 'Rol', entityId: String(id), userId: adminUser.id, userName: adminUser.name });
    } catch (error) {
        console.error(`Error saving permissions of ${role}:`, error instanceof Error ? error.message : String(error));
        throw new Error(`Failed to save role. ${error instanceof Error ? error.message : ''}`, { cause: error });
    }
};

/** Borra un documento de `appRoles` que ya no es un rol fijo; rechaza Superadministrador, Asesor y Técnico. */
const deleteRole = async (roleId: string, adminUser: User): Promise<void> => {
    if (!db) throw new Error("Database not initialized.");
    if (!isSuperAdminRole(adminUser.role)) throw new Error("Solo un Superadministrador puede borrar roles.");
    const roleDocRef = doc(db, 'appRoles', roleId);

    try {
        const roleDoc = await getDoc(roleDocRef);
        const roleName = roleDoc.exists() ? roleDoc.data().name : `ID ${roleId}`;
        if (fixedRoleFromName(roleName)) throw new Error("Los roles fijos no se borran.");

        await deleteDoc(roleDocRef);
        await logAudit('Eliminar', `Se eliminó el rol "${roleName}".`, { entityType: 'Rol', entityId: roleId, userId: adminUser.id, userName: adminUser.name });
    } catch (error) {
        console.error(`Error deleting role ${roleId}:`, error instanceof Error ? error.message : String(error));
        throw new Error(`Failed to delete role. ${error instanceof Error ? error.message : ''}`, { cause: error });
    }
};

const getDocById = async (collectionName: string, id: string): Promise<Record<string, unknown> | null> => {
    if (!db) return null;
    const snap = await getDoc(doc(db, collectionName, id));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
};

export const adminService = {
    onUsersUpdate,
    getUserById,
    onUserUpdate,
    onUsersUpdatePromise,
    onRolesUpdate,
    saveUser,
    getStaffHr,
    onStaffHrUpdate,
    logUserArchived,
    saveRolePermissions,
    deleteRole,
    logAudit,
    getDocById,
};
