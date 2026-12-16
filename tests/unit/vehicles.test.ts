import { describe, expect, it } from 'vitest';
import type { Vehicle } from '@/types';
import { normalizePlate } from '@/lib/vehicles/plate';
import { plateLookupCandidates } from '@/lib/vehicles/plate-lookup';
import {
  computeVehicleKpis,
  daysSinceService,
  duplicatePlateIds,
  groupDuplicatePlates,
  matchesVehicleSearch,
} from '@/lib/vehicles/directory';
import { vehicleColorHex } from '@/lib/vehicles/colors';
import { VehicleRuleError, isVehicleRuleError, vehicleErrorMessage } from '@/lib/vehicles/errors';
import { vehicleAccess } from '@/lib/vehicles/permissions';
import { vehicleFormSchema } from '@/schemas/vehicle-form-schema';

const NOW = new Date('2026-12-15T18:00:00.000Z');

const vehicle = (overrides: Partial<Vehicle>): Vehicle => ({
  id: 'v',
  name: '',
  licensePlate: '',
  make: 'NISSAN',
  model: 'Versa',
  year: 2020,
  ownerName: 'Juan Pérez',
  ownerPhone: '6181234567',
  ...overrides,
});

describe('placas', () => {
  it('normaliza a mayúsculas sin separadores ni acentos', () => {
    expect(normalizePlate(' abc-123 d ')).toBe('ABC123D');
    expect(normalizePlate(undefined)).toBe('');
  });

  it('busca la forma guardada vieja con guion o espacio además de la normalizada', () => {
    const candidates = plateLookupCandidates('abc123d');
    expect(candidates).toEqual(expect.arrayContaining(['ABC123D', 'ABC-123-D', 'ABC 123 D']));
    expect(plateLookupCandidates('ABC-123')).toEqual(expect.arrayContaining(['ABC123', 'ABC-123', 'ABC 123']));
    expect(plateLookupCandidates('  ')).toEqual([]);
  });

  it('no repite candidatos y queda bajo el tope de 30 valores de `in`', () => {
    const candidates = plateLookupCandidates('ABC123');
    expect(new Set(candidates).size).toBe(candidates.length);
    expect(candidates.length).toBeLessThanOrEqual(30);
  });

  it('el esquema rechaza una placa sin 3 letras o números', () => {
    const base = { make: 'NISSAN', model: 'Versa', ownerName: 'Juan Pérez' };
    expect(vehicleFormSchema.safeParse({ ...base, licensePlate: '--- -' }).success).toBe(false);
    expect(vehicleFormSchema.safeParse({ ...base, licensePlate: 'AB-1' }).success).toBe(true);
  });
});

describe('duplicados por placa normalizada', () => {
  const vehicles = [
    vehicle({ id: 'a', licensePlate: 'ABC-123' }),
    vehicle({ id: 'b', licensePlate: 'abc 123' }),
    vehicle({ id: 'c', licensePlate: 'XYZ999' }),
    vehicle({ id: 'd', licensePlate: '' }),
    vehicle({ id: 'e', licensePlate: '' }),
  ];

  it('agrupa formas distintas de la misma placa y no agrupa las vacías', () => {
    const groups = groupDuplicatePlates(vehicles);
    expect(groups).toHaveLength(1);
    expect(groups[0].plate).toBe('ABC123');
    expect(groups[0].vehicles.map((v) => v.id)).toEqual(['a', 'b']);
    expect([...duplicatePlateIds(vehicles)].sort()).toEqual(['a', 'b']);
  });
});

describe('KPI del directorio', () => {
  it('salen de los vehículos cargados', () => {
    const vehicles = [
      vehicle({ id: '1', lastServiceDate: '2026-12-01T12:00:00.000Z' }),
      vehicle({ id: '2', lastServiceDate: '2026-03-01T12:00:00.000Z' }),
      vehicle({ id: '3', lastServiceDate: undefined, ownerPhone: '' }),
      vehicle({ id: '4', lastServiceDate: '2026-08-01T12:00:00.000Z', ownerName: ' ' }),
    ];
    expect(computeVehicleKpis(vehicles, NOW)).toEqual({ total: 4, recientes: 1, vencidos: 2, sinContacto: 2 });
  });

  it('cuenta días desde el último servicio y tolera fechas inválidas', () => {
    expect(daysSinceService({ lastServiceDate: '2026-12-14T18:00:00.000Z' }, NOW)).toBe(1);
    expect(daysSinceService({ lastServiceDate: 'no-es-fecha' }, NOW)).toBeNull();
    expect(daysSinceService({}, NOW)).toBeNull();
  });
});

describe('búsqueda en memoria', () => {
  const v = vehicle({ id: 'x1', licensePlate: 'ABC123D', ownerPhone: '618-123-4567' });

  it('encuentra la placa aunque se escriba con guiones o minúsculas', () => {
    expect(matchesVehicleSearch(v, 'abc-123')).toBe(true);
    expect(matchesVehicleSearch(v, 'zzz')).toBe(false);
  });

  it('encuentra por propietario sin acentos, modelo y teléfono con otro formato', () => {
    expect(matchesVehicleSearch(v, 'perez')).toBe(true);
    expect(matchesVehicleSearch(v, 'versa')).toBe(true);
    expect(matchesVehicleSearch(v, '618 123')).toBe(true);
    expect(matchesVehicleSearch(v, '')).toBe(true);
  });
});

describe('color del vehículo', () => {
  it('traduce nombres comunes en español a hex', () => {
    expect(vehicleColorHex('Blanco')).toBe('#f8fafc');
    expect(vehicleColorHex('Rojo Cereza')).toBe('#dc2626');
    expect(vehicleColorHex('Azul Marino')).toBe('#1e3a8a');
    expect(vehicleColorHex('Café')).toBe('#78350f');
  });

  it('devuelve null para lo que no reconoce, nunca el texto capturado', () => {
    expect(vehicleColorHex('Tornasol')).toBeNull();
    expect(vehicleColorHex('red; background:url(x)')).toBeNull();
    expect(vehicleColorHex('')).toBeNull();
    expect(vehicleColorHex(undefined)).toBeNull();
  });
});

describe('mensajes de error', () => {
  it('muestra tal cual el mensaje de una regla de negocio', () => {
    const error = new VehicleRuleError('La placa ABC123 ya está registrada en otro vehículo.');
    expect(isVehicleRuleError(error)).toBe(true);
    expect(vehicleErrorMessage(error, 'genérico')).toBe('La placa ABC123 ya está registrada en otro vehículo.');
  });

  it('traduce permisos y red, y oculta el resto detrás del mensaje genérico', () => {
    expect(vehicleErrorMessage({ code: 'permission-denied' }, 'genérico')).toBe('No tienes permiso para hacer este cambio.');
    expect(vehicleErrorMessage({ code: 'unavailable' }, 'genérico')).toMatch(/Sin conexión/);
    expect(vehicleErrorMessage(new Error('Missing or insufficient permissions.'), 'genérico')).toBe('genérico');
  });
});

describe('permisos de vehículos', () => {
  it('ver basta con vehicles:view o vehicles:manage; borrar exige vehicles:delete', () => {
    expect(vehicleAccess(new Set(['vehicles:view']), 'Asesor')).toEqual({ canView: true, canManage: false, canDelete: false });
    expect(vehicleAccess(new Set(['vehicles:manage']), 'Asesor')).toEqual({ canView: true, canManage: true, canDelete: false });
    expect(vehicleAccess(new Set(['vehicles:delete']), 'Superadministrador')).toEqual({ canView: false, canManage: false, canDelete: true });
    // Borrar es solo del Superadministrador (firestore.rules, CAT-35), aunque el Asesor tenga el permiso.
    expect(vehicleAccess(new Set(['vehicles:delete']), 'Asesor')).toEqual({ canView: false, canManage: false, canDelete: false });
    expect(vehicleAccess(new Set(['fleet:edit', 'fleet:delete']), 'Superadministrador')).toEqual({ canView: false, canManage: false, canDelete: false });
  });
});
