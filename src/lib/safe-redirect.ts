// src/lib/safe-redirect.ts
// A dónde vuelve /login después de entrar (`?next=`). Solo rutas del mismo sitio: sin esto, `?next=/%09/evil.example`
// pasaba la revisión por prefijo y el navegador, que borra tabuladores y saltos de línea de las URL, lo abría como
// `//evil.example` (AUTH-V04).

export const DEFAULT_AFTER_LOGIN = '/dashboard';

const PROBE_ORIGIN = 'https://ranoro.invalid';
/** Controles C0, DEL y la barra invertida: el analizador de URL los borra o los trata como «/». */
function hasUnsafeChar(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f || char === '\\') return true;
  }
  return false;
}

export function getSafeRedirectPath(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_AFTER_LOGIN;
  const value = raw.trim();
  if (!value.startsWith('/') || hasUnsafeChar(value)) return DEFAULT_AFTER_LOGIN;
  let url: URL;
  try {
    url = new URL(value, PROBE_ORIGIN);
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
  if (url.origin !== PROBE_ORIGIN) return DEFAULT_AFTER_LOGIN;
  const path = `${url.pathname}${url.search}${url.hash}`;
  // Los segmentos con punto se resuelven aquí: `/.//evil.example` sale como `//evil.example`, que el router abre en
  // otro origen. Lo que se devuelve también debe ser una ruta del sitio.
  if (path.startsWith('//')) return DEFAULT_AFTER_LOGIN;
  return path;
}
