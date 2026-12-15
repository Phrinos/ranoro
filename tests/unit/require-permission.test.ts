// RequirePermission renderizado en servidor con dobles de sesión y permisos: nunca niega mientras los roles no están
// listos (criterio 3 del Corte 13: sin el destello de «Acceso restringido», AUTH-V06 / C1V-UX-02).
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  auth: { currentUser: { id: 'u1', role: 'Técnico' } as { id: string; role: string } | null, handleLogout: async () => {} },
  perms: { permissions: new Set<string>(), ready: false, failed: false, retry: () => {} },
  replace: vi.fn(),
}));

vi.mock('@/lib/contexts/auth-context', () => ({ useAuthContext: () => h.auth }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissionsState: () => h.perms }));
vi.mock('@/lib/workshop/use-workshop-config', () => ({
  useWorkshopConfig: () => ({ config: { features: { mecanica: false, facturacion: false } } }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: h.replace }),
  usePathname: () => '/usuarios',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement('a', { href }, children),
}));

const { RequirePermission } = await import('@/components/auth/RequirePermission');

const SECRET = 'CONTENIDO-PROTEGIDO';
const render = (props: { permission: string; redirectToHome?: boolean }) =>
  renderToStaticMarkup(createElement(RequirePermission, props, createElement('p', null, SECRET)));

beforeEach(() => {
  h.auth.currentUser = { id: 'u1', role: 'Técnico' };
  h.perms.permissions = new Set(['services:view']);
  h.perms.ready = false;
  h.perms.failed = false;
});

describe('RequirePermission espera a que los permisos estén listos', () => {
  it('sin ready: muestra la espera; ni niega ni muestra el contenido', () => {
    const html = render({ permission: 'admin:manage_users_roles' });
    expect(html).toContain('role="status"');
    expect(html).not.toContain('Acceso restringido');
    expect(html).not.toContain(SECRET);
  });

  it('sin ready, aunque traiga el permiso: todavía espera', () => {
    const html = render({ permission: 'services:view' });
    expect(html).toContain('role="status"');
    expect(html).not.toContain(SECRET);
  });

  it('sin sesión todavía: espera', () => {
    h.perms.ready = true;
    h.auth.currentUser = null;
    expect(render({ permission: 'services:view' })).toContain('role="status"');
  });

  it('listo y con el permiso: el contenido', () => {
    h.perms.ready = true;
    expect(render({ permission: 'services:view' })).toContain(SECRET);
  });

  it('listo y sin el permiso: el aviso con el regreso a su inicio', () => {
    h.perms.ready = true;
    const html = render({ permission: 'admin:manage_users_roles' });
    expect(html).toContain('Acceso restringido');
    expect(html).toContain('href="/servicios?tab=activos"');
    expect(html).not.toContain(SECRET);
  });

  it('listo, sin el permiso y con redirectToHome: espera la redirección en vez de negar', () => {
    h.perms.ready = true;
    const html = render({ permission: 'finances:view', redirectToHome: true });
    expect(html).toContain('role="status"');
    expect(html).not.toContain('Acceso restringido');
  });

  it('listo y sin ningún módulo: ofrece cerrar sesión', () => {
    h.perms.ready = true;
    h.perms.permissions = new Set();
    expect(render({ permission: 'services:view' })).toContain('Tu usuario no tiene módulos asignados');
  });

  it('los roles no llegaron: ofrece reintentar en vez de negar', () => {
    h.perms.failed = true;
    const html = render({ permission: 'services:view' });
    expect(html).toContain('No se pudieron cargar los permisos');
    expect(html).not.toContain('Acceso restringido');
  });
});
