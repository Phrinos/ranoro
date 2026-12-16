// Server Actions de usuarios con dobles del Admin SDK: alta sobre cuenta huérfana y guardas del servidor (AUTH-22).
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface StoredUser {
  id: string;
  role?: string;
  isArchived?: boolean;
}

const h = vi.hoisted(() => ({
  actor: { uid: 'super-a', role: 'Superadministrador', isService: false },
  /** Si se define, decide quién actúa según el idToken (para dos Superadministradores a la vez). */
  actorByToken: null as Record<string, string> | null,
  users: [] as StoredUser[],
  /** Cola que serializa las transacciones, como Firestore (un conflicto repite la transacción con datos nuevos). */
  txQueue: Promise.resolve() as Promise<unknown>,
  txCount: 0,
  /** Concurrencia optimista como el Admin SDK: el callback corre sin bloqueo y se repite si otro commit llegó antes. */
  optimistic: false,
  version: 0,
  directWrites: 0,
  profileGet: vi.fn(),
  auth: {
    createUser: vi.fn(),
    getUser: vi.fn(),
    getUserByEmail: vi.fn(),
    updateUser: vi.fn(),
    revokeRefreshTokens: vi.fn(),
  },
}));

vi.mock('@/lib/server-auth', () => ({
  requireActionAuth: vi.fn(async (token: string) =>
    h.actorByToken ? { ...h.actor, uid: h.actorByToken[token] } : h.actor,
  ),
}));
vi.mock('@/lib/firebaseAdmin', () => ({
  getAdminAuth: () => h.auth,
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        id,
        get: h.profileGet,
        set: async (patch: Partial<StoredUser>) => void Object.assign(h.users.find((u) => u.id === id) ?? {}, patch),
      }),
      select: () => ({
        get: async () => ({
          docs: h.users.map((u) => ({ id: u.id, get: (field: keyof StoredUser) => u[field] })),
        }),
      }),
    }),
    runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      if (h.optimistic) {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          h.txCount += 1;
          const start = h.version;
          const writes: [string, Partial<StoredUser>][] = [];
          const result = await fn({
            get: (query: { get: () => Promise<unknown> }) => query.get(),
            set: (ref: { id: string }, patch: Partial<StoredUser>) => void writes.push([ref.id, patch]),
          });
          await Promise.resolve();
          if (h.version !== start) continue;
          for (const [id, patch] of writes) Object.assign(h.users.find((u) => u.id === id) ?? {}, patch);
          if (writes.length > 0) h.version += 1;
          return result;
        }
        throw Object.assign(new Error('aborted'), { code: 'aborted' });
      }
      const run = h.txQueue.then(() => {
        h.txCount += 1;
        const tx = {
          get: (query: { get: () => Promise<unknown> }) => query.get(),
          set: (ref: { id: string }, patch: Partial<StoredUser>) => {
            const user = h.users.find((u) => u.id === ref.id);
            if (user) Object.assign(user, patch);
          },
        };
        return fn(tx);
      });
      h.txQueue = run.catch(() => undefined);
      return run;
    },
  }),
}));

const { syncFirebaseAuthUser, setUserArchivedAuthAction } = await import('@/app/(app)/usuarios/actions');

const alta = { idToken: 't', email: ' nuevo@taller.test ', name: 'Persona Nueva', role: 'Asesor' };

function orphan(providerIds: string[], disabled = false) {
  h.auth.createUser.mockRejectedValue(Object.assign(new Error('existe'), { code: 'auth/email-already-exists' }));
  h.auth.getUserByEmail.mockResolvedValue({
    uid: 'huerfana',
    disabled,
    providerData: providerIds.map((providerId) => ({ providerId })),
  });
  h.profileGet.mockResolvedValue({ exists: false });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.actor.uid = 'super-a';
  h.actorByToken = null;
  h.txCount = 0;
  h.optimistic = false;
  h.version = 0;
  h.users = [
    { id: 'super-a', role: 'Superadministrador' },
    { id: 'super-b', role: 'Superadministrador' },
    { id: 'tec', role: 'Tecnico' },
  ];
  h.auth.updateUser.mockResolvedValue({});
  h.auth.getUser.mockResolvedValue({});
  h.auth.getUserByEmail.mockImplementation(async (email: string) => ({ uid: email.split('@')[0] }));
  h.auth.revokeRefreshTokens.mockResolvedValue(undefined);
});

describe('alta que reusa una cuenta de Auth sin usuario del taller', () => {
  it('con contraseña (registro abierto): contraseña nueva aleatoria, rehabilitada y sin sesiones vivas', async () => {
    orphan(['password'], true);
    await expect(syncFirebaseAuthUser(alta)).resolves.toEqual({ ok: true, uid: 'huerfana' });
    expect(h.auth.getUserByEmail).toHaveBeenCalledWith('nuevo@taller.test');
    const [uid, patch] = h.auth.updateUser.mock.calls[0];
    expect(uid).toBe('huerfana');
    expect(patch).toMatchObject({ disabled: false, displayName: 'Persona Nueva' });
    expect(typeof patch.password).toBe('string');
    expect(patch.password.length).toBeGreaterThanOrEqual(16);
    expect(h.auth.revokeRefreshTokens).toHaveBeenCalledWith('huerfana');
  });

  it('creada al entrar con Google antes del alta: no se le agrega contraseña, pero se cierran sus sesiones', async () => {
    orphan(['google.com']);
    await expect(syncFirebaseAuthUser(alta)).resolves.toEqual({ ok: true, uid: 'huerfana' });
    expect(h.auth.updateUser.mock.calls[0][1]).not.toHaveProperty('password');
    expect(h.auth.revokeRefreshTokens).toHaveBeenCalledWith('huerfana');
  });

  it('si ya tiene usuario del taller es un duplicado y no se toca la cuenta', async () => {
    orphan(['password']);
    h.profileGet.mockResolvedValue({ exists: true });
    await expect(syncFirebaseAuthUser(alta)).resolves.toEqual({ ok: false, error: 'Ya hay un usuario con ese correo.' });
    expect(h.auth.updateUser).not.toHaveBeenCalled();
    expect(h.auth.revokeRefreshTokens).not.toHaveBeenCalled();
  });
});

describe('guardas en el servidor: archivar', () => {
  const archive = (userId: string) => setUserArchivedAuthAction({ idToken: 't', userId, archived: true });

  it('nadie se archiva a sí mismo: no toca Auth', async () => {
    await expect(archive('super-a')).resolves.toEqual({ success: false, error: 'No puedes archivarte a ti mismo.' });
    expect(h.auth.updateUser).not.toHaveBeenCalled();
    expect(h.auth.revokeRefreshTokens).not.toHaveBeenCalled();
  });

  it('el último Superadministrador activo no se archiva', async () => {
    h.users = [
      { id: 'super-a', role: 'Superadministrador' },
      { id: 'super-b', role: 'Superadministrador' },
      { id: 'super-c', role: 'Superadministrador', isArchived: true },
    ];
    h.actor.uid = 'super-a';
    // Con super-a y super-b activos sí se puede archivar a super-b…
    await expect(archive('super-b')).resolves.toEqual({ success: true });
    // …pero si quien actúa ya no figura como Superadministrador activo (una carrera: otro le cambió el rol), super-b es
    // el último y la guarda lo cuenta con lo que dice el servidor, no con el rol del token.
    h.users = [
      { id: 'super-a', role: 'Tecnico' },
      { id: 'super-b', role: 'Superadministrador' },
    ];
    vi.clearAllMocks();
    await expect(archive('super-b')).resolves.toEqual({
      success: false,
      error: 'Es el último Superadministrador activo: no se puede archivar.',
    });
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it('archivar a otro usuario sí deshabilita y revoca; restaurar no pasa por la guarda', async () => {
    await expect(archive('tec')).resolves.toEqual({ success: true });
    expect(h.auth.updateUser).toHaveBeenCalledWith('tec', { disabled: true });
    expect(h.auth.revokeRefreshTokens).toHaveBeenCalledWith('tec');
    vi.clearAllMocks();
    await expect(setUserArchivedAuthAction({ idToken: 't', userId: 'super-a', archived: false })).resolves.toEqual({
      success: true,
    });
    expect(h.auth.updateUser).toHaveBeenCalledWith('super-a', { disabled: false });
  });
});

describe('guardas en el servidor: cambiar el rol', () => {
  const edit = (id: string, role: string) =>
    syncFirebaseAuthUser({ idToken: 't', id, email: `${id}@taller.test`, name: id, role });

  it('nadie se quita a sí mismo el rol de Superadministrador', async () => {
    await expect(edit('super-a', 'Asesor')).resolves.toEqual({
      ok: false,
      error: 'No puedes quitarte el rol de Superadministrador a ti mismo.',
    });
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it('al último Superadministrador activo no se le cambia el rol', async () => {
    h.users = [
      { id: 'super-a', role: 'Superadministrador' },
      { id: 'super-b', role: 'Superadministrador' },
    ];
    h.actor.uid = 'otro-super-ya-archivado';
    h.users.push({ id: 'otro-super-ya-archivado', role: 'Superadministrador', isArchived: true });
    await expect(edit('super-b', 'Asesor')).resolves.toEqual({ ok: true, uid: 'super-b' });
    h.users = [{ id: 'super-b', role: 'Superadministrador' }];
    vi.clearAllMocks();
    await expect(edit('super-b', 'Técnico')).resolves.toEqual({
      ok: false,
      error: 'Es el último Superadministrador activo: no se le puede cambiar el rol.',
    });
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it('editar sin cambiar el rol, o cambiar el de otro rol, pasa', async () => {
    await expect(edit('super-a', 'Superadministrador')).resolves.toEqual({ ok: true, uid: 'super-a' });
    await expect(edit('tec', 'Asesor')).resolves.toEqual({ ok: true, uid: 'tec' });
  });
});

describe('guardas en el servidor: la comprobación y la escritura van juntas', () => {
  const archiveAs = (token: string, userId: string) =>
    setUserArchivedAuthAction({ idToken: token, userId, archived: true });
  const demoteAs = (token: string, id: string) =>
    syncFirebaseAuthUser({ idToken: token, id, email: `${id}@taller.test`, name: id, role: 'Asesor' });

  it('dos Superadministradores que se archivan a la vez no dejan cero activos', async () => {
    h.users = [
      { id: 'super-a', role: 'Superadministrador' },
      { id: 'super-b', role: 'Superadministrador' },
    ];
    h.actorByToken = { 'tok-a': 'super-a', 'tok-b': 'super-b' };
    const results = await Promise.all([archiveAs('tok-a', 'super-b'), archiveAs('tok-b', 'super-a')]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    expect(h.users.filter((u) => u.role === 'Superadministrador' && !u.isArchived)).toHaveLength(1);
  });

  it('dos Superadministradores que se quitan el rol a la vez no dejan cero', async () => {
    h.users = [
      { id: 'super-a', role: 'Superadministrador' },
      { id: 'super-b', role: 'Superadministrador' },
    ];
    h.actorByToken = { 'tok-a': 'super-a', 'tok-b': 'super-b' };
    const results = await Promise.all([demoteAs('tok-a', 'super-b'), demoteAs('tok-b', 'super-a')]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(h.users.filter((u) => u.role === 'Superadministrador')).toHaveLength(1);
  });

  it('archivar y cambiar el rol escriben en el servidor dentro de una transacción', async () => {
    await archiveAs('t', 'tec');
    expect(h.users.find((u) => u.id === 'tec')?.isArchived).toBe(true);
    await demoteAs('t', 'tec');
    expect(h.users.find((u) => u.id === 'tec')?.role).toBe('Asesor');
    expect(h.txCount).toBe(2);
  });

  it('con reintentos de la transacción, el que pierde no deja deshabilitada ninguna cuenta en Auth', async () => {
    h.optimistic = true;
    h.users = [
      { id: 'super-a', role: 'Superadministrador' },
      { id: 'super-b', role: 'Superadministrador' },
    ];
    h.actorByToken = { 'tok-a': 'super-a', 'tok-b': 'super-b' };
    const disabled = new Map<string, boolean>();
    h.auth.updateUser.mockImplementation(async (uid: string, patch: { disabled?: boolean }) => {
      if (patch.disabled !== undefined) disabled.set(uid, patch.disabled);
      return {};
    });
    const results = await Promise.all([archiveAs('tok-a', 'super-b'), archiveAs('tok-b', 'super-a')]);
    expect(h.txCount).toBeGreaterThan(2);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    expect(h.users.filter((u) => !u.isArchived)).toHaveLength(1);
    expect(['super-a', 'super-b'].filter((id) => disabled.get(id) !== true)).toHaveLength(1);
  });

  it('si Auth falla después de escribir, se deshace la escritura', async () => {
    h.auth.updateUser.mockRejectedValueOnce(Object.assign(new Error('caída'), { code: 'auth/internal-error' }));
    const result = await archiveAs('t', 'tec');
    expect(result.success).toBe(false);
    expect(h.users.find((u) => u.id === 'tec')?.isArchived).toBe(false);
  });

  it('un correo de otra cuenta se rechaza antes de escribir el rol', async () => {
    h.auth.getUserByEmail.mockResolvedValueOnce({ uid: 'otra-cuenta' });
    await expect(demoteAs('t', 'tec')).resolves.toEqual({ ok: false, error: 'Ya hay un usuario con ese correo.' });
    expect(h.txCount).toBe(0);
    expect(h.users.find((u) => u.id === 'tec')?.role).toBe('Tecnico');
  });

  it('un registro heredado sin cuenta de Auth no escribe el rol', async () => {
    h.auth.getUser.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'auth/user-not-found' }));
    const result = await demoteAs('t', 'tec');
    expect(result.ok).toBe(false);
    expect(h.txCount).toBe(0);
  });

  it('una guarda que bloquea no escribe nada', async () => {
    await archiveAs('t', 'super-a');
    expect(h.users.find((u) => u.id === 'super-a')?.isArchived).toBeUndefined();
  });
});
