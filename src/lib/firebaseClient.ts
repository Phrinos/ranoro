// src/lib/firebaseClient.ts
import { initializeApp, getApps, getApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  initializeFirestore,
  connectFirestoreEmulator,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, connectStorageEmulator, type FirebaseStorage } from 'firebase/storage';
import { getAuth, connectAuthEmulator, type Auth, GoogleAuthProvider } from 'firebase/auth';
import { firebaseConfig } from './firebase.config';
import { emulatorSettings } from './emulators';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const appOptions: FirebaseOptions = emulatorSettings
  ? {
      ...firebaseConfig,
      apiKey: 'demo-api-key',
      projectId: emulatorSettings.projectId,
      authDomain: `${emulatorSettings.projectId}.firebaseapp.com`,
      storageBucket: `${emulatorSettings.projectId}.appspot.com`,
      databaseURL: undefined,
    }
  : firebaseConfig;

const app: FirebaseApp = getApps().length ? getApp() : initializeApp(appOptions);

export const db: Firestore = initializeFirestore(
  app,
  typeof window !== 'undefined'
    ? {
        experimentalAutoDetectLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      }
    : {
        experimentalAutoDetectLongPolling: true,
      }
);

export const storage: FirebaseStorage = getStorage(app);

// Auth is only available client-side
export const auth: Auth | null = typeof window !== 'undefined' ? getAuth(app) : null;

if (emulatorSettings) {
  // Conectar dos veces la misma instancia truena (Fast Refresh re-evalúa el módulo); el registro vive en globalThis
  // y va por instancia para que un segundo grafo de módulos con su propio db también quede en el emulador.
  const scope = globalThis as typeof globalThis & { __ranoroEmulatedInstances?: WeakSet<object> };
  const connected = (scope.__ranoroEmulatedInstances ??= new WeakSet<object>());
  const { host, firestorePort, storagePort, authPort } = emulatorSettings;
  if (!connected.has(db)) {
    connectFirestoreEmulator(db, host, firestorePort);
    connected.add(db);
  }
  if (!connected.has(storage)) {
    connectStorageEmulator(storage, host, storagePort);
    connected.add(storage);
  }
  if (auth && !auth.emulatorConfig) {
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
  }
}

export { app };
