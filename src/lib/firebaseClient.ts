// src/lib/firebaseClient.ts
import { initializeApp, getApps, getApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  initializeFirestore,
  connectFirestoreEmulator,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  clearIndexedDbPersistence,
  waitForPendingWrites,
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

// La caché persistente de Firestore (IndexedDB) guarda documentos solo-staff: al cerrar sesión se borra para que otra
// persona en el mismo equipo no los vea servidos de la caché antes del permission-denied (C1V-SEC-CACHE-01). Si el
// borrado no termina (otra pestaña, cierre del navegador), la marca queda y se borra al arrancar, antes de cualquier
// lectura: clearIndexedDbPersistence se encola antes que todo lo demás y las otras pestañas se cierran solas. La marca
// cuenta los intentos al arrancar y se suelta tras MAX_STARTUP_CLEAR_ATTEMPTS: un borrado que siempre falla no debe
// cerrar el Firestore de las demás pestañas cada vez que se abre una.
const CACHE_CLEAR_PENDING_KEY = 'ranoro_firestore_cache_clear_pending';
const MAX_STARTUP_CLEAR_ATTEMPTS = 3;

function readPendingAttempts(): number {
  try {
    const raw = window.localStorage.getItem(CACHE_CLEAR_PENDING_KEY);
    if (raw === null) return 0;
    const attempts = Number.parseInt(raw, 10);
    return Number.isFinite(attempts) && attempts > 0 ? attempts : 1;
  } catch {
    return 0;
  }
}

function writePendingAttempts(attempts: number): void {
  try {
    if (attempts > 0) window.localStorage.setItem(CACHE_CLEAR_PENDING_KEY, String(attempts));
    else window.localStorage.removeItem(CACHE_CLEAR_PENDING_KEY);
  } catch {
    // Sin localStorage (modo privado estricto) no hay marca; el borrado del cierre de sesión sigue intentándose.
  }
}

if (typeof window !== 'undefined') {
  const attempts = readPendingAttempts();
  if (attempts > MAX_STARTUP_CLEAR_ATTEMPTS) {
    console.warn('[firestore] Se deja de reintentar el borrado pendiente de la caché.');
    writePendingAttempts(0);
  } else if (attempts > 0) {
    writePendingAttempts(attempts + 1);
    clearIndexedDbPersistence(db)
      .then(() => writePendingAttempts(0))
      .catch((error: unknown) => console.warn('[firestore] No se pudo borrar la caché pendiente:', error));
  }
}

/**
 * Espera a que el servidor confirme las escrituras que siguen en la cola local (las de todas las pestañas). Devuelve
 * false si no terminaron a tiempo (sin conexión) o si Firestore ya no sirve; sin nada en cola responde al momento.
 */
export async function flushPendingWrites(timeoutMs = 4_000): Promise<boolean> {
  if (typeof window === 'undefined') return true;
  const flushed = waitForPendingWrites(db).then(
    () => true,
    (error: unknown) => {
      console.warn('[firestore] No se pudo confirmar la cola de escrituras:', error);
      return false;
    },
  );
  return Promise.race([flushed, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs))]);
}

/**
 * Cierra Firestore y borra su caché local. Después de esto `db` ya no sirve: quien la llama debe recargar la página
 * (window.location). Devuelve false si no terminó a tiempo; la marca hace que se reintente al arrancar.
 */
export async function clearFirestoreCache(timeoutMs = 3_000): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  writePendingAttempts(1);
  const work = (async () => {
    await terminate(db);
    await clearIndexedDbPersistence(db);
    return true;
  })().catch((error: unknown) => {
    console.warn('[firestore] No se pudo borrar la caché al cerrar sesión:', error);
    return false;
  });
  const cleared = await Promise.race([
    work,
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
  ]);
  if (cleared) writePendingAttempts(0);
  return cleared;
}

export { app };
