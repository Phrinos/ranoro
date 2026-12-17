import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firebaseConfig } from '@/lib/firebase.config';

const ROOT = path.resolve(import.meta.dirname, '../..');

type HeaderRule = { source: string; headers: Array<{ key: string; value: string }> };

const EMULATOR_ENV = {
  NEXT_PUBLIC_USE_EMULATORS: '1',
  NEXT_PUBLIC_EMU_HOST: '127.0.0.1',
  NEXT_PUBLIC_EMU_AUTH_PORT: '9110',
  NEXT_PUBLIC_EMU_FIRESTORE_PORT: '8191',
  NEXT_PUBLIC_EMU_STORAGE_PORT: '9309',
};
const NO_EMULATOR_ENV = Object.fromEntries(Object.keys(EMULATOR_ENV).map((key) => [key, '']));

/** Evalúa next.config.mjs desde cero con el entorno dado (la CSP se arma al cargar el módulo). */
async function loadHeaders(nodeEnv: string, env: Record<string, string>): Promise<HeaderRule[]> {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', nodeEnv);
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const { default: config } = await import('../../next.config.mjs');
  if (!config.headers) throw new Error('next.config.mjs ya no define headers()');
  return (await config.headers()) as HeaderRule[];
}

function header(rules: HeaderRule[], source: string, key: string): string | undefined {
  return rules.find((rule) => rule.source === source)?.headers.find((h) => h.key === key)?.value;
}

function cspDirectives(rules: HeaderRule[]): Map<string, string[]> {
  const value = header(rules, '/(.*)', 'Content-Security-Policy');
  if (!value) throw new Error('Falta Content-Security-Policy en /(.*)');
  return new Map(
    value
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter((tokens) => tokens[0])
      .map(([name, ...sources]) => [name, sources] as [string, string[]]),
  );
}

const all = (csp: Map<string, string[]>) => [...csp.values()].flat();

describe('cabeceras de seguridad en producción', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('la CSP se aplica (no solo se reporta) a todas las rutas', async () => {
    const rules = await loadHeaders('production', NO_EMULATOR_ENV);
    const keys = rules.flatMap((rule) => rule.headers.map((h) => h.key));
    expect(keys).toContain('Content-Security-Policy');
    expect(keys).not.toContain('Content-Security-Policy-Report-Only');
    expect(rules.find((rule) => rule.headers.some((h) => h.key === 'Content-Security-Policy'))?.source).toBe('/(.*)');
  });

  it('cierra plugins, <base>, formularios ajenos y marcos de terceros', async () => {
    const csp = cspDirectives(await loadHeaders('production', NO_EMULATOR_ENV));
    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    // react-to-print imprime desde un iframe del mismo origen: 'self', nunca un tercero.
    expect(csp.get('frame-ancestors')).toEqual(["'self'"]);
    expect(csp.has('upgrade-insecure-requests')).toBe(true);
  });

  it('sin eval, sin comodines y sin orígenes http en producción', async () => {
    const csp = cspDirectives(await loadHeaders('production', NO_EMULATOR_ENV));
    expect(csp.get('script-src')).not.toContain("'unsafe-eval'");
    for (const source of all(csp)) {
      expect(source).not.toMatch(/\*/);
      expect(source).not.toMatch(/^http:/);
      // Un esquema solo («https:») permitiría cualquier host.
      expect(source).not.toBe('https:');
    }
  });

  it('permite el mapa embebido de /ubicacion', async () => {
    const csp = cspDirectives(await loadHeaders('production', NO_EMULATOR_ENV));
    const source = readFileSync(path.join(ROOT, 'src/app/(site)/_components/location.tsx'), 'utf8');
    const embedOrigin = source.match(/MAP_EMBED_URL = `(https:\/\/[^/`]+)/)?.[1];
    expect(embedOrigin).toBe('https://www.google.com');
    expect(csp.get('frame-src')).toContain(embedOrigin);
  });

  it('permite el login con Google de Firebase Auth (popup) y las APIs de Firebase que usa el navegador', async () => {
    const csp = cspDirectives(await loadHeaders('production', NO_EMULATOR_ENV));
    expect(csp.get('script-src')).toContain('https://apis.google.com');
    expect(csp.get('frame-src')).toContain(`https://${firebaseConfig.authDomain}`);
    expect(csp.get('connect-src')).toEqual(
      expect.arrayContaining([
        "'self'",
        'https://apis.google.com',
        'https://identitytoolkit.googleapis.com',
        'https://securetoken.googleapis.com',
        'https://firestore.googleapis.com',
        'https://firebasestorage.googleapis.com',
        `https://us-central1-${firebaseConfig.projectId}.cloudfunctions.net`,
      ]),
    );
    expect(all(csp).filter((source) => source.includes('iconify'))).toEqual([]);
  });

  it('muestra fotos de Storage, vistas previas blob: y firmas data:', async () => {
    const csp = cspDirectives(await loadHeaders('production', NO_EMULATOR_ENV));
    expect(csp.get('img-src')).toEqual(
      expect.arrayContaining(["'self'", 'blob:', 'data:', 'https://firebasestorage.googleapis.com']),
    );
    expect(csp.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it('HSTS, X-Frame-Options, Referrer-Policy, nosniff y Permissions-Policy', async () => {
    const rules = await loadHeaders('production', NO_EMULATOR_ENV);
    const hsts = header(rules, '/(.*)', 'Strict-Transport-Security') ?? '';
    expect(Number(hsts.match(/max-age=(\d+)/)?.[1])).toBeGreaterThanOrEqual(31536000);
    expect(hsts).toContain('includeSubDomains');
    expect(header(rules, '/(.*)', 'X-Frame-Options')).toBe('SAMEORIGIN');
    expect(header(rules, '/(.*)', 'Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(header(rules, '/(.*)', 'X-Content-Type-Options')).toBe('nosniff');
    const permissions = header(rules, '/(.*)', 'Permissions-Policy') ?? '';
    expect(permissions).toContain('microphone=()');
    expect(permissions).toContain('geolocation=()');
    expect(header(rules, '/s/:path*', 'X-Robots-Tag')).toContain('noindex');
  });
});

describe('CSP en desarrollo y con emuladores', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('next dev con emuladores: eval solo aquí y los orígenes http de los emuladores', async () => {
    const csp = cspDirectives(await loadHeaders('development', EMULATOR_ENV));
    expect(csp.get('script-src')).toContain("'unsafe-eval'");
    expect(csp.get('connect-src')).toEqual(
      expect.arrayContaining(['http://127.0.0.1:9110', 'http://127.0.0.1:8191', 'http://127.0.0.1:9309']),
    );
    expect(csp.get('frame-src')).toContain('http://127.0.0.1:9110');
    expect(csp.get('img-src')).toContain('http://127.0.0.1:9309');
    expect(csp.has('upgrade-insecure-requests')).toBe(false);
  });

  it('next dev sin emuladores no abre orígenes http', async () => {
    const csp = cspDirectives(await loadHeaders('development', NO_EMULATOR_ENV));
    expect(all(csp).filter((source) => source.startsWith('http:'))).toEqual([]);
    expect(csp.has('upgrade-insecure-requests')).toBe(false);
  });

  it('build de producción de un carril (emuladores): sin eval y sin subir http a https', async () => {
    const csp = cspDirectives(await loadHeaders('production', EMULATOR_ENV));
    expect(csp.get('script-src')).not.toContain("'unsafe-eval'");
    expect(csp.get('connect-src')).toContain('http://127.0.0.1:8191');
    expect(csp.has('upgrade-insecure-requests')).toBe(false);
  });
});
