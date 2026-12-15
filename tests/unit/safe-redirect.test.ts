import { describe, expect, it } from 'vitest';
import { DEFAULT_AFTER_LOGIN, getSafeRedirectPath } from '@/lib/auth/login-redirect';

describe('getSafeRedirectPath (AUTH-V04)', () => {
  it.each([
    ['/servicios/abc?tab=pagos#cobro', '/servicios/abc?tab=pagos#cobro'],
    ['/dashboard', '/dashboard'],
    ['  /agenda  ', '/agenda'],
    ['/servicios/../agenda', '/agenda'],
  ])('respeta la ruta interna %s', (raw, expected) => {
    expect(getSafeRedirectPath(raw)).toBe(expected);
  });

  it.each([
    [null],
    [''],
    ['dashboard'],
    ['https://evil.example'],
    ['//evil.example'],
    ['/\\evil.example'],
    ['/\t/evil.example'],
    ['/\n/evil.example'],
    ['/\r//evil.example'],
    ['/\u0000/evil.example'],
    ['/%09/evil.example'.replace('%09', '\t')],
    ['javascript:alert(1)'],
    ['/.//evil.example'],
    ['/..//evil.example'],
    ['/a/..//evil.example'],
    ['/%2e//evil.example'],
  ])('manda a %j al tablero', (raw) => {
    expect(getSafeRedirectPath(raw)).toBe(DEFAULT_AFTER_LOGIN);
  });

  it('lo que llega de URLSearchParams ya decodificado tampoco sale del sitio', () => {
    for (const query of ['next=/%09/evil.example', 'next=%2F%2Fevil.example', 'next=/%5Cevil.example', 'next=%0A//evil.example', 'next=%2F.%2F%2Fevil.example', 'next=/%252e//evil.example']) {
      const raw = new URLSearchParams(query).get('next');
      expect(getSafeRedirectPath(raw), query).toBe(DEFAULT_AFTER_LOGIN);
    }
  });
});
