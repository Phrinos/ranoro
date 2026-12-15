import { describe, expect, it } from 'vitest';
import { capitalizeWords } from '@/lib/utils';

describe('capitalizeWords', () => {
  it('respeta los acentos y la ñ', () => {
    expect(capitalizeWords('JOSÉ ÁNGEL MARTÍNEZ PEÑA')).toBe('José Ángel Martínez Peña');
    expect(capitalizeWords('sintético')).toBe('Sintético');
  });

  it('separa por espacios, guiones y apóstrofos como antes', () => {
    expect(capitalizeWords("ana-maría o'brien")).toBe("Ana-María O'Brien");
    expect(capitalizeWords('3er piso (nissan)')).toBe('3er Piso (Nissan)');
  });

  it('vacío para null y undefined', () => {
    expect(capitalizeWords(null)).toBe('');
    expect(capitalizeWords(undefined)).toBe('');
  });
});
