import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '@/lib/rate-limit';

describe('createRateLimiter', () => {
  it('deja pasar hasta el máximo por ventana y por llave', () => {
    const allow = createRateLimiter({ windowMs: 1_000, max: 3 });
    expect([allow('a', 0), allow('a', 10), allow('a', 20), allow('a', 30)]).toEqual([true, true, true, false]);
    expect(allow('b', 30)).toBe(true);
  });

  it('la ventana se reinicia al vencer', () => {
    const allow = createRateLimiter({ windowMs: 1_000, max: 1 });
    expect(allow('a', 0)).toBe(true);
    expect(allow('a', 999)).toBe(false);
    expect(allow('a', 1_000)).toBe(true);
  });

  it('con el tope de llaves lleno, una llave nueva entra y sale la más vieja', () => {
    const allow = createRateLimiter({ windowMs: 1_000, max: 1, maxKeys: 2 });
    expect(allow('a', 0)).toBe(true);
    expect(allow('b', 0)).toBe(true);
    expect(allow('c', 10)).toBe(true);
    expect(allow('b', 20)).toBe(false);
    expect(allow('a', 20)).toBe(true);
  });
});
