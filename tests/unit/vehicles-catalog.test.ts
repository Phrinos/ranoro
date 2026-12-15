import { describe, expect, it } from 'vitest';
import {
  addModel,
  catalogModelName,
  listMakeNames,
  listModelNames,
  normalizeMakeName,
  removeModel,
  renameModel,
  sameCatalogName,
} from '@/lib/vehicles/catalog';
import { VehicleRuleError } from '@/lib/vehicles/errors';

const legacy = { name: 'Versa', generations: [{ from: 2012, to: 2019 }] };

describe('marcas del catálogo', () => {
  it('se guardan en mayúsculas y sin espacios repetidos', () => {
    expect(normalizeMakeName('  mercedes   benz ')).toBe('MERCEDES BENZ');
  });

  it('rechaza nombres vacíos o que Firestore tomaría como ruta', () => {
    expect(() => normalizeMakeName('   ')).toThrow(VehicleRuleError);
    expect(() => normalizeMakeName('A/B')).toThrow(VehicleRuleError);
    expect(() => normalizeMakeName('..')).toThrow(VehicleRuleError);
  });

  it('compara sin distinguir mayúsculas ni acentos', () => {
    expect(sameCatalogName('Toyota', 'TOYOTA')).toBe(true);
    expect(sameCatalogName('Citroën', 'CITROEN')).toBe(true);
    expect(sameCatalogName('Kia', 'Mazda')).toBe(false);
  });

  it('lista marcas ordenadas sin repetir', () => {
    expect(listMakeNames([{ make: 'NISSAN', models: [] }, { make: 'CHEVROLET', models: [] }])).toEqual(['CHEVROLET', 'NISSAN']);
  });
});

describe('modelos del catálogo', () => {
  it('lee modelos string y objeto { name, generations }', () => {
    expect(catalogModelName('Sentra')).toBe('Sentra');
    expect(catalogModelName(legacy)).toBe('Versa');
    expect(catalogModelName({ foo: 1 })).toBe('');
    expect(listModelNames(['Sentra', legacy, 'Sentra', null])).toEqual(['Sentra', 'Versa']);
  });

  it('el alta agrega solo el modelo nuevo y conserva los objetos', () => {
    const next = addModel([legacy, 'Sentra'], ' March ');
    expect(next).toEqual([legacy, 'Sentra', 'March']);
    expect(next[0]).toBe(legacy);
  });

  it('el alta rechaza un duplicado sin distinguir mayúsculas', () => {
    expect(() => addModel([legacy], 'VERSA')).toThrow(/ya existe/);
    expect(() => addModel([legacy], '  ')).toThrow(VehicleRuleError);
  });

  it('el renombre cambia solo el elemento afectado y conserva generations', () => {
    const next = renameModel([legacy, 'Sentra'], 'Versa', 'Versa Advance');
    expect(next).toEqual([{ name: 'Versa Advance', generations: legacy.generations }, 'Sentra']);
    expect(next[1]).toBe('Sentra');
  });

  it('el renombre permite cambiar solo mayúsculas y rechaza chocar con otro modelo', () => {
    expect(renameModel(['versa'], 'versa', 'Versa')).toEqual(['Versa']);
    expect(() => renameModel(['Versa', 'Sentra'], 'Versa', 'SENTRA')).toThrow(/ya existe/);
    expect(() => renameModel(['Versa'], 'Tsuru', 'Tiida')).toThrow(/ya no existe/);
  });

  it('la baja quita solo ese modelo y deja intactos los demás', () => {
    const next = removeModel([legacy, 'Sentra', 'March'], 'Sentra');
    expect(next).toEqual([legacy, 'March']);
    expect(next[0]).toBe(legacy);
  });
});
