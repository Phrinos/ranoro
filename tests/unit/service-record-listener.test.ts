// Corte 16 (QA H-4 del Corte 21): el editor escucha su orden en vivo después del getDoc. Un documento que desaparece
// o un error del listener no deben llegar como «orden vacía»: lo que ya se ve se queda.
import { beforeAll, describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({
  ref: null as unknown,
  onNext: null as null | ((s: unknown) => void),
  onError: null as null | ((e: Error) => void),
}));

vi.mock('@/lib/firebaseClient', () => ({ db: {}, auth: null, storage: null }));
vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    doc: vi.fn((_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` })),
    onSnapshot: vi.fn((ref: unknown, next: (s: unknown) => void, error: (e: Error) => void) => {
      captured.ref = ref;
      captured.onNext = next;
      captured.onError = error;
      return () => {};
    }),
  };
});

const docSnap = (id: string, data: Record<string, unknown> | null) => ({
  id,
  exists: () => data !== null,
  data: () => data ?? undefined,
});

describe('orden en vivo del editor (onServiceRecordUpdate)', () => {
  // service.service arrastra medio app: con la máquina cargada su primera importación pasa de los 5 s por defecto.
  let serviceService: typeof import('@/lib/services/service.service').serviceService;
  beforeAll(async () => {
    ({ serviceService } = await import('@/lib/services/service.service'));
  }, 60_000);

  it('escucha el documento de la orden y entrega sus datos con el id', () => {
    const callback = vi.fn();
    serviceService.onServiceRecordUpdate('ord-1', callback);
    expect(captured.ref).toEqual({ path: 'serviceRecords/ord-1' });
    captured.onNext?.(docSnap('ord-1', { status: 'Agendado', appointmentStatus: 'Confirmada' }));
    expect(callback).toHaveBeenCalledWith({ id: 'ord-1', status: 'Agendado', appointmentStatus: 'Confirmada' });
  });

  it('un documento que ya no existe no llega al editor', () => {
    const callback = vi.fn();
    serviceService.onServiceRecordUpdate('ord-2', callback);
    captured.onNext?.(docSnap('ord-2', null));
    expect(callback).not.toHaveBeenCalled();
  });

  it('un error del listener se registra y no llama al callback', () => {
    const callback = vi.fn();
    const silence = vi.spyOn(console, 'error').mockImplementation(() => {});
    serviceService.onServiceRecordUpdate('ord-3', callback);
    captured.onError?.(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
    expect(silence).toHaveBeenCalledTimes(1);
    silence.mockRestore();
    expect(callback).not.toHaveBeenCalled();
  });

  it('sin id no se suscribe', () => {
    captured.ref = null;
    const unsubscribe = serviceService.onServiceRecordUpdate('', vi.fn());
    expect(captured.ref).toBeNull();
    expect(typeof unsubscribe).toBe('function');
  });
});
