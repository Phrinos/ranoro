// D26 (Corte 15): el Técnico entra a su propio perfil y la lista de personal pide el hr de cada usuario. Un
// permission-denied (el hr de otro) deja ese id como no legible («—»), sin tronar ni pintar un cero; un error pasajero
// después de tener dato conserva el dato.
import { describe, expect, it, vi } from 'vitest';
import { visibleHr, type HrEntry } from '@/lib/hr';

type Handlers = { next: (s: unknown) => void; error: (e: Error & { code?: string }) => void };
const listeners = vi.hoisted(() => new Map<string, Handlers>());

vi.mock('@/lib/firebaseClient', () => ({ db: {}, auth: null, storage: null }));
vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    doc: vi.fn((_db: unknown, ...segments: string[]) => ({ path: segments.join('/') })),
    onSnapshot: vi.fn((ref: { path: string }, next: Handlers['next'], error: Handlers['error']) => {
      listeners.set(ref.path, { next, error });
      return () => listeners.delete(ref.path);
    }),
  };
});

const denied = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
const snap = (data: Record<string, unknown> | null) => ({ exists: () => data !== null, data: () => data ?? undefined });

describe('adminService.onStaffHrUpdate', () => {
  it('escucha users/{uid}/private/hr de cada id y marca como no legible el que las reglas niegan', async () => {
    const { adminService } = await import('@/lib/services/admin.service');
    const emitted: Array<ReadonlyMap<string, HrEntry>> = [];
    const silence = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unsub = adminService.onStaffHrUpdate(['yo', 'otro', 'nuevo'], (entries) => emitted.push(entries));
    expect([...listeners.keys()].sort()).toEqual(['users/nuevo/private/hr', 'users/otro/private/hr', 'users/yo/private/hr']);

    listeners.get('users/yo/private/hr')!.next(snap({ monthlySalary: 8000, commissionRate: 10 }));
    listeners.get('users/otro/private/hr')!.error(denied());
    listeners.get('users/nuevo/private/hr')!.next(snap(null));
    // Un error pasajero tras tener dato no lo borra.
    listeners.get('users/yo/private/hr')!.error(denied());
    silence.mockRestore();

    const last = emitted.at(-1)!;
    expect(emitted).toHaveLength(3);
    expect(last.get('yo')).toEqual({ readable: true, hr: { monthlySalary: 8000, commissionRate: 10 } });
    expect(last.get('otro')).toEqual({ readable: false });
    expect(visibleHr(last.get('otro'))).toBeNull();
    expect(visibleHr(last.get('nuevo'))).toEqual({ monthlySalary: null, commissionRate: null });

    unsub();
    expect(listeners.size).toBe(0);
  });
});
