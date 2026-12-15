import { describe, expect, it } from 'vitest';
import { TREATMENTS } from '@/lib/bodywork';
import {
  SEED_AUTHOR,
  buildSeedWrites,
  bodyworkServiceTypeId,
  foldServiceTypeName,
  planServiceTypeSeed,
  type ExistingServiceType,
  type ServiceTypeSeedPlan,
} from '../../scripts/seed-carroceria';

const NOW = '2026-12-15T18:00:00.000Z';
const LATER = '2026-12-16T18:00:00.000Z';

const MECHANICAL: ExistingServiceType[] = [
  { id: 'abc123', data: { name: 'Afinación Mayor', description: '', estimatedHours: 0 } },
  { id: 'def456', data: { name: 'Cambio de Aceite', description: '', estimatedHours: 0 } },
];

/** Aplica en memoria lo que el script escribiría en Firestore (alta completa o merge de los campos del patch). */
function applyWrites(existing: ExistingServiceType[], plan: ServiceTypeSeedPlan, nowIso: string): ExistingServiceType[] {
  const writes = buildSeedWrites(plan, nowIso);
  const byId = new Map(existing.map((d) => [d.id, { id: d.id, data: { ...d.data } }]));
  for (const c of writes.creates) {
    expect(byId.has(c.id)).toBe(false);
    byId.set(c.id, { id: c.id, data: { ...c.data } });
  }
  for (const u of writes.updates) {
    const doc = byId.get(u.id);
    if (!doc) throw new Error(`update de un tipo inexistente: ${u.id}`);
    Object.assign(doc.data, u.patch);
  }
  return [...byId.values()];
}

describe('planServiceTypeSeed', () => {
  it('sobre un catálogo solo de mecánica crea los 4 tipos de TREATMENTS y no toca los demás', () => {
    expect(TREATMENTS).toHaveLength(4);
    const plan = planServiceTypeSeed(MECHANICAL, TREATMENTS);

    expect(plan.creates.map((c) => c.id)).toEqual(TREATMENTS.map((t) => `carroceria_${t.id}`));
    for (const [i, t] of TREATMENTS.entries()) {
      expect(plan.creates[i].fields).toEqual({ name: t.label, description: t.description, serviceLine: 'bodywork', treatmentId: t.id });
    }
    expect(plan.updates).toEqual([]);
    expect(plan.unchanged).toEqual([]);
    expect(plan.conflicts).toEqual([]);
    expect(plan.orphans).toEqual([]);
    expect(plan.others).toEqual([
      { id: 'abc123', name: 'Afinación Mayor' },
      { id: 'def456', name: 'Cambio de Aceite' },
    ]);

    const writes = buildSeedWrites(plan, NOW);
    expect(writes.updates).toEqual([]);
    expect(writes.creates[0]).toEqual({
      id: 'carroceria_repair_paint',
      data: {
        name: 'Reparación y pintura',
        description: TREATMENTS[0].description,
        serviceLine: 'bodywork',
        treatmentId: 'repair_paint',
        createdAt: NOW,
        createdByUid: 'claudio',
        createdByName: 'Cambios de Claudio',
      },
    });
    expect(JSON.stringify(writes)).not.toContain('Sistema');
  });

  it('no duplica un tipo que ya existe con otro id y el mismo nombre en otras mayúsculas o sin acentos', () => {
    const existing: ExistingServiceType[] = [
      ...MECHANICAL,
      { id: 'manual1', data: { name: '  REPARACION Y   pintura ', description: '' } },
      { id: 'manual2', data: { name: 'pintura especial', description: '' } },
    ];
    const plan = planServiceTypeSeed(existing, TREATMENTS);

    expect(plan.creates.map((c) => c.id)).toEqual(['carroceria_replacement', 'carroceria_structural']);
    expect(plan.conflicts).toEqual([
      { treatmentId: 'repair_paint', id: 'carroceria_repair_paint', label: 'Reparación y pintura', exists: false, clashes: [{ id: 'manual1', name: '  REPARACION Y   pintura ' }] },
      { treatmentId: 'special_paint', id: 'carroceria_special_paint', label: 'Pintura especial', exists: false, clashes: [{ id: 'manual2', name: 'pintura especial' }] },
    ]);
    const ids = buildSeedWrites(plan, NOW).creates.map((c) => c.id);
    expect(ids).not.toContain('carroceria_repair_paint');
    expect(ids).not.toContain('carroceria_special_paint');
    expect(plan.others.map((o) => o.id)).toEqual(['abc123', 'def456', 'manual1', 'manual2']);
  });

  it('tampoco renombra un tipo de carrocería existente si su nombre nuevo chocaría con otro tipo', () => {
    const existing: ExistingServiceType[] = [
      { id: 'carroceria_repair_paint', data: { name: 'Hojalatería', description: 'vieja', serviceLine: 'bodywork', treatmentId: 'repair_paint' } },
      { id: 'manual1', data: { name: 'Reparación y Pintura' } },
    ];
    const plan = planServiceTypeSeed(existing, TREATMENTS);
    expect(plan.updates).toEqual([]);
    expect(plan.conflicts).toEqual([
      { treatmentId: 'repair_paint', id: 'carroceria_repair_paint', label: 'Reparación y pintura', exists: true, clashes: [{ id: 'manual1', name: 'Reparación y Pintura' }] },
    ]);
  });

  it('es idempotente: tras aplicar, la segunda corrida no encuentra nada que crear ni actualizar', () => {
    const first = planServiceTypeSeed(MECHANICAL, TREATMENTS);
    const afterFirst = applyWrites(MECHANICAL, first, NOW);
    const second = planServiceTypeSeed(afterFirst, TREATMENTS);

    expect(second.creates).toEqual([]);
    expect(second.updates).toEqual([]);
    expect(second.conflicts).toEqual([]);
    expect(second.unchanged).toEqual(TREATMENTS.map((t) => bodyworkServiceTypeId(t.id)));
    expect(buildSeedWrites(second, LATER)).toEqual({ creates: [], updates: [] });
    // Los de mecánica salen intactos.
    expect(afterFirst.filter((d) => !d.id.startsWith('carroceria_'))).toEqual(MECHANICAL);
  });

  it('si cambió la label del tratamiento, actualiza solo name y la autoría de edición, y converge', () => {
    const seeded = applyWrites(MECHANICAL, planServiceTypeSeed(MECHANICAL, TREATMENTS), NOW);
    const relabeled = TREATMENTS.map((t) => (t.id === 'replacement' ? { ...t, label: 'Cambio de pieza' } : t));

    const plan = planServiceTypeSeed(seeded, relabeled);
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([
      { id: 'carroceria_replacement', treatmentId: 'replacement', changes: [{ field: 'name', before: 'Reemplazo de pieza', after: 'Cambio de pieza' }] },
    ]);
    expect(plan.unchanged).toHaveLength(3);

    const writes = buildSeedWrites(plan, LATER);
    expect(writes.updates).toEqual([
      { id: 'carroceria_replacement', patch: { name: 'Cambio de pieza', updatedAt: LATER, updatedByUid: SEED_AUTHOR.uid, updatedByName: SEED_AUTHOR.name } },
    ]);

    const updated = applyWrites(seeded, plan, LATER);
    const doc = updated.find((d) => d.id === 'carroceria_replacement')!;
    expect(doc.data).toMatchObject({ name: 'Cambio de pieza', createdAt: NOW, createdByUid: 'claudio', updatedAt: LATER, updatedByName: 'Cambios de Claudio' });
    const again = planServiceTypeSeed(updated, relabeled);
    expect(again.creates.length + again.updates.length).toBe(0);
  });

  it('completa serviceLine y treatmentId de un tipo carroceria_* creado a mano sin tocar sus otros campos', () => {
    const existing: ExistingServiceType[] = [
      { id: 'carroceria_structural', data: { name: 'Daño estructural', description: TREATMENTS[3].description, estimatedHours: 6 } },
    ];
    const plan = planServiceTypeSeed(existing, TREATMENTS);
    expect(plan.updates).toEqual([
      {
        id: 'carroceria_structural',
        treatmentId: 'structural',
        changes: [
          { field: 'serviceLine', before: undefined, after: 'bodywork' },
          { field: 'treatmentId', before: undefined, after: 'structural' },
        ],
      },
    ]);
    const patch = buildSeedWrites(plan, NOW).updates[0].patch;
    expect(Object.keys(patch).sort()).toEqual(['serviceLine', 'treatmentId', 'updatedAt', 'updatedByName', 'updatedByUid']);
  });

  it('reporta un carroceria_* que ya no está en TREATMENTS sin tocarlo', () => {
    const existing: ExistingServiceType[] = [{ id: 'carroceria_pulido', data: { name: 'Pulido', serviceLine: 'bodywork' } }];
    const plan = planServiceTypeSeed(existing, TREATMENTS);
    expect(plan.orphans).toEqual([{ id: 'carroceria_pulido', name: 'Pulido' }]);
    expect(plan.others).toEqual([]);
    expect([...plan.creates, ...plan.updates].map((x) => x.id)).not.toContain('carroceria_pulido');
  });

  it('rechaza un catálogo de tratamientos con ids o nombres repetidos', () => {
    expect(() => planServiceTypeSeed([], [...TREATMENTS, { ...TREATMENTS[0], id: 'otro' }])).toThrow(/repetido/);
    expect(() => planServiceTypeSeed([], [...TREATMENTS, { ...TREATMENTS[1], label: 'x' }])).toThrow(/repetido/);
  });
});

describe('foldServiceTypeName', () => {
  it('ignora acentos, mayúsculas y espacios de más', () => {
    expect(foldServiceTypeName('  Reparación   Y PINTURA ')).toBe(foldServiceTypeName('reparacion y pintura'));
    expect(foldServiceTypeName('Daño estructural')).toBe('dano estructural');
    expect(foldServiceTypeName(undefined)).toBe('');
    expect(foldServiceTypeName(42)).toBe('');
  });
});
