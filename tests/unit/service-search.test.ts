import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceRecord } from '@/types';

// Firestore en memoria: where (==, in, >=, <), orderBy y limit, con el orden implícito del campo de rango como el real.
type Row = Record<string, unknown> & { id: string };
type Constraint =
  | { kind: 'where'; field: string; op: '==' | 'in' | '>=' | '<'; value: unknown }
  | { kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
  | { kind: 'limit'; n: number };
type Query = { col: string; cs: Constraint[] };

const store: Record<string, Row[]> = { vehicles: [], serviceRecords: [] };
const log: Query[] = [];

const compare = (a: unknown, b: unknown) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);

function run(q: Query): Row[] {
  let rows = [...(store[q.col] ?? [])];
  let rangeField: string | null = null;
  for (const c of q.cs) {
    if (c.kind !== 'where') continue;
    if (c.op === '==') rows = rows.filter((r) => r[c.field] === c.value);
    if (c.op === 'in') rows = rows.filter((r) => (c.value as unknown[]).includes(r[c.field]));
    if (c.op === '>=') rows = rows.filter((r) => r[c.field] !== undefined && compare(r[c.field], c.value) >= 0);
    if (c.op === '<') rows = rows.filter((r) => r[c.field] !== undefined && compare(r[c.field], c.value) < 0);
    if (c.op === '>=' || c.op === '<') rangeField = c.field;
  }
  const order = q.cs.find((c): c is Extract<Constraint, { kind: 'orderBy' }> => c.kind === 'orderBy');
  if (order) rows.sort((a, b) => compare(a[order.field], b[order.field]) * (order.dir === 'desc' ? -1 : 1));
  else if (rangeField) rows.sort((a, b) => compare(a[rangeField!], b[rangeField!]));
  const lim = q.cs.find((c): c is Extract<Constraint, { kind: 'limit' }> => c.kind === 'limit');
  return lim ? rows.slice(0, lim.n) : rows;
}

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  query: (col: { name: string }, ...cs: Constraint[]) => ({ col: col.name, cs }),
  where: (field: string, op: string, value: unknown) => ({ kind: 'where', field, op, value }),
  orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') => ({ kind: 'orderBy', field, dir }),
  limit: (n: number) => ({ kind: 'limit', n }),
  getDocs: async (q: Query) => {
    log.push(q);
    const rows = run(q);
    return {
      size: rows.length,
      docs: rows.map(({ id, ...data }) => ({ id, data: () => data })),
    };
  },
}));
vi.mock('@/lib/firebaseClient', () => ({ db: {} }));

const {
  chunk,
  folioSearchCandidates,
  mergeServiceHits,
  platePrefixBounds,
  searchServicesByFolioOrPlate,
  HISTORY_SEARCH_MAX_RESULTS,
} = await import('@/lib/services/service-search.service');

const ids = (list: { id: string }[]) => list.map((s) => s.id);

/**
 * Formas de consulta que cubren los índices que ya existen: un solo campo (automático) o el compuesto
 * `vehicleId ASC, serviceDate DESC` de firestore.indexes.json. Cualquier otra pediría un índice nuevo.
 */
function indexShape(q: Query): string {
  const fields = [...new Set(q.cs.flatMap((c) => (c.kind === 'where' ? [c.field] : [])))];
  const orders = q.cs.flatMap((c) => (c.kind === 'orderBy' ? [`${c.field}:${c.dir}`] : []));
  const single = fields.length === 1 && orders.every((o) => o.startsWith(`${fields[0]}:`));
  if (single) return `single:${q.col}.${fields[0]}`;
  return `${q.col}[${fields.join(',')}|${orders.join(',')}]`;
}
const ALLOWED_SHAPES = new Set([
  'single:serviceRecords.folio',
  'single:vehicles.licensePlate',
  'serviceRecords[vehicleId|serviceDate:desc]',
]);

beforeEach(() => {
  log.length = 0;
  store.vehicles = [];
  store.serviceRecords = [];
});

describe('folioSearchCandidates', () => {
  it.each([
    ['12', ['RNR-00012']],
    ['rnr-00012', ['RNR-00012']],
    ['RNR 12', ['RNR-00012']],
    ['rnr12', ['RNR-00012']],
    ['#7', ['RNR-00007']],
    [' 00012 ', ['RNR-00012']],
    ['RNR-123456', ['RNR-123456']],
    ['rnr-ab23cd45', ['RNR-AB23CD45']],
    ['AB23CD45', ['RNR-AB23CD45']],
    // Un folio viejo de puros dígitos y el consecutivo se escriben igual: una sola consulta.
    ['RNR-23456789', ['RNR-23456789']],
  ])('%s → %j', (term, expected) => {
    expect(folioSearchCandidates(term)).toEqual(expected);
  });

  it.each(['', '1', '0', '00', 'RNR', 'Juan', 'MARTINEZ', 'RNR-123456789', 'ABC-123'])('%j no es folio', (term) => {
    expect(folioSearchCandidates(term)).toEqual([]);
  });
});

describe('platePrefixBounds', () => {
  it('normaliza y arma el rango de prefijo', () => {
    expect(platePrefixBounds(' abc-12 ')).toEqual({ start: 'ABC12', end: 'ABC12' });
  });

  it('no busca placas con menos de 2 caracteres ni con términos que solo pueden ser nombres', () => {
    expect(platePrefixBounds('a')).toBeNull();
    expect(platePrefixBounds('--')).toBeNull();
    expect(platePrefixBounds('Juan Pérez González')).toBeNull();
  });
});

describe('chunk y mergeServiceHits', () => {
  it('parte en tramos del tamaño pedido', () => {
    const items = Array.from({ length: 65 }, (_, i) => i);
    expect(chunk(items, 30).map((c) => c.length)).toEqual([30, 30, 5]);
    expect(chunk([], 30)).toEqual([]);
  });

  it('une sin repetir por id, de la más reciente a la más vieja, y avisa si sobran', () => {
    const a = { id: 'a', serviceDate: '2025-01-01T00:00:00.000Z' } as unknown as ServiceRecord;
    const b = { id: 'b', serviceDate: { seconds: Date.parse('2026-01-01T00:00:00Z') / 1000 } } as unknown as ServiceRecord;
    const c = { id: 'c' } as unknown as ServiceRecord;
    expect(ids(mergeServiceHits([[a, c], [b, a]], 10).services)).toEqual(['b', 'a', 'c']);
    expect(mergeServiceHits([[a, c], [b, a]], 2)).toEqual({ services: [b, a], overflow: true });
  });
});

describe('searchServicesByFolioOrPlate (SRV-36)', () => {
  const order = (id: string, data: Record<string, unknown>) => store.serviceRecords.push({ id, ...data });
  const vehicle = (id: string, licensePlate: string) => store.vehicles.push({ id, licensePlate });

  beforeEach(() => {
    vehicle('v1', 'ABC123D');
    vehicle('v2', 'ABC-124-E'); // placa vieja, guardada como se capturó
    vehicle('v3', 'XYZ999A');
    order('s1', { folio: 'RNR-00012', vehicleId: 'v3', serviceDate: '2025-01-10T18:00:00.000Z', status: 'Entregado' });
    order('s2', { vehicleId: 'v1', serviceDate: '2024-05-01T18:00:00.000Z', status: 'Entregado' });
    order('s3', { vehicleId: 'v1', serviceDate: '2026-12-01T18:00:00.000Z', status: 'En Taller' });
    order('s4', { vehicleId: 'v2', serviceDate: '2023-03-03T18:00:00.000Z', status: 'Cancelado' });
    order('s5', { folio: 'RNR-AB23CD45', vehicleId: 'v3', serviceDate: '2022-02-02T18:00:00.000Z', status: 'Entregado' });
  });

  itUsesOnlyExistingIndexes();

  it('encuentra por número de folio fuera de cualquier rango de fechas', async () => {
    const r = await searchServicesByFolioOrPlate('12');
    expect(ids(r.services)).toEqual(['s1']);
    expect(r.truncated).toBe(false);
  });

  it('encuentra un folio viejo de la herramienta anterior', async () => {
    expect(ids((await searchServicesByFolioOrPlate('rnr-ab23cd45')).services)).toEqual(['s5']);
  });

  it('encuentra por prefijo de placa, con todas sus órdenes y la más reciente primero', async () => {
    expect(ids((await searchServicesByFolioOrPlate('abc1')).services)).toEqual(['s3', 's2']);
  });

  it('encuentra una placa vieja con guiones por igualdad', async () => {
    expect(ids((await searchServicesByFolioOrPlate('ABC-124-E')).services)).toEqual(['s4']);
    expect(ids((await searchServicesByFolioOrPlate('abc 124 e')).services)).toEqual(['s4']);
  });

  it('un término de menos de 2 caracteres no consulta nada', async () => {
    expect(await searchServicesByFolioOrPlate(' a ')).toEqual({ services: [], truncated: false });
    expect(log).toHaveLength(0);
  });

  it('un nombre largo no gasta consultas de placa ni de folio', async () => {
    expect((await searchServicesByFolioOrPlate('Juan Pérez González')).services).toEqual([]);
    expect(log).toHaveLength(0);
  });

  it('con muchas placas: vehicleId in en tramos de 30, límite de resultados y aviso de truncado', async () => {
    for (let i = 1; i <= 22; i++) vehicle(`p${i}`, `AB12${String(i).padStart(2, '0')}`);
    for (let i = 1; i <= 15; i++) vehicle(`q${i}`, 'AB-12');
    for (const v of store.vehicles) {
      order(`o-${v.id}`, { vehicleId: v.id, serviceDate: `2026-0${(v.id.length % 9) + 1}-01T00:00:00.000Z`, status: 'Entregado' });
    }

    const r = await searchServicesByFolioOrPlate('AB-12');

    const byVehicle = log.filter((q) => q.col === 'serviceRecords' && q.cs.some((c) => c.kind === 'where' && c.field === 'vehicleId'));
    const inSizes = byVehicle.map((q) => {
      const w = q.cs.find((c) => c.kind === 'where' && c.field === 'vehicleId') as Extract<Constraint, { kind: 'where' }>;
      return (w.value as string[]).length;
    });
    // 20 por prefijo (el límite) + 15 por igualdad = 35 vehículos → tramos de 30 y 5.
    expect(inSizes.sort((a, b) => b - a)).toEqual([30, 5]);
    expect(r.services.length).toBe(HISTORY_SEARCH_MAX_RESULTS);
    expect(new Set(ids(r.services)).size).toBe(r.services.length);
    expect(r.truncated).toBe(true);
  });
});

function itUsesOnlyExistingIndexes() {
  // Cada consulta debe caber en un índice existente: firestore.indexes.json no se toca en este corte.
  it.each([['12'], ['abc1'], ['ABC-124-E'], ['rnr-ab23cd45'], ['AB']])('sin índices nuevos al buscar %j', async (term) => {
    await searchServicesByFolioOrPlate(term);
    expect(log.length).toBeGreaterThan(0);
    for (const q of log) expect(ALLOWED_SHAPES).toContain(indexShape(q));
  });
}
