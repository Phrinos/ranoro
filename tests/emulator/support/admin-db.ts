// Admin SDK contra el emulador (sin reglas) para preparar datos y leer el resultado de cada prueba.
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { EMULATOR_PROJECT, emulatorTestsEnabled } from './env';

export function getEmulatorAdminDb(): Firestore {
  if (!emulatorTestsEnabled) throw new Error('El Admin SDK de pruebas solo corre contra el emulador (demo-*).');
  const app = getApps().find((a) => a.name === 'ranoro-emulator-admin') ?? initializeApp({ projectId: EMULATOR_PROJECT }, 'ranoro-emulator-admin');
  return getFirestore(app);
}
