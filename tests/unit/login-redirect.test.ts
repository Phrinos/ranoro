import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_AFTER_LOGIN, getSafeRedirectPath, signInErrorDestination } from '@/lib/auth/login-redirect';
import { ACCESS_DENIED_PATH, LOGIN_PATH, authEndedDestination } from '@/lib/auth/session-guard';

/** El login lee `?next=` con useSearchParams: el valor llega decodificado una vez, igual que aquí. */
const nextOf = (query: string) => getSafeRedirectPath(new URLSearchParams(query).get('next'));

/** Lo que haría el navegador con el resultado: debe quedarse en el mismo origen. */
const landsOn = (target: string) => new URL(target, 'https://ranoro.mx').origin;

describe('?next= del login: solo rutas del mismo sitio (SEC, redirección abierta)', () => {
  it.each([
    ['tabulador antes de la segunda diagonal', 'next=/%09/evil.example'],
    ['salto de línea', 'next=/%0A/evil.example'],
    ['retorno de carro', 'next=/%0D/evil.example'],
    ['DEL', 'next=/%7F/evil.example'],
    ['control C1 (NEL)', 'next=/%C2%85/evil.example'],
    ['diagonal invertida codificada', 'next=/%5Cevil.example'],
    ['diagonal invertida literal', 'next=/\\evil.example'],
    ['doble diagonal', 'next=//evil.example'],
    ['doble diagonal codificada', 'next=%2F%2Fevil.example'],
    ['esquema https', 'next=https://evil.example'],
    ['esquema en mayúsculas', 'next=HTTPS:%2F%2Fevil.example'],
    ['javascript:', 'next=javascript:alert(1)'],
    ['data:', 'next=data:text/html,hola'],
    ['doble codificación de diagonales', 'next=/%252F%252Fevil.example'],
    ['doble codificación sin diagonal inicial', 'next=%252F%252Fevil.example'],
    ['doble codificación de tabulador', 'next=/%2509/evil.example'],
    ['doble codificación de diagonal invertida', 'next=/%255Cevil.example'],
    ['punto que normaliza a //', 'next=/.//evil.example'],
    ['punto codificado que normaliza a //', 'next=/%2e//evil.example'],
    ['subir un nivel hasta //', 'next=/a/..//evil.example'],
    ['espacio', 'next=/ /evil.example'],
    ['vacío', 'next='],
    ['sin parámetro', 'otra=1'],
  ])('%s → %s vuelve al inicio por defecto', (_name, query) => {
    expect(nextOf(query)).toBe(DEFAULT_AFTER_LOGIN);
  });

  it.each([
    ['next=%2Fservicios%3Ftab%3Dactivos', '/servicios?tab=activos'],
    ['next=/servicios/abc123', '/servicios/abc123'],
    ['next=/punto-de-venta?tab=ventas%23fila', '/punto-de-venta?tab=ventas#fila'],
    ['next=%2Fvehiculos%3Fq%3DABC%252F123', '/vehiculos?q=ABC%2F123'],
  ])('ruta interna %s → %s', (query, expected) => {
    expect(nextOf(query)).toBe(expected);
    expect(landsOn(expected)).toBe('https://ranoro.mx');
  });

  it('nada de lo que devuelve sale del sitio, ni con entradas raras', () => {
    const raw = ['/%09/x', '/\t/x', '/\n/x', '/\\x', '//x', '/.//x', '/%2e%2e//x', '/a/../..//x', '/%2F/x', 'x', '/　/x'];
    for (const value of raw) expect(landsOn(getSafeRedirectPath(value))).toBe('https://ranoro.mx');
  });
});

describe('cuenta deshabilitada al entrar (AUTH-01)', () => {
  it('auth/user-disabled lleva a acceso denegado; los demás errores no', () => {
    expect(signInErrorDestination({ code: 'auth/user-disabled' })).toBe(ACCESS_DENIED_PATH);
    expect(signInErrorDestination({ code: 'auth/popup-closed-by-user' })).toBeNull();
    expect(signInErrorDestination({ code: 'auth/wrong-password' })).toBeNull();
    expect(signInErrorDestination(new Error('red'))).toBeNull();
  });

  it('una sola implementación de getSafeRedirectPath en src/ (la del helper)', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
    };
    walk(path.join(process.cwd(), 'src'));
    const defining = files.filter((file) => /function getSafeRedirectPath\b/.test(readFileSync(file, 'utf8')));
    expect(defining.map((file) => path.relative(process.cwd(), file))).toEqual(['src/lib/auth/login-redirect.ts']);
  });

  it('el login y el formulario del emulador usan el helper (el Corte 8 debe conservar las dos llamadas)', () => {
    const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');
    const login = read('src/app/login/page.tsx');
    expect(login).toMatch(/from ["']@\/lib\/auth\/login-redirect["']/);
    expect(login).not.toMatch(/function getSafeRedirectPath/);
    expect(login.match(/getSafeRedirectPath\(searchParams\.get\(["']next["']\)\)/g)?.length).toBeGreaterThanOrEqual(1);
    expect(login).toMatch(/signInErrorDestination\((?:error|err)\)/);
    expect(read('src/app/login/EmulatorLoginForm.tsx')).toMatch(/signInErrorDestination\(err\)/);
  });
});

describe('a dónde va la app cuando Auth dice «sin sesión» (AUTH-01)', () => {
  it('con la app cerrada: si quedó el día guardado, Auth descartó la sesión (archivado) → acceso denegado', () => {
    expect(authEndedDestination({ hadSession: false, probing: false, sessionMarker: true })).toBe(ACCESS_DENIED_PATH);
  });

  it('con la app abierta: al renovar el token, o con el día guardado → acceso denegado', () => {
    expect(authEndedDestination({ hadSession: true, probing: true, sessionMarker: false })).toBe(ACCESS_DENIED_PATH);
    expect(authEndedDestination({ hadSession: true, probing: false, sessionMarker: true })).toBe(ACCESS_DENIED_PATH);
  });

  it('otra pestaña salió (borró el día) → login; nunca hubo sesión → nada (lo resuelve el layout)', () => {
    expect(authEndedDestination({ hadSession: true, probing: false, sessionMarker: false })).toBe(LOGIN_PATH);
    expect(authEndedDestination({ hadSession: false, probing: false, sessionMarker: false })).toBeNull();
  });
});
