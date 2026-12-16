// Comportamiento de useAuth sin navegador: React falso (un render, los efectos se corren a mano) y dobles de Firebase.
// Comprueba A DÓNDE manda cada camino de fin de sesión (criterios 1 y 2 del Corte 13, AUTH-01).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type AuthCallback = (user: FakeUser | null) => void;
interface FakeUser {
  uid: string;
  metadata: { lastSignInTime?: string };
  getIdToken: (force?: boolean) => Promise<string>;
}
interface FakeSnap {
  exists: () => boolean;
  data: () => Record<string, unknown> | undefined;
  metadata: { fromCache: boolean };
}
type SnapNext = (snap: FakeSnap) => void;
type SnapError = (error: { code: string }) => void;

const h = vi.hoisted(() => ({
  effects: [] as Array<() => void | (() => void)>,
  state: [] as unknown[][],
  authCallback: null as AuthCallback | null,
  listeners: [] as Array<{ next: SnapNext; error: SnapError }>,
  getDoc: vi.fn(),
  getDocFromServer: vi.fn(),
  signOut: vi.fn(async () => {}),
  clearFirestoreCache: vi.fn(async () => true),
  flushPendingWrites: vi.fn(async () => true),
}));

vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const calls: unknown[] = [];
    h.state.push(calls);
    return [initial, (value: unknown) => calls.push(value)];
  },
  useRef: (initial: unknown) => ({ current: initial }),
  useCallback: (fn: unknown) => fn,
  useEffect: (effect: () => void | (() => void)) => {
    h.effects.push(effect);
  },
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, callback: AuthCallback) => {
    h.authCallback = callback;
    return () => {};
  },
  signOut: h.signOut,
}));

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` }),
  getDoc: h.getDoc,
  getDocFromServer: h.getDocFromServer,
  onSnapshot: (_ref: unknown, _opts: unknown, next: SnapNext, error: SnapError) => {
    h.listeners.push({ next, error });
    return () => {};
  },
}));

vi.mock('@/lib/firebaseClient', () => ({
  auth: {},
  db: {},
  clearFirestoreCache: h.clearFirestoreCache,
  flushPendingWrites: h.flushPendingWrites,
}));

const { useAuth } = await import('@/hooks/useAuth');

const replace = vi.fn();
const store = new Map<string, string>();
const fakeWindow = {
  location: { replace },
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
  },
  confirm: vi.fn(() => true),
};

const MARKER = 'ranoro_login_date';
const snap = (data: Record<string, unknown> | undefined, fromCache = false): FakeSnap => ({
  exists: () => data !== undefined,
  data: () => data,
  metadata: { fromCache },
});
const user = (overrides: Partial<FakeUser> = {}): FakeUser => ({
  uid: 'u-tecnico',
  metadata: { lastSignInTime: new Date().toUTCString() },
  getIdToken: async () => 'token',
  ...overrides,
});
const ticks = async (n = 5) => {
  for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

/** Un render del hook y sus efectos; devuelve lo que regresa el hook. */
function mount() {
  h.effects.length = 0;
  h.state.length = 0;
  // eslint-disable-next-line react-hooks/rules-of-hooks -- React falso: este es el único «render» del hook.
  const api = useAuth();
  for (const effect of h.effects) effect();
  return api;
}

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  h.listeners.length = 0;
  h.authCallback = null;
  vi.stubGlobal('window', fakeWindow);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useAuth: a dónde termina cada fin de sesión', () => {
  it('el servidor dice archivado → /acceso-denegado (cierra sesión y borra la caché)', async () => {
    h.getDoc.mockResolvedValue(snap({ role: 'Técnico', isArchived: true }));
    mount();
    h.authCallback?.(user());
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/acceso-denegado'));
    expect(h.signOut).toHaveBeenCalledTimes(1);
    expect(h.clearFirestoreCache).toHaveBeenCalledTimes(1);
  });

  it('una lectura de caché con archivado no expulsa', async () => {
    h.getDoc.mockResolvedValue(snap({ role: 'Técnico', isArchived: true }, true));
    mount();
    h.authCallback?.(user());
    await ticks();
    expect(replace).not.toHaveBeenCalled();
  });

  it('Auth cierra la sesión mientras se renueva el token para confirmar el acceso → /acceso-denegado, sin signOut', async () => {
    h.getDoc.mockResolvedValue(snap({ role: 'Técnico' }));
    mount();
    const archived = user({
      getIdToken: async () => {
        // Auth avisa «sin sesión» antes de rechazar la renovación, como con una cuenta deshabilitada.
        store.delete(MARKER);
        h.authCallback?.(null);
        throw Object.assign(new Error('deshabilitada'), { code: 'auth/user-disabled' });
      },
    });
    h.authCallback?.(archived);
    await vi.waitFor(() => expect(h.listeners).toHaveLength(1));
    h.listeners[0].error({ code: 'permission-denied' });
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/acceso-denegado'));
    expect(h.signOut).not.toHaveBeenCalled();
    expect(h.clearFirestoreCache).toHaveBeenCalledTimes(1);
  });

  it('con la app cerrada: Auth arranca sin usuario pero quedó el día guardado (archivado) → /acceso-denegado', async () => {
    store.set(MARKER, '2026-12-15');
    mount();
    h.authCallback?.(null);
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/acceso-denegado'));
    expect(h.signOut).not.toHaveBeenCalled();
    expect(h.clearFirestoreCache).toHaveBeenCalledTimes(1);
    expect(store.has(MARKER)).toBe(false);
  });

  it('otra pestaña salió (borró el día guardado) → /login, sin signOut', async () => {
    h.getDoc.mockResolvedValue(snap({ role: 'Técnico' }));
    mount();
    h.authCallback?.(user());
    await vi.waitFor(() => expect(h.listeners).toHaveLength(1));
    store.delete(MARKER);
    h.authCallback?.(null);
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(h.signOut).not.toHaveBeenCalled();
  });

  it('nunca hubo sesión aquí → no navega (el layout manda al login con ?next=)', async () => {
    mount();
    h.authCallback?.(null);
    await ticks();
    expect(replace).not.toHaveBeenCalled();
    expect(h.clearFirestoreCache).not.toHaveBeenCalled();
  });

  it('sesión de un día anterior → /login esperando antes la cola de escrituras', async () => {
    store.set(MARKER, '2000-01-01');
    mount();
    h.authCallback?.(user({ metadata: { lastSignInTime: 'Sat, 01 Jan 2000 18:00:00 GMT' } }));
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(h.flushPendingWrites).toHaveBeenCalledTimes(1);
    expect(h.signOut).toHaveBeenCalledTimes(1);
  });

  it('«Salir» sin red y sin confirmar no cierra la sesión', async () => {
    h.flushPendingWrites.mockResolvedValueOnce(false);
    fakeWindow.confirm.mockReturnValueOnce(false);
    const { handleLogout } = mount();
    await handleLogout();
    expect(replace).not.toHaveBeenCalled();
    expect(h.signOut).not.toHaveBeenCalled();
  });
});

describe('useAuth: sesión que Auth ya cerró', () => {
  it('sin sesión de Auth pero con el día guardado: borra la caché sin esperar una cola que ya no es suya', async () => {
    store.set(MARKER, '2026-12-15');
    mount();
    h.authCallback?.(null);
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/acceso-denegado'));
    expect(h.flushPendingWrites).not.toHaveBeenCalled();
    expect(h.clearFirestoreCache).toHaveBeenCalledTimes(1);
    expect(h.signOut).not.toHaveBeenCalled();
  });
});

describe('useAuth: el cierre diario usa el día guardado en este equipo', () => {
  it('la misma cuenta entró hoy en otro equipo (lastSignInTime de hoy) y aquí quedó el día de ayer → /login', async () => {
    store.set(MARKER, '2000-01-01');
    mount();
    h.authCallback?.(user({ metadata: { lastSignInTime: new Date().toUTCString() } }));
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(h.flushPendingWrites).toHaveBeenCalledTimes(1);
    expect(h.signOut).toHaveBeenCalledTimes(1);
  });
});
