import { describe, expect, it } from 'vitest';
import { clampPage, isDateSortKey } from '@/lib/table-manager';

describe('isDateSortKey (SHARED-28)', () => {
  it('solo trata como fecha las claves de la lista', () => {
    expect(isDateSortKey('serviceDate')).toBe(true);
    expect(isDateSortKey('deliveryDateTime')).toBe(true);
    expect(isDateSortKey('status')).toBe(false);
    expect(isDateSortKey('category')).toBe(false);
    expect(isDateSortKey('licensePlate')).toBe(false);
    expect(isDateSortKey('rating')).toBe(false);
  });

  it('acepta una lista propia', () => {
    expect(isDateSortKey('createdAt', ['createdAt'])).toBe(true);
    expect(isDateSortKey('serviceDate', ['createdAt'])).toBe(false);
  });
});

describe('clampPage (SHARED-28)', () => {
  it('recorta la página cuando bajan los datos', () => {
    expect(clampPage(5, 3)).toBe(3);
    expect(clampPage(2, 3)).toBe(2);
  });

  it('nunca baja de 1, ni con 0 páginas', () => {
    expect(clampPage(4, 0)).toBe(1);
    expect(clampPage(0, 3)).toBe(1);
  });
});
