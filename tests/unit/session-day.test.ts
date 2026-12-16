// Día de inicio de sesión guardado en este equipo (cierre automático diario, acta 013 BAJO-4 y acta 018).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOGIN_DATE_KEY, markSessionStart, readSessionDay } from '@/lib/auth/session-day';
import { isStaleSession } from '@/lib/auth/session-guard';
import { mxDayKey } from '@/lib/date-mx';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  Object.assign(globalThis, {
    window: {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window');
});

describe('markSessionStart', () => {
  it('un login fresco con el día de ayer guardado en el equipo ya no se toma por sesión vieja', () => {
    const now = new Date('2026-12-16T03:00:00Z'); // 21:00 del 15-dic en CDMX
    store.set(LOGIN_DATE_KEY, '2026-12-14');
    expect(isStaleSession(readSessionDay(), mxDayKey(now))).toBe(true);
    markSessionStart(now);
    expect(readSessionDay()).toBe('2026-12-15');
    expect(isStaleSession(readSessionDay(), mxDayKey(now))).toBe(false);
  });

  it('sin localStorage no truena', () => {
    Object.assign(globalThis, { window: {} });
    expect(() => markSessionStart()).not.toThrow();
    expect(readSessionDay()).toBeNull();
  });
});

describe('/login marca el día antes de entrar a la app', () => {
  const source = readFileSync(join(process.cwd(), 'src/app/login/page.tsx'), 'utf8');

  it('goNext (Google y el formulario del emulador) llama a markSessionStart antes de navegar', () => {
    const goNext = source.slice(source.indexOf('const goNext'), source.indexOf('const handleGoogleLogin'));
    expect(goNext).toMatch(/markSessionStart\(\);[\s\S]*router\.push\(/);
    expect(source).toMatch(/<EmulatorLoginForm onSignedIn=\{goNext\}/);
  });
});
