// src/lib/firebaseAdmin.ts
import 'server-only';
import { initializeApp, getApps, cert, getApp } from 'firebase-admin/app';
import { getFirestore, type Firestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import { emulatorSettings } from './emulators';
import { firebaseConfig } from './firebase.config';

type Bucket = ReturnType<ReturnType<typeof getStorage>['bucket']>;

/**
 * Inicializa y devuelve la instancia de Firestore del SDK de Firebase Admin,
 * asegurando que sea un singleton. Este servicio es necesario para las 
 * herramientas de IA que se ejecutan en el servidor.
 */
export function getAdminDb(): Firestore {
  if (getApps().length > 0) {
    return getFirestore(getApp());
  }

  if (emulatorSettings) {
    const { host, firestorePort, authPort, storagePort } = emulatorSettings;
    process.env.FIRESTORE_EMULATOR_HOST ??= `${host}:${firestorePort}`;
    process.env.FIREBASE_AUTH_EMULATOR_HOST ??= `${host}:${authPort}`;
    process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= `${host}:${storagePort}`;
  }

  // En el emulador no se usa la llave de .env.local (con ella el projectId sería el real, los datos caerían en otro
  // espacio del emulador y verifyIdToken rechazaría los tokens) y el projectId tiene que ser demo-*: si algo escapa
  // del emulador con las credenciales por defecto (ADC) de la máquina, no hay proyecto real que lo reciba.
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const emulatorProjectId = process.env.GCLOUD_PROJECT || emulatorSettings?.projectId || 'demo-ranoro';
    if (!emulatorProjectId.startsWith('demo-')) {
      throw new Error(
        `Modo emulador con projectId "${emulatorProjectId}": debe empezar con "demo-" (¿falta --project demo-ranoro?).`
      );
    }
    initializeApp({ projectId: emulatorProjectId });
    return getFirestore();
  }

  const serviceAccountString = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;

  try {
    if (serviceAccountString) {
      const serviceAccount = JSON.parse(serviceAccountString);
      initializeApp({
        credential: cert(serviceAccount)
      });
    } else if (projectId && clientEmail && privateKey) {
      initializeApp({
        credential: cert({
          projectId,
          clientEmail,
          privateKey: privateKey.replace(/\\n/g, '\n'),
        }),
      });
    } else {
      // Fallback para entornos que auto-inyectan credenciales
      initializeApp();
    }
  } catch (e) {
    console.error("Error crítico al inicializar Firebase Admin:", e);
    throw e;
  }

  return getFirestore();
}

/**
 * Devuelve la instancia de Auth de Firebase Admin.
 */
export function getAdminAuth() {
  if (getApps().length === 0) {
    getAdminDb(); // inicializa si es necesario
  }
  if (process.env.FIRESTORE_EMULATOR_HOST && !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Modo emulador sin FIREBASE_AUTH_EMULATOR_HOST: Admin Auth saldría a la nube.');
  }
  return getAuth(getApp());
}

export const serverTimestamp = () => FieldValue.serverTimestamp();

/**
 * Bucket de Storage del proyecto con el Admin SDK (subidas del servidor, p. ej. «Cotiza con fotos»). En modo emulador,
 * el bucket `<projectId>.appspot.com` que usa también el cliente (src/lib/firebaseClient.ts).
 */
export function getAdminBucket(): Bucket {
  getAdminDb();
  if (process.env.FIRESTORE_EMULATOR_HOST && !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    throw new Error('Modo emulador sin FIREBASE_STORAGE_EMULATOR_HOST: Admin Storage saldría a la nube.');
  }
  return getStorage(getApp()).bucket(adminBucketName());
}

export function adminBucketName(): string {
  if (process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    const projectId = process.env.GCLOUD_PROJECT || emulatorSettings?.projectId || 'demo-ranoro';
    return `${projectId}.appspot.com`;
  }
  return firebaseConfig.storageBucket;
}
