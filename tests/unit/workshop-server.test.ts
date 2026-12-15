import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const get = vi.fn();
vi.mock('@/lib/firebaseAdmin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ get }) }) }),
}));

const { getWorkshopConfig, resetWorkshopConfigCache } = await import('@/lib/workshop/server');
const { WORKSHOP_DEFAULTS } = await import('@/lib/workshop/config');

describe('getWorkshopConfig (servidor)', () => {
  afterEach(() => {
    get.mockReset();
    resetWorkshopConfigCache();
    vi.restoreAllMocks();
  });

  it('combina el documento con los defectos y lo cachea', async () => {
    get.mockResolvedValue({ exists: true, data: () => ({ name: 'Taller Prueba', features: { facturacion: true } }) });
    const first = await getWorkshopConfig();
    const second = await getWorkshopConfig();
    expect(first.name).toBe('Taller Prueba');
    expect(first.features).toEqual({ mecanica: false, facturacion: true });
    expect(second).toBe(first);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('sin documento devuelve los valores de BUSINESS', async () => {
    get.mockResolvedValue({ exists: false, data: () => undefined });
    expect(await getWorkshopConfig()).toEqual(WORKSHOP_DEFAULTS);
  });

  it('si la lectura falla usa los defectos (facturación apagada) y no cachea el error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    get.mockRejectedValueOnce(new Error('unavailable'));
    const fallback = await getWorkshopConfig();
    expect(fallback.features.facturacion).toBe(false);
    get.mockResolvedValue({ exists: true, data: () => ({ name: 'Ya volvió' }) });
    expect((await getWorkshopConfig()).name).toBe('Ya volvió');
  });
});
