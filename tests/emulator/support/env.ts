// Pruebas contra el emulador de Firestore del carril. Solo corren con RANORO_EMULATOR_TESTS=1 y un projectId demo-*;
// en `npm test` (CI) quedan como omitidas. Con `npm run emu` + `npm run emu:seed` vivos (puerto y projectId del carril):
//   RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:<puerto firestore> GCLOUD_PROJECT=demo-ranoro-cN npx vitest run tests/emulator
export const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '';
export const EMULATOR_PROJECT = process.env.GCLOUD_PROJECT ?? '';

export const emulatorTestsEnabled =
  process.env.RANORO_EMULATOR_TESTS === '1' && EMULATOR_HOST !== '' && EMULATOR_PROJECT.startsWith('demo-');

// Usuario sembrado por scripts/dev/seed-emulador.ts (rol Superadministrador).
export const STAFF_UID = 'emu-superadmin';
