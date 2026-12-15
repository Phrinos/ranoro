// Server Actions de usuarios con dobles del Admin SDK: alta sobre cuenta huérfana y guardas del servidor (AUTH-22).
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface StoredUser {
  id: string;
  role?: string;
  isArchived?: boolean;
}

const h = vi.hoisted(() => ({
  actor: { uid: 'super-a', role: 'Superadministrador', isService: false },
  users: [] as StoredUser[],
  profileGet: vi.fn(),
  auth: {
    createUser: vi.fn(),
    getUserByEmail: vi.fn(),
    updateUser: vi.fn(),
    revokeRefreshTokens: vi.fn(),
  },
}));

vi.mock('@/lib/server-auth', () => ({ requireActionAuth: vi.fn(async () => h.actor) }));
vi.mock('@/lib/firebaseAdmin', () => ({
  getAdminAuth: () => h.auth,
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({ get: h.profileGet }),
      select: () => ({
        get: async () => ({
          docs: h.users.map((u) => ({ id: u.id, get: (field: keyof StoredUser) => u[field] })),
        }),
      }),
    }),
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
  h.users = [
    { id: 'super-a', role: 'Superadministrador' },
    { id: 'super-b', role: 'Superadministrador' },
    { id: 'tec', role: 'Tecnico' },
  ];
  h.auth.updateUser.mockResolvedValue({});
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
