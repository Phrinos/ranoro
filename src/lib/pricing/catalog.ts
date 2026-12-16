import type { OilType, PartTypeCatalogEntry, PricingGroup } from '@/types';

export class PricingRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PricingRuleError';
  }
}

export interface OilChanges {
  upserts: OilType[];
  removedIds: string[];
}

export const DEFAULT_PART_TYPES = [
  { name: 'Bujía Cobre', unit: 'pieza' },
  { name: 'Bujía Platino', unit: 'pieza' },
  { name: 'Bujía Iridio', unit: 'pieza' },
  { name: 'Filtro de Aceite', unit: 'pieza' },
  { name: 'Filtro de Aire', unit: 'pieza' },
  { name: 'Bomba de Gasolina', unit: 'pieza' },
  { name: 'Amortiguador Delantero', unit: 'par' },
  { name: 'Amortiguador Trasero', unit: 'par' },
  { name: 'Balatas Delanteras', unit: 'juego' },
  { name: 'Balatas Traseras', unit: 'juego' },
];

const sameOil = (a: OilType, b: OilType) => JSON.stringify(a) === JSON.stringify(b);

/** Lo que el usuario cambió respecto a la base con la que abrió el borrador (no respecto a lo último que llegó). */
export function diffOils(base: OilType[], draft: OilType[]): OilChanges {
  const baseById = new Map(base.map((o) => [o.id, o]));
  const draftIds = new Set(draft.map((o) => o.id));
  return {
    upserts: draft.filter((o) => {
      const before = baseById.get(o.id);
      return !before || !sameOil(before, o);
    }),
    removedIds: base.filter((o) => !draftIds.has(o.id)).map((o) => o.id),
  };
}

export const hasOilChanges = (changes: OilChanges) => changes.upserts.length > 0 || changes.removedIds.length > 0;

/** Fusiona por id sobre lo que hay guardado ahora: los aceites que otro usuario agregó o editó se conservan. */
export function applyOilChanges(current: OilType[], changes: OilChanges): OilType[] {
  const removed = new Set(changes.removedIds);
  const upserts = new Map(changes.upserts.map((o) => [o.id, o]));
  const kept = current.filter((o) => !removed.has(o.id)).map((o) => upserts.get(o.id) ?? o);
  const known = new Set(current.map((o) => o.id));
  return [...kept, ...changes.upserts.filter((o) => !known.has(o.id) && !removed.has(o.id))];
}

/** Trabajos (de cualquier grupo) que usan el aceite; vacío = se puede borrar. */
export function oilUsage(groups: Pick<PricingGroup, 'name' | 'services'>[], oilId: string): string[] {
  const used: string[] = [];
  for (const group of groups) {
    for (const service of group.services ?? []) {
      if ((service.components ?? []).some((c) => c.type === 'oil' && c.oilId === oilId)) {
        used.push(`${service.name} (${group.name})`);
      }
    }
  }
  return used;
}

/** Los tipos que faltan, con `order` consecutivo a partir de los que ya existen. */
export function planPartTypeSeed(
  existing: Pick<PartTypeCatalogEntry, 'name'>[],
  defaults: { name: string; unit: string }[] = DEFAULT_PART_TYPES,
): Omit<PartTypeCatalogEntry, 'id'>[] {
  const have = new Set(existing.map((p) => p.name));
  return defaults.filter((d) => !have.has(d.name)).map((d, i) => ({ ...d, order: existing.length + i }));
}
