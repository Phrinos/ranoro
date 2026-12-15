// Clasificación de las copias públicas para scripts/limpiar-copias-publicas.ts --borrar-sin-acceso (D34): cada
// categoría sin acceso, las vigentes, y la misma respuesta que el portal (getPublicService) sobre las mismas órdenes y
// copias, con el Firestore de Admin simulado en memoria.
import { describe, expect, it, vi } from 'vitest';
import {
  NO_ACCESS_REASONS,
  PORTAL_SAFE_ID,
  buildOrderIndex,
  classifyPublicCopy,
  type NoAccessReason,
} from '../../scripts/lib/public-copy-access';

vi.mock('server-only', () => ({}));

type Doc = Record<string, unknown>;

const orders: Record<string, Doc> = {
  'svc-vigente': { publicId: 'pubVigente01', serviceLine: 'bodywork' },
  'svc-por-enlace': { publicId: 'pubPorEnlace' },
  'svc-legado': {},
  'svc-publicid-vacio': { publicId: '   ' },
  'svc-compartida-1': { publicId: 'pubCompartido' },
  'svc-compartida-2': { publicId: 'pubCompartido' },
};

const copies: Record<string, Doc> = {
  // Vigentes: por serviceId, por publicId (copias viejas sin serviceId) y por su propio id (órdenes sin publicId).
  pubVigente01: { serviceId: 'svc-vigente', status: 'Autorizado' },
  pubPorEnlace: { status: 'Entregado' },
  'svc-legado': { status: 'Entregado' },
  'svc-publicid-vacio': { serviceId: 'svc-publicid-vacio' },
  // Sin acceso, las cuatro categorías medidas en producción (Corte 12)…
  pubSinOrden01: { status: 'Cotizacion', customerPhone: '6180000000' },
  pubDuplicada1: { serviceId: 'svc-vigente', status: 'En Taller' },
  'svc-vigente': { serviceId: 'svc-vigente', status: 'Cotizacion' },
  pubHuerfana01: { serviceId: 'svc-borrada', status: 'Entregado' },
  // …y las que el portal también rechaza aunque hoy no haya ninguna.
  pubCompartido: { status: 'Agendado' },
  'pub.con.punto': { serviceId: 'svc-vigente' },
  // Un serviceId que no es un id válido se ignora (el portal busca por el enlace y luego por el id).
  pubSidRaro001: { serviceId: ' svc-vigente ' },
};

const snapOf = (store: Record<string, Doc>, id: string) => ({
  id,
  exists: Object.hasOwn(store, id),
  data: () => (Object.hasOwn(store, id) ? store[id] : undefined),
});

vi.mock('@/lib/firebaseAdmin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      const store = name === 'serviceRecords' ? orders : copies;
      return {
        doc: (id: string) => ({ id, get: async () => snapOf(store, id) }),
        where: (field: string, op: string, value: unknown) => ({
          limit: (n: number) => ({
            get: async () => {
              if (op !== '==') throw new Error(`operador no simulado: ${op}`);
              const docs = Object.keys(store)
                .filter((id) => store[id][field] === value)
                .slice(0, n)
                .map((id) => snapOf(store, id));
              return { size: docs.length, docs };
            },
          }),
        }),
      };
    },
  }),
}));

const { getPublicService, SAFE_PUBLIC_ID } = await import('@/lib/server/public-service');

const index = buildOrderIndex(Object.entries(orders).map(([id, o]) => ({ id, publicId: o.publicId })));
const classify = (linkId: string) => classifyPublicCopy(linkId, copies[linkId], index);

describe('classifyPublicCopy: copias que ya no abren el portal (D34)', () => {
  it.each<[string, NoAccessReason, string | null]>([
    ['pubSinOrden01', 'without_order', null],
    ['pubDuplicada1', 'duplicate', 'svc-vigente'],
    ['svc-vigente', 'old_in_order_id', 'svc-vigente'],
    ['pubHuerfana01', 'orphan', null],
    ['pubCompartido', 'shared_link', null],
    ['pub.con.punto', 'invalid_link', null],
    ['pubSidRaro001', 'without_order', null],
  ])('%s → %s', (linkId, reason, serviceId) => {
    expect(classify(linkId)).toEqual({ access: false, reason, serviceId });
  });

  it.each<[string, string]>([
    ['pubVigente01', 'svc-vigente'],
    ['pubPorEnlace', 'svc-por-enlace'],
    ['svc-legado', 'svc-legado'],
    ['svc-publicid-vacio', 'svc-publicid-vacio'],
  ])('%s es vigente (orden %s)', (linkId, serviceId) => {
    expect(classify(linkId)).toEqual({ access: true, serviceId });
  });

  it('cada categoría sin acceso tiene caso en esta prueba', () => {
    const seen = new Set(Object.keys(copies).map(classify).flatMap((r) => (r.access ? [] : [r.reason])));
    expect([...seen].sort()).toEqual([...NO_ACCESS_REASONS].sort());
  });
});

describe('classifyPublicCopy responde lo mismo que el portal', () => {
  it('usa el mismo patrón de enlace válido', () => {
    expect(PORTAL_SAFE_ID.source).toBe(SAFE_PUBLIC_ID.source);
    expect(PORTAL_SAFE_ID.flags).toBe(SAFE_PUBLIC_ID.flags);
  });

  it.each(Object.keys(copies))('%s: acceso y orden iguales a getPublicService', async (linkId) => {
    const view = await getPublicService(linkId);
    const result = classify(linkId);
    expect(result.access).toBe(view !== null);
    if (result.access) expect(view?.serviceId).toBe(result.serviceId);
  });
});
