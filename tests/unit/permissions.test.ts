import { describe, it, expect } from 'vitest';
import { normalizePermissions } from '@/hooks/usePermissions';
import { sanitizeCsvCell } from '@/lib/services/export.service';

describe('normalizePermissions', () => {
  it('mantiene IDs válidos, mapea IDs legacy y descarta desconocidos', () => {
    const result = normalizePermissions([
      'services:view',
      'inventory:manage',
      'finances:view_report',
      'permiso_inexistente',
    ]);

    expect(result.has('services:view')).toBe(true);
    expect(result.has('inventory:view')).toBe(true);
    expect(result.has('inventory:create')).toBe(true);
    expect(result.has('inventory:edit')).toBe(true);
    expect(result.has('inventory:delete')).toBe(true);
    expect(result.has('finances:view')).toBe(true);
    expect(result.has('permiso_inexistente')).toBe(false);
  });
});

describe('sanitizeCsvCell', () => {
  it('neutraliza inyección de fórmulas CSV y escapa comillas dobles', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+1234')).toBe('"\'+1234"');
    expect(sanitizeCsvCell('Filtro "Premium"')).toBe('"Filtro ""Premium"""');
    expect(sanitizeCsvCell('Cambio de aceite')).toBe('"Cambio de aceite"');
  });
});
