// Firestore del SDK web contra el emulador del carril, autenticado como el usuario sembrado que se pida (mockUserToken),
// para probar firestore.rules con cada rol. client-db.ts es el atajo del Superadministrador.
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { connectFirestoreEmulator, initializeFirestore, type Firestore } from 'firebase/firestore';
import { EMULATOR_HOST, EMULATOR_PROJECT, emulatorTestsEnabled } from './env';

export function clientDbAs(uid: string): { db: Firestore; app: FirebaseApp } {
  if (!emulatorTestsEnabled) throw new Error('clientDbAs solo se usa contra el emulador (demo-*).');
  const name = `ranoro-emulator-${uid}`;
  const app = getApps().find((a) => a.name === name) ?? initializeApp({ projectId: EMULATOR_PROJECT, apiKey: 'demo-api-key' }, name);
  const db = initializeFirestore(app, {});
  const [host, port] = EMULATOR_HOST.split(':');
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: uid, user_id: uid } });
  return { db, app };
}
