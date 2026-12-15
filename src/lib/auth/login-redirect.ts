// src/lib/auth/login-redirect.ts
// A dónde va alguien al entrar o al no poder entrar (Corte 13, AUTH-01 y SEC). Sin React ni Firebase, para probarlo en
// Node. La pantalla de acceso (la rediseña el Corte 8) debe seguir llamando a las dos funciones exportadas.
import { ACCESS_DENIED_PATH, errorCode } from './session-guard';

export const DEFAULT_AFTER_LOGIN = '/dashboard';

const PROBE_ORIGIN = 'https://ranoro.invalid';
/** Controles o diagonales codificados en la ruta: otra decodificación más adelante rearmaría `//host`. */
const UNSAFE_ENCODED_IN_PATH = /%(?:[01][0-9a-f]|7f|2f|5c)/i;

/** Controles C0/C1, espacios y la diagonal invertida: el parser de URL quita tabuladores y saltos y lee `\` como `/`. */
function hasUnsafeChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f) || ch === '\\') return true;
  }
  return false;
}

/**
 * La ruta interna a la que se puede volver después de entrar (`?next=`), o `DEFAULT_AFTER_LOGIN`. Solo acepta una ruta
 * del mismo sitio: nada de esquemas, `//host`, `/\host`, `/%09/host` ni rutas que al normalizarse queden como `//host`
 * (`/.//host`, `/a/..//host`). Única implementación (AUTH-V04, cortes 8 y 13): los espacios de los extremos se recortan;
 * cualquier control o espacio dentro de la ruta la invalida.
 */
export function getSafeRedirectPath(raw: string | null | undefined): string {
  const value = raw?.trim();
  if (!value || hasUnsafeChar(value)) return DEFAULT_AFTER_LOGIN;
  if (!value.startsWith('/') || value.startsWith('//')) return DEFAULT_AFTER_LOGIN;
  const path = value.split(/[?#]/, 1)[0];
  if (UNSAFE_ENCODED_IN_PATH.test(path)) return DEFAULT_AFTER_LOGIN;
  let url: URL;
  try {
    url = new URL(value, PROBE_ORIGIN);
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
  if (url.origin !== PROBE_ORIGIN || url.pathname.startsWith('//')) return DEFAULT_AFTER_LOGIN;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Si el inicio de sesión falló porque la cuenta ya no puede entrar (archivarla la deshabilita en Auth), la pantalla de
 * acceso denegado; si no, null y el login muestra su error de siempre.
 */
export function signInErrorDestination(error: unknown): string | null {
  return errorCode(error) === 'auth/user-disabled' ? ACCESS_DENIED_PATH : null;
}
