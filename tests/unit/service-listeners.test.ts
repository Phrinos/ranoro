// CAT-V03 y SRV-29 (Corte 12): si el listener de órdenes falla (p. ej. un permission-denied transitorio al refrescar el
// token), la pantalla conserva lo que ya tenía y recibe el error; nunca una lista vacía que diga «sin servicios».
import { describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({ onError: null as null | ((e: Error) => void), onNext: null as null | ((s: unknown) => void) }));

vi.mock('@/lib/firebaseClient', () => ({ db: {}, auth: null, storage: null }));
vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    collection: vi.fn(() => ({})),
    query: vi.fn(() => ({})),
    where: vi.fn(() => ({})),
    orderBy: vi.fn(() => ({})),
    onSnapshot: vi.fn((_q: unknown, next: (s: unknown) => void, error: (e: Error) => void) => {
      captured.onNext = next;
      captured.onError = error;
      return () => {};
    }),
  };
});

const snapshot = (ids: string[]) => ({ docs: ids.map((id) => ({ id, data: () => ({ status: 'Entregado' }) })) });

describe('listeners de órdenes ante un error', () => {
  it('el historial del vehículo no se vacía y avisa el error (CAT-V03)', async () => {
    const { serviceService } = await import('@/lib/services/service.service');
    const callback = vi.fn();
    const onError = vi.fn();
    const silence = vi.spyOn(console, 'error').mockImplementation(() => {});
    serviceService.onServicesForVehicleUpdate('veh-1', callback, onError);
    captured.onNext?.(snapshot(['a', 'b']));
    captured.onError?.(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
    silence.mockRestore();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0][0].map((s: { id: string }) => s.id)).toEqual(['a', 'b']);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('el rango de órdenes entrega el error a la lista en vez de tragárselo (SRV-29)', async () => {
    const { serviceService } = await import('@/lib/services/service.service');
    const callback = vi.fn();
    const onError = vi.fn();
    const silence = vi.spyOn(console, 'error').mockImplementation(() => {});
    serviceService.onHistoricalServicesUpdate('2026-12-01T06:00:00.000Z', '2026-12-31T05:59:59.999Z', callback, 'deliveryDateTime', onError);
    captured.onError?.(new Error('boom'));
    silence.mockRestore();
    expect(callback).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
