import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteApp, getApps } from 'firebase-admin/app';

vi.mock('server-only', () => ({}));

async function loadAdmin() {
  vi.resetModules();
  return import('@/lib/firebaseAdmin');
}

describe('firebaseAdmin en modo emulador', () => {
  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(getApps().map((app) => deleteApp(app)));
  });

  it('inicializa con projectId demo-* e ignora la llave de producción', async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '');
    vi.stubEnv('FIRESTORE_EMULATOR_HOST', '127.0.0.1:8181');
    vi.stubEnv('FIREBASE_AUTH_EMULATOR_HOST', '127.0.0.1:9100');
    vi.stubEnv('GCLOUD_PROJECT', 'demo-ranoro');
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT_KEY', '{"esto":"no se debe parsear"}');
    const { getAdminDb, getAdminAuth } = await loadAdmin();
    // Si leyera la llave, cert() tronaría con ese JSON inválido.
    expect(() => getAdminDb()).not.toThrow();
    expect(getApps()[0]?.options.projectId).toBe('demo-ranoro');
    expect(() => getAdminAuth()).not.toThrow();
  });

  it('rechaza un projectId real con el emulador encendido', async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '');
    vi.stubEnv('FIRESTORE_EMULATOR_HOST', '127.0.0.1:8181');
    vi.stubEnv('GCLOUD_PROJECT', 'ranoro-jm8l0');
    const { getAdminDb } = await loadAdmin();
    expect(() => getAdminDb()).toThrow(/demo-/);
    expect(getApps()).toHaveLength(0);
  });

  it('no deja que Admin Auth salga a la nube si falta el emulador de Auth', async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '');
    vi.stubEnv('FIRESTORE_EMULATOR_HOST', '127.0.0.1:8181');
    vi.stubEnv('FIREBASE_AUTH_EMULATOR_HOST', '');
    vi.stubEnv('GCLOUD_PROJECT', 'demo-ranoro');
    const { getAdminAuth } = await loadAdmin();
    expect(() => getAdminAuth()).toThrow(/FIREBASE_AUTH_EMULATOR_HOST/);
  });

  it('con NEXT_PUBLIC_USE_EMULATORS completa los hosts de los emuladores', async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '1');
    vi.stubEnv('NEXT_PUBLIC_EMU_HOST', '127.0.0.1');
    vi.stubEnv('NEXT_PUBLIC_EMU_PROJECT_ID', 'demo-ranoro');
    vi.stubEnv('NEXT_PUBLIC_EMU_AUTH_PORT', '9120');
    vi.stubEnv('NEXT_PUBLIC_EMU_FIRESTORE_PORT', '8201');
    vi.stubEnv('NEXT_PUBLIC_EMU_STORAGE_PORT', '9319');
    vi.stubEnv('FIRESTORE_EMULATOR_HOST', undefined);
    vi.stubEnv('FIREBASE_AUTH_EMULATOR_HOST', undefined);
    vi.stubEnv('FIREBASE_STORAGE_EMULATOR_HOST', undefined);
    vi.stubEnv('GCLOUD_PROJECT', undefined);
    const { getAdminDb } = await loadAdmin();
    getAdminDb();
    expect(process.env.FIRESTORE_EMULATOR_HOST).toBe('127.0.0.1:8201');
    expect(process.env.FIREBASE_AUTH_EMULATOR_HOST).toBe('127.0.0.1:9120');
    expect(process.env.FIREBASE_STORAGE_EMULATOR_HOST).toBe('127.0.0.1:9319');
    expect(getApps()[0]?.options.projectId).toBe('demo-ranoro');
  });
});
