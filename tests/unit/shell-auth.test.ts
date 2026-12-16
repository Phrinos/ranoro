import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  confirmAccess,
  isStaleSession,
  retryDelayMs,
  verdictFromRead,
  type AccessProbe,
  type ProfileRead,
} from '@/lib/auth/session-guard';
import { findRoleDoc, fixedRoleFromName, isSuperAdminRole, roleKey, ruleRoleOf } from '@/lib/roles';
import { permissionsFor } from '@/hooks/usePermissions';
import { ALL_PERMISSIONS } from '@/lib/permissions';
import {
  NAV_SECTIONS,
  activeNavItemId,
  homeHref,
  isNavItemPaused,
  visibleNavSections,
  type NavFlags,
} from '@/lib/navigation';
import { confirmLeave, registerLeaveGuard } from '@/lib/leave-guard';
import type { AppRole } from '@/types';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

const OFF: NavFlags = { mecanica: false, facturacion: false };
const ALL = new Set(ALL_PERMISSIONS.map((p) => p.id));
/** Permisos del Técnico tal como están hoy en producción (appRoles «Tecnico», ids viejos incluidos). */
const TECNICO_PROD = ['dashboard:view', 'services:edit', 'services:view_history', 'services:view'];

const server = (data: Record<string, unknown> | undefined): ProfileRead => ({ exists: Boolean(data), fromCache: false, data });
const cache = (data: Record<string, unknown> | undefined): ProfileRead => ({ exists: Boolean(data), fromCache: true, data });
const fbError = (code: string) => Object.assign(new Error(code), { code });

function probe(overrides: Partial<AccessProbe> = {}): AccessProbe & { refreshToken: ReturnType<typeof vi.fn>; readFromServer: ReturnType<typeof vi.fn> } {
  return {
    refreshToken: vi.fn(overrides.refreshToken ?? (async () => 'token')),
    readFromServer: vi.fn(overrides.readFromServer ?? (async () => server({ role: 'Asesor' }))),
  };
}

describe('session-guard: solo un dato definitivo expulsa (AUTH-01, AUTH-24)', () => {
  it('cierre diario: vence la sesión cuyo día guardado en este equipo es anterior', () => {
    expect(isStaleSession(null, '2026-12-15')).toBe(false);
    expect(isStaleSession('2026-12-15', '2026-12-15')).toBe(false);
    expect(isStaleSession('2026-12-14', '2026-12-15')).toBe(true);
  });

  it('una lectura de caché nunca expulsa, ni vacía ni archivada', () => {
    expect(verdictFromRead(cache(undefined))).toEqual({ kind: 'wait' });
    expect(verdictFromRead(cache({ role: 'Asesor', isArchived: true }))).toEqual({ kind: 'wait' });
  });

  it('el servidor sin perfil o con el perfil archivado expulsa', () => {
    expect(verdictFromRead(server(undefined))).toEqual({ kind: 'expel', reason: 'missing' });
    expect(verdictFromRead(server({ role: 'Asesor', isArchived: true }))).toEqual({ kind: 'expel', reason: 'archived' });
  });

  it('un perfil activo deja pasar, venga de caché o de servidor', () => {
    expect(verdictFromRead(cache({ role: 'Asesor' }))).toEqual({ kind: 'active', data: { role: 'Asesor' } });
    expect(verdictFromRead(server({ role: 'Asesor', isArchived: false }))).toMatchObject({ kind: 'active' });
  });

  it('un error que no es permission-denied espera sin consultar nada', async () => {
    const p = probe();
    await expect(confirmAccess(p, fbError('unavailable'))).resolves.toEqual({ kind: 'wait' });
    await expect(confirmAccess(p, new Error('sin código'))).resolves.toEqual({ kind: 'wait' });
    expect(p.refreshToken).not.toHaveBeenCalled();
    expect(p.readFromServer).not.toHaveBeenCalled();
  });

  it('un permission-denied pasajero no expulsa: tras renovar el token el servidor dice activo', async () => {
    const p = probe();
    await expect(confirmAccess(p, fbError('permission-denied'))).resolves.toMatchObject({ kind: 'active' });
    expect(p.refreshToken).toHaveBeenCalledTimes(1);
    expect(p.readFromServer).toHaveBeenCalledTimes(1);
  });

  it('cuenta deshabilitada (Archivar) al renovar el token: expulsa', async () => {
    const p = probe({ refreshToken: async () => Promise.reject(fbError('auth/user-disabled')) });
    await expect(confirmAccess(p, fbError('permission-denied'))).resolves.toEqual({ kind: 'expel', reason: 'disabled' });
    expect(p.readFromServer).not.toHaveBeenCalled();
  });

  it('sin red al renovar el token: espera', async () => {
    const p = probe({ refreshToken: async () => Promise.reject(fbError('auth/network-request-failed')) });
    await expect(confirmAccess(p, fbError('permission-denied'))).resolves.toEqual({ kind: 'wait' });
  });

  it('la negación sigue con token nuevo y lectura del servidor: expulsa', async () => {
    const p = probe({ readFromServer: async () => Promise.reject(fbError('permission-denied')) });
    await expect(confirmAccess(p, fbError('permission-denied'))).resolves.toEqual({ kind: 'expel', reason: 'denied' });
  });

  it('la lectura del servidor falla por red: espera; dice archivado: expulsa', async () => {
    await expect(
      confirmAccess(probe({ readFromServer: async () => Promise.reject(fbError('unavailable')) }), fbError('permission-denied')),
    ).resolves.toEqual({ kind: 'wait' });
    await expect(
      confirmAccess(probe({ readFromServer: async () => server({ isArchived: true }) }), fbError('permission-denied')),
    ).resolves.toEqual({ kind: 'expel', reason: 'archived' });
  });

  it('los reintentos crecen y se topan', () => {
    expect([0, 1, 2, 3, 9, -1].map(retryDelayMs)).toEqual([2000, 5000, 15000, 30000, 30000, 2000]);
  });
});

describe('roles fijos (D26, SEC-10)', () => {
  it('ruleRoleOf acepta solo el texto exacto que leen las reglas', () => {
    expect(ruleRoleOf('Superadministrador')).toBe('Superadministrador');
    expect(ruleRoleOf('Tecnico')).toBe('Técnico');
    expect(ruleRoleOf('Técnico')).toBe('Técnico');
    for (const bad of ['tecnico', ' Asesor', 'Admin', 'toString', '__proto__', '', undefined, null, 7, {}]) {
      expect(ruleRoleOf(bad)).toBeNull();
    }
  });

  it('fixedRoleFromName y findRoleDoc ignoran acentos y mayúsculas para leer appRoles', () => {
    expect(roleKey(' TÉCNICO ')).toBe('tecnico');
    expect(fixedRoleFromName('tecnico')).toBe('Técnico');
    expect(fixedRoleFromName('Gerente')).toBeNull();
    const docs = [null, { name: 7 }, { id: 'x', name: 'Tecnico' }];
    expect(findRoleDoc(docs, 'Técnico')).toEqual({ id: 'x', name: 'Tecnico' });
    expect(findRoleDoc(docs, 'Asesor')).toBeUndefined();
    expect(isSuperAdminRole('superadministrador')).toBe(false);
  });
});

describe('permissionsFor (C1V-AUTH-B01, SHARED-21)', () => {
  const roles = [
    { id: 't', name: 'Tecnico', permissions: TECNICO_PROD },
    { id: 'a', name: 'Admin', permissions: ['finances:view'] },
  ] as AppRole[];

  it('no truena con usuario, rol, nombre o permisos ausentes o de otro tipo', () => {
    const messy = [null, undefined, { id: 'n' }, { id: 'p', name: 'Asesor', permissions: 'services:view' }] as unknown as AppRole[];
    expect(permissionsFor(null, messy).size).toBe(0);
    expect(permissionsFor({}, messy).size).toBe(0);
    expect(permissionsFor({ role: 42 }, messy).size).toBe(0);
    expect(permissionsFor({ role: 'Asesor' }, messy).size).toBe(0);
  });

  it('el Superadministrador tiene todo aunque no carguen los roles', () => {
    expect(permissionsFor({ role: 'Superadministrador' }, [])).toEqual(ALL);
  });

  it('el Técnico de producción («Tecnico» sin acento) ve órdenes y no dinero', () => {
    const perms = permissionsFor({ role: 'Tecnico' }, roles);
    expect([...perms].sort()).toEqual(['services:edit', 'services:view']);
  });

  it('un rol que las reglas no reconocen no recibe nada aunque exista en appRoles', () => {
    expect(permissionsFor({ role: 'Admin' }, roles).size).toBe(0);
  });
});

describe('menú: catálogo, ítem activo e inicio por rol (SHARED-20, SHARED-05)', () => {
  const items = NAV_SECTIONS.flatMap((s) => s.items);
  const search = (query: string) => new URLSearchParams(query);
  const active = (pathname: string, query = '') => activeNavItemId(items, pathname, search(query));

  it('ids únicos, permisos del catálogo y padres dentro de su sección', () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    for (const item of items) for (const p of item.permissions) expect(ALL.has(p), `${item.id}: ${p}`).toBe(true);
    for (const section of NAV_SECTIONS) {
      for (const item of section.items.filter((i) => i.parent)) {
        expect(section.items.some((i) => i.id === item.parent)).toBe(true);
      }
    }
  });

  it('marca un solo ítem por URL, con la pestaña de la página', () => {
    expect(active('/servicios')).toBe('ordenes');
    expect(active('/servicios', 'tab=activos')).toBe('ordenes');
    expect(active('/servicios', 'tab=historial')).toBe('historial');
    expect(active('/servicios', 'tab=cotizaciones')).toBe('cotizaciones');
    expect(active('/servicios', 'tab=categorias')).toBe('ordenes');
    expect(active('/servicios/RNR-0142')).toBe('ordenes');
    expect(active('/servicios/nuevo')).toBe('ordenes');
    expect(active('/punto-de-venta')).toBe('inventario');
    expect(active('/punto-de-venta', 'tab=ventas')).toBe('ventas');
    expect(active('/punto-de-venta', 'tab=credito')).toBe('credito');
    expect(active('/punto-de-venta/nueva-venta')).toBe('punto-de-venta');
    expect(active('/administracion', 'tab=movimientos')).toBe('caja');
    expect(active('/administracion/cortes')).toBe('caja');
    expect(active('/vehiculos/abc/')).toBe('vehiculos');
    expect(active('/usuarios/nuevo')).toBe('usuarios');
    expect(active('/agenda')).toBe('agenda');
    expect(active('/sistema-de-diseno')).toBeNull();
    expect(activeNavItemId(items, '/servicios', null)).toBe('ordenes');
  });

  it('lo mecánico sale solo con el flag (D13) y Facturación avisa la pausa (D16)', () => {
    const ids = (flags: NavFlags) => visibleNavSections(ALL, flags, 'Superadministrador').flatMap((s) => s.items.map((i) => i.id));
    expect(ids(OFF)).not.toContain('precios');
    expect(ids({ ...OFF, mecanica: true })).toContain('precios');
    const facturacion = items.find((i) => i.id === 'facturacion')!;
    expect(isNavItemPaused(facturacion, OFF)).toBe(true);
    expect(isNavItemPaused(facturacion, { ...OFF, facturacion: true })).toBe(false);
  });

  it('el Técnico ve solo el taller, sin tablero ni dinero, y su inicio es Órdenes', () => {
    const perms = permissionsFor({ role: 'Tecnico' }, [{ id: 't', name: 'Tecnico', permissions: TECNICO_PROD } as AppRole]);
    const sections = visibleNavSections(perms, OFF, 'Tecnico');
    expect(sections.map((s) => s.id)).toEqual(['taller']);
    expect(sections[0].items.map((i) => i.id)).toEqual(['ordenes', 'cotizaciones', 'historial', 'agenda']);
    expect(homeHref(perms, OFF, 'Tecnico')).toBe('/servicios?tab=activos');
  });

  it('«Solicitudes» solo la ve el staff: el Técnico tiene services:view y no la ve (Corte 11)', () => {
    const ids = (role: string) => visibleNavSections(new Set(['services:view']), OFF, role).flatMap((sec) => sec.items.map((i) => i.id));
    expect(ids('Superadministrador')).toContain('solicitudes');
    expect(ids('Asesor')).toContain('solicitudes');
    expect(ids('Técnico')).not.toContain('solicitudes');
    expect(ids('Tecnico')).not.toContain('solicitudes');
    expect(visibleNavSections(new Set(['services:view']), OFF, undefined).flatMap((sec) => sec.items.map((i) => i.id))).not.toContain('solicitudes');
    const gate = read('src/app/(app)/solicitudes/page.tsx');
    expect(gate).toMatch(/quoteInboxAbilities\(permissions, currentUser\?\.role\);\s*if \(!abilities\.view\) return <QuoteStaffOnly \/>/);
  });

  it('inicio: tablero con finances:view; si no, el primero de su menú; sin módulos, null', () => {
    expect(homeHref(ALL, OFF, 'Superadministrador')).toBe('/dashboard');
    expect(homeHref(new Set(['pos:create_sale', 'inventory:view']), OFF, 'Asesor')).toBe('/punto-de-venta/nueva-venta');
    expect(homeHref(new Set(['admin:settings']), OFF, 'Superadministrador')).toBe('/opciones');
    expect(homeHref(new Set(), OFF, 'Asesor')).toBeNull();
  });

  it('cada ítem del menú y su página piden los mismos permisos', () => {
    const pages: Record<string, string> = {
      tablero: 'src/app/(app)/dashboard/page.tsx',
      ordenes: 'src/app/(app)/servicios/page.tsx',
      agenda: 'src/app/(app)/agenda/page.tsx',
      'punto-de-venta': 'src/app/(app)/punto-de-venta/nueva-venta/page.tsx',
      caja: 'src/app/(app)/administracion/page.tsx',
      facturacion: 'src/app/(app)/facturacion/page.tsx',
      personal: 'src/app/(app)/personal/page.tsx',
      usuarios: 'src/app/(app)/usuarios/page.tsx',
      opciones: 'src/app/(app)/opciones/page.tsx',
      precios: 'src/app/(app)/listadeprecios/page.tsx',
    };
    for (const [id, file] of Object.entries(pages)) {
      const source = read(file);
      for (const p of items.find((i) => i.id === id)!.permissions) {
        expect(source, `${id} → ${file} no pide ${p}`).toContain(`"${p}"`);
      }
    }
  });
});

describe('aviso de cambios sin guardar al salir por el menú', () => {
  it('pregunta solo mientras hay una pantalla registrada y respeta la respuesta', () => {
    const ask = vi.fn(() => false);
    expect(confirmLeave(ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    const unregister = registerLeaveGuard(() => true);
    expect(confirmLeave(ask)).toBe(false);
    expect(confirmLeave(() => true)).toBe(true);
    unregister();
    expect(confirmLeave(ask)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('useAutosave registra la guarda mientras hay cambios pendientes', () => {
    expect(read('src/hooks/useAutosave.ts')).toMatch(/if \(!enabled \|\| !hasUnsavedChanges\) return;\s*return registerLeaveGuard\(/);
  });
});

describe('grep-gates del shell (Corte 13)', () => {
  const COLOR_LITERAL =
    /#[0-9a-fA-F]{3,8}\b|rgba?\(|\b(?:bg|text|border|ring|fill|stroke|from|to|via|shadow)-(?:white|black|(?:red|green|blue|gray|zinc|neutral|slate|stone|orange|amber|yellow|emerald|purple|rose)-\d{2,3})\b/;
  const SHELL = [
    'src/components/layout/app-sidebar.tsx',
    'src/components/auth/RequirePermission.tsx',
    'src/app/(app)/AppClientLayout.tsx',
    'src/components/layout/tabbed-page-layout.tsx',
  ];

  function sourceFiles(dir: string): string[] {
    return readdirSync(path.join(ROOT, dir)).flatMap((entry) => {
      const rel = path.join(dir, entry);
      return statSync(path.join(ROOT, rel)).isDirectory() ? sourceFiles(rel) : /\.tsx?$/.test(entry) ? [rel] : [];
    });
  }
  const src = sourceFiles('src').map((file) => ({ file, text: read(file) }));

  it('el shell solo usa tokens (D11: menú claro, rojo solo de marca)', () => {
    const offenders = SHELL.flatMap((file) =>
      read(file)
        .split('\n')
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => COLOR_LITERAL.test(line))
        .map(({ line, i }) => `${file}:${i + 1}: ${line.trim()}`),
    );
    expect(offenders).toEqual([]);
  });

  it('sin campana (D28), sin usuario de respaldo y sin perfil en localStorage (AUTH-16)', () => {
    expect(src.filter(({ text }) => /NotificationBell|defaultSuperAdmin/.test(text)).map(({ file }) => file)).toEqual([]);
    expect(
      src.filter(({ text }) => /getItem\(\s*(AUTH_USER_LOCALSTORAGE_KEY|['"]authUser['"])/.test(text)).map(({ file }) => file),
    ).toEqual([]);
  });

  it('el menú usa el cálculo único de permisos (SHARED-21)', () => {
    const sidebar = read('src/components/layout/app-sidebar.tsx');
    expect(sidebar).toContain('usePermissionsState');
    expect(sidebar).not.toMatch(/normalizePermissions|useRoles\b|role === ['"]Superadministrador['"]/);
  });

  it('salir borra la caché persistente de Firestore (C1V-SEC-CACHE-01)', () => {
    const client = read('src/lib/firebaseClient.ts');
    expect(client).toMatch(/await terminate\(db\);\s*await clearIndexedDbPersistence\(db\);/);
    expect(read('src/hooks/useAuth.ts')).toMatch(/await signOut\(auth\);[\s\S]{0,200}await clearFirestoreCache\(\);/);
  });

  it('una sesión por navegador: nadie mueve la persistencia de Auth (abrir otra pestaña sacaba a las dos)', () => {
    expect(src.filter(({ text }) => /\bsetPersistence\s*\(/.test(text)).map(({ file }) => file)).toEqual([]);
  });

  it('si Auth ya cerró la sesión no se llama signOut y el destino sale de authEndedDestination (conducta: use-auth.test.ts)', () => {
    const hook = read('src/hooks/useAuth.ts');
    expect(hook).toMatch(/authEndedDestination\(\{[\s\S]{0,200}sessionMarker: readStorage\(LOGIN_DATE_KEY\) !== null,/);
    expect(hook).toMatch(/endSession\(destination, \{ signOut: false \}\);/);
    expect(hook).toMatch(/if \(doSignOut && auth\)/);
  });

  it('salir no pierde escrituras en cola: se espera al servidor antes del signOut y, sin red, se pregunta', () => {
    expect(read('src/lib/firebaseClient.ts')).toMatch(/waitForPendingWrites\(db\)/);
    const hook = read('src/hooks/useAuth.ts');
    expect(hook).toMatch(/const synced = keepUnsyncedWrites \? await flushPendingWrites\(\) : true;[\s\S]{0,120}await signOut\(auth\)/);
    expect(hook).toMatch(/if \(synced\) await clearFirestoreCache\(\);/);
    expect(hook).toMatch(/if \(!\(await flushPendingWrites\(\)\) && !window\.confirm\(UNSYNCED_LOGOUT_MESSAGE\)\) return;\s*await endSession\(LOGIN_PATH\);/);
    expect(hook.match(/keepUnsyncedWrites: true/g)).toHaveLength(2);
  });
});
