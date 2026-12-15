// Sustituto de src/lib/firebaseClient para las pruebas de emulador: Firestore del SDK web conectado al emulador del
// carril y autenticado como el Superadministrador sembrado (mockUserToken), para que firestore.rules se evalúe igual
// que en la app.
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { connectFirestoreEmulator, initializeFirestore, type Firestore } from 'firebase/firestore';
import { EMULATOR_HOST, EMULATOR_PROJECT, STAFF_UID, emulatorTestsEnabled } from './env';

if (!emulatorTestsEnabled) {
  throw new Error('client-db solo se usa con RANORO_EMULATOR_TESTS=1, FIRESTORE_EMULATOR_HOST y un projectId demo-*.');
}

const APP_NAME = 'ranoro-emulator-tests';
const app: FirebaseApp =
  getApps().find((a) => a.name === APP_NAME) ??
  initializeApp({ projectId: EMULATOR_PROJECT, apiKey: 'demo-api-key' }, APP_NAME);

export const db: Firestore = initializeFirestore(app, {});
const [host, port] = EMULATOR_HOST.split(':');
connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: STAFF_UID, user_id: STAFF_UID } });

export const auth = null;
export const storage = null;
export const googleProvider = null;
export { app };
