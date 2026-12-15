import { VehicleRuleError } from './errors';

// Catálogo `vehicleData/{MARCA}` con `models`: los modelos son strings o, en datos viejos, objetos
// `{ name, generations }`. Las altas, renombres y bajas cambian solo el elemento afectado y conservan la forma de
// los demás (un renombre de un objeto conserva sus `generations`).
export interface CatalogMake {
  make: string;
  models: unknown[];
}

const fold = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toUpperCase();

export function sameCatalogName(a: string, b: string): boolean {
  return fold(a) === fold(b);
}

export function catalogModelName(model: unknown): string {
  if (typeof model === 'string') return model.trim();
  if (model && typeof model === 'object' && 'name' in model) {
    const { name } = model as { name: unknown };
    if (typeof name === 'string') return name.trim();
  }
  return '';
}

export function listModelNames(models: readonly unknown[] | undefined): string[] {
  const names = (models ?? []).map(catalogModelName).filter(Boolean);
  return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

export function listMakeNames(catalog: readonly CatalogMake[]): string[] {
  const names = catalog.map((entry) => entry.make).filter(Boolean);
  return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

// La marca es el id del documento: mayúsculas, sin espacios repetidos y sin «/» (Firestore lo toma como ruta).
export function normalizeMakeName(raw: string): string {
  const make = raw.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!make) throw new VehicleRuleError('Escribe el nombre de la marca.');
  if (make.includes('/') || make === '.' || make === '..' || /^__.*__$/.test(make)) {
    throw new VehicleRuleError('El nombre de la marca no puede llevar «/» ni ser solo puntos.');
  }
  return make;
}

export function normalizeModelName(raw: string): string {
  const model = raw.trim().replace(/\s+/g, ' ');
  if (!model) throw new VehicleRuleError('Escribe el nombre del modelo.');
  return model;
}

function assertModelIsFree(models: readonly unknown[], name: string, ignoreExactName?: string) {
  const clash = models
    .map(catalogModelName)
    .find((existing) => existing !== ignoreExactName && sameCatalogName(existing, name));
  if (clash) throw new VehicleRuleError(`El modelo ${clash} ya existe en esta marca.`);
}

export function addModel(models: readonly unknown[], rawName: string): unknown[] {
  const name = normalizeModelName(rawName);
  assertModelIsFree(models, name);
  return [...models, name];
}

export function renameModel(models: readonly unknown[], oldName: string, rawNewName: string): unknown[] {
  const newName = normalizeModelName(rawNewName);
  if (!models.some((model) => catalogModelName(model) === oldName)) {
    throw new VehicleRuleError(`El modelo ${oldName} ya no existe; recarga el catálogo.`);
  }
  assertModelIsFree(models, newName, oldName);
  return models.map((model) => {
    if (catalogModelName(model) !== oldName) return model;
    if (typeof model === 'string') return newName;
    return { ...(model as Record<string, unknown>), name: newName };
  });
}

export function removeModel(models: readonly unknown[], name: string): unknown[] {
  return models.filter((model) => catalogModelName(model) !== name);
}
