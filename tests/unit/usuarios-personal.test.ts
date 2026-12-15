import { describe, it, expect } from 'vitest';
import { guardUserChange, permissionsToSave, legacyRoles, tabFromParam } from '@/app/(app)/usuarios/lib/user-rules';
import { userFormSchema } from '@/schemas/user-form-schema';
import { ALL_PERMISSIONS } from '@/lib/permissions';

const admin = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: 'Superadministrador', ...extra });
const tech = (id: string) => ({ id, role: 'Tecnico' });

describe('guardUserChange (AUTH-22)', () => {
  const users = [admin('a'), admin('b'), tech('t')];

  it('nadie se archiva a sí mismo', () => {
    expect(guardUserChange({ actorId: 'a', target: users[0], users, change: { kind: 'archive' } })).toMatch(/ti mismo/);
    expect(guardUserChange({ actorId: 't', target: users[2], users, change: { kind: 'archive' } })).toMatch(/ti mismo/);
  });

  it('un Superadministrador no se quita su propio rol', () => {
    expect(guardUserChange({ actorId: 'a', target: users[0], users, change: { kind: 'role', role: 'Asesor' } })).toMatch(/a ti mismo/);
  });

  it('permite archivar o degradar a otro Superadministrador si queda otro activo', () => {
    expect(guardUserChange({ actorId: 'a', target: users[1], users, change: { kind: 'archive' } })).toBeNull();
    expect(guardUserChange({ actorId: 'a', target: users[1], users, change: { kind: 'role', role: 'Asesor' } })).toBeNull();
  });

  it('no deja archivar ni degradar al último Superadministrador activo', () => {
    const list = [admin('a'), admin('b', { isArchived: true }), tech('t')];
    expect(guardUserChange({ actorId: 't', target: list[0], users: list, change: { kind: 'archive' } })).toMatch(/último/);
    expect(guardUserChange({ actorId: 't', target: list[0], users: list, change: { kind: 'role', role: 'Técnico' } })).toMatch(/último/);
  });

  it('dejar el rol de Superadministrador igual no estorba', () => {
    const list = [admin('a')];
    expect(guardUserChange({ actorId: 'a', target: list[0], users: list, change: { kind: 'role', role: 'Superadministrador' } })).toBeNull();
  });

  it('degradar a un no Superadministrador es libre', () => {
    expect(guardUserChange({ actorId: 'a', target: users[2], users, change: { kind: 'role', role: 'Asesor' } })).toBeNull();
  });
});

describe('permissionsToSave', () => {
  it('solo ids del catálogo, sin repetir y en su orden', () => {
    const [first, second] = ALL_PERMISSIONS;
    const saved = permissionsToSave([second.id, 'inventado:x', first.id, second.id]);
    expect(saved).toEqual([first.id, second.id]);
  });

  it('una selección vacía guarda lista vacía', () => {
    expect(permissionsToSave([])).toEqual([]);
  });
});

describe('legacyRoles', () => {
  it('lista los roles no fijos con sus usuarios y deja fuera los tres fijos', () => {
    const roles = [
      { id: '1', name: 'Superadministrador' },
      { id: '2', name: 'Tecnico' },
      { id: '3', name: 'Recepcionista' },
      { id: '4', name: 'Cajero' },
    ];
    const users = [{ id: 'u1', role: 'Recepcionista' }, { id: 'u2', role: ' recepcionista ' }, { id: 'u3', role: 'Asesor' }];
    const result = legacyRoles(roles, users);
    expect(result.map((r) => [r.role.id, r.userCount])).toEqual([['3', 2], ['4', 0]]);
  });
});

describe('tabFromParam', () => {
  const tabs = ['directorio', 'comisiones'] as const;
  it('usa la pestaña de la URL si es válida y cae a la primera si no', () => {
    expect(tabFromParam('comisiones', tabs)).toBe('comisiones');
    expect(tabFromParam('otra', tabs)).toBe('directorio');
    expect(tabFromParam(null, tabs)).toBe('directorio');
  });
});

describe('userFormSchema', () => {
  const base = { name: 'Ana López', email: 'ana@ranoro.mx', role: 'Asesor' };

  it('acepta solo los tres roles fijos', () => {
    expect(userFormSchema.safeParse(base).success).toBe(true);
    expect(userFormSchema.safeParse({ ...base, role: 'Técnico' }).success).toBe(true);
    expect(userFormSchema.safeParse({ ...base, role: 'Admin' }).success).toBe(false);
    expect(userFormSchema.safeParse({ ...base, role: 'Tecnico' }).success).toBe(false);
  });

  it('no deja pasar contraseña ni bandera de archivado', () => {
    const parsed = userFormSchema.parse({ ...base, password: 'secreto1', isArchived: true });
    expect(parsed).not.toHaveProperty('password');
    expect(parsed).not.toHaveProperty('isArchived');
  });

  it('el rol faltante da un error por campo en español', () => {
    const result = userFormSchema.safeParse({ name: 'Ana López', email: 'ana@ranoro.mx' });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.find((i) => i.path[0] === 'role')?.message).toBe('Debe seleccionar un rol.');
  });
});
