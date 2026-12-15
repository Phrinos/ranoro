import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadSettings() {
  vi.resetModules();
  const { emulatorSettings } = await import('@/lib/emulators');
  return emulatorSettings;
}

describe('emulatorSettings', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sin NEXT_PUBLIC_USE_EMULATORS no activa el emulador (producción como antes)', async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '');
    vi.stubEnv('NEXT_PUBLIC_EMU_FIRESTORE_PORT', '8191');
    expect(await loadSettings()).toBeNull();
  });

  it('con la variable usa los puertos de firebase.json por defecto', async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '1');
    vi.stubEnv('NEXT_PUBLIC_EMU_HOST', '');
    vi.stubEnv('NEXT_PUBLIC_EMU_PROJECT_ID', '');
    vi.stubEnv('NEXT_PUBLIC_EMU_AUTH_PORT', '');
    vi.stubEnv('NEXT_PUBLIC_EMU_FIRESTORE_PORT', '');
    vi.stubEnv('NEXT_PUBLIC_EMU_STORAGE_PORT', '');
    expect(await loadSettings()).toEqual({
      host: '127.0.0.1',
      projectId: 'demo-ranoro',
      authPort: 9100,
      firestorePort: 8181,
      storagePort: 9299,
    });
  });

  it('toma host y puertos del carril', async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '1');
    vi.stubEnv('NEXT_PUBLIC_EMU_HOST', 'localhost');
    vi.stubEnv('NEXT_PUBLIC_EMU_PROJECT_ID', 'demo-ranoro');
    vi.stubEnv('NEXT_PUBLIC_EMU_AUTH_PORT', '9120');
    vi.stubEnv('NEXT_PUBLIC_EMU_FIRESTORE_PORT', '8201');
    vi.stubEnv('NEXT_PUBLIC_EMU_STORAGE_PORT', '9319');
    expect(await loadSettings()).toEqual({
      host: 'localhost',
      projectId: 'demo-ranoro',
      authPort: 9120,
      firestorePort: 8201,
      storagePort: 9319,
    });
  });

  it('rechaza un projectId que no sea demo-*', async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_EMULATORS', '1');
    vi.stubEnv('NEXT_PUBLIC_EMU_PROJECT_ID', 'ranoro-jm8l0');
    await expect(loadSettings()).rejects.toThrow(/demo-/);
  });
});
