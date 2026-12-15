import { describe, it, expect } from 'vitest';
import { buildCsv, sanitizeCsvCell } from '@/lib/csv';

describe('sanitizeCsvCell', () => {
  it('neutraliza fórmulas', () => {
    expect(sanitizeCsvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(sanitizeCsvCell('+1+1')).toBe(`"'+1+1"`);
    expect(sanitizeCsvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(sanitizeCsvCell('-2+3')).toBe(`"'-2+3"`);
    expect(sanitizeCsvCell('\tx')).toBe(`"'\tx"`);
    // CR al inicio: algunas hojas lo descartan y evalúan lo que sigue como fórmula.
    expect(sanitizeCsvCell('\r=1+1')).toBe(`"'\r=1+1"`);
    expect(sanitizeCsvCell('\rx')).toBe(`"'\rx"`);
  });
  it('deja los números como número', () => {
    expect(sanitizeCsvCell('+1234')).toBe(`"'+1234"`);
    expect(sanitizeCsvCell('-12.5')).toBe('"-12.5"');
    expect(sanitizeCsvCell('-12.50')).toBe('"-12.50"');
    expect(sanitizeCsvCell('hola')).toBe('"hola"');
  });
});

describe('buildCsv', () => {
  const headers = [
    { key: 'a', label: 'A' },
    { key: 'n.m', label: 'Monto' },
    { key: 'items', label: 'Items' },
    { key: 'd', label: 'Fecha' },
  ];
  it('number negativo sigue siendo número y los nombres de arreglo escapan comillas', () => {
    const csv = buildCsv([{ a: '=1+1', n: { m: -12.5 }, items: [{ name: 'Filtro "X"' }, { supplyName: 'Aceite' }], d: '' }], headers);
    expect(csv.split('\n')[1]).toBe(`"'=1+1","-12.5","Filtro ""X""; Aceite",""`);
  });
  it('un nombre de arreglo con fórmula se neutraliza', () => {
    const csv = buildCsv([{ items: [{ name: '=cmd' }] }], [{ key: 'items', label: 'I' }]);
    expect(csv.split('\n')[1]).toBe(`"'=cmd"`);
  });
  it('la fecha sale en hora de CDMX', () => {
    // 23:30 del 14-dic en CDMX (UTC-6) = 05:30 UTC del 15-dic
    const csv = buildCsv([{ d: new Date('2026-12-15T05:30:00Z') }], [{ key: 'd', label: 'F' }]);
    expect(csv.split('\n')[1]).toBe('"14/12/2026 23:30"');
  });
});
