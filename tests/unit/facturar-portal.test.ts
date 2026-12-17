// Portal /facturar de punta a punta por sus Server Actions: pausa D16, la orden solo por su enlace y la venta por su folio
// (D35), solo Entregado/Completado, crédito (D19), plazo, candado, idempotencia y 409, llave de pruebas sin persistir,
// nada del ticket hacia el cliente y límite de intentos.
// Firestore de Admin, Facturapi y la configuración del taller van simulados en memoria.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown>;

const h = vi.hoisted(() => ({
  store: {} as Record<string, Record<string, Record<string, unknown>>>,
  flag: true,
  configCalls: [] as unknown[],
  xff: '',
  failCommits: 0,
  /** Lecturas de Firestore («coleccion/id» o «coleccion?campo»): prueban qué colecciones toca cada búsqueda. */
  reads: [] as string[],
  DELETE: { kind: 'delete' },
  SERVER_TS: { kind: 'serverTimestamp' },
  sat: {
    create: vi.fn(),
    list: vi.fn(),
    sendByEmail: vi.fn(),
    retrieve: vi.fn(),
  },
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => new Headers(h.xff ? { 'x-forwarded-for': h.xff } : {}) }));
vi.mock('@/lib/workshop/server', () => ({
  getWorkshopConfig: async (options?: unknown) => {
    h.configCalls.push(options ?? null);
    return { features: { facturacion: h.flag, mecanica: false } };
  },
}));
vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    delete: () => h.DELETE,
    serverTimestamp: () => h.SERVER_TS,
    arrayUnion: (...elements: unknown[]) => ({ kind: 'arrayUnion', elements }),
  },
  Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }) },
}));
vi.mock('facturapi', () => {
  class FacturapiError extends Error {
    status: number;
    constructor(options: { message: string; status: number }) {
      super(options.message);
      this.status = options.status;
    }
  }
  class Facturapi {
    invoices = h.sat;
  }
  return { default: Facturapi, FacturapiError };
});

function applyPatch(target: Doc, patch: Doc) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === h.DELETE) delete target[k];
    else if (v && typeof v === 'object' && (v as { kind?: unknown }).kind === 'arrayUnion') {
      const prev = Array.isArray(target[k]) ? (target[k] as unknown[]) : [];
      target[k] = [...prev, ...(v as { elements: unknown[] }).elements.filter((e) => !prev.includes(e))];
    } else if (v === h.SERVER_TS) {
      const ms = Date.now();
      target[k] = { toMillis: () => ms };
    } else target[k] = v;
  }
}

vi.mock('@/lib/firebaseAdmin', () => {
  let auto = 0;
  type Ref = { coll: string; id: string; get: () => Promise<unknown>; update: (patch: Doc) => Promise<void> };
  const snapOf = (coll: string, id: string) => {
    const data = h.store[coll]?.[id];
    return { exists: !!data, id, ref: refOf(coll, id), data: () => (data ? { ...data } : undefined), get: (k: string) => data?.[k] };
  };
  const refOf = (coll: string, id: string): Ref => ({
    coll,
    id,
    get: async () => {
      h.reads.push(`${coll}/${id}`);
      return snapOf(coll, id);
    },
    update: async (patch: Doc) => {
      const doc = h.store[coll]?.[id];
      if (!doc) throw new Error('NOT_FOUND');
      applyPatch(doc, patch);
    },
  });
  const update = (ref: Ref, patch: Doc) => {
    const doc = h.store[ref.coll]?.[ref.id];
    if (!doc) throw new Error('NOT_FOUND');
    applyPatch(doc, patch);
  };
  const write = (ref: Ref, data: Doc, merge: boolean) => {
    const bucket = (h.store[ref.coll] ??= {});
    if (!merge || !bucket[ref.id]) bucket[ref.id] = {};
    applyPatch(bucket[ref.id], data);
  };
  const collection = (coll: string) => ({
    doc: (id?: string) => refOf(coll, id ?? `auto${++auto}`),
    where: (field: string, op: string, value: unknown) => ({
      limit: () => ({
        get: async () => {
          h.reads.push(`${coll}?${field}`);
          const docs = Object.entries(h.store[coll] ?? {})
            .filter(([, d]) => (op === '>' ? typeof d[field] === 'string' && String(d[field]) > String(value) : d[field] === value))
            .map(([id]) => snapOf(coll, id));
          return { empty: docs.length === 0, size: docs.length, docs };
        },
      }),
    }),
  });
  const db = {
    collection: (coll: string) => ({
      ...collection(coll),
      add: async (data: Doc) => {
        const ref = refOf(coll, `auto${++auto}`);
        write(ref, data, false);
        return ref;
      },
    }),
    doc: (path: string) => {
      const [coll, id] = path.split('/');
      return refOf(coll, id);
    },
    // Las escrituras de un lote o una transacción se aplican juntas al final, como en Firestore.
    batch: () => {
      const ops: Array<() => void> = [];
      return {
        update: (ref: Ref, patch: Doc) => ops.push(() => update(ref, patch)),
        set: (ref: Ref, data: Doc, opts?: { merge?: boolean }) => ops.push(() => write(ref, data, !!opts?.merge)),
        create: (ref: Ref, data: Doc) =>
          ops.push(() => {
            if (h.store[ref.coll]?.[ref.id]) throw new Error('ALREADY_EXISTS');
            write(ref, data, false);
          }),
        commit: async () => {
          if (h.failCommits > 0) {
            h.failCommits--;
            throw new Error('UNAVAILABLE');
          }
          ops.forEach((op) => op());
        },
      };
    },
    runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const ops: Array<() => void> = [];
      const tx = {
        get: (ref: Ref) => ref.get(),
        update: (ref: Ref, patch: Doc) => ops.push(() => update(ref, patch)),
        set: (ref: Ref, data: Doc) => ops.push(() => write(ref, data, false)),
      };
      const out = await fn(tx);
      ops.forEach((op) => op());
      return out;
    },
  };
  return { getAdminDb: () => db };
});

import { FacturapiError } from 'facturapi';
import { createInvoiceAction, findTicketAction } from '@/app/(public)/facturar/actions';
import { INVOICE_MESSAGES } from '@/lib/billing/policy';
import { getAdminDb } from '@/lib/firebaseAdmin';
import { reconcileInvoiceAttempts, refreshInvoiceStatus } from '@/lib/server/invoice-admin';

const NOW = new Date('2026-12-15T18:00:00.000Z'); // 12:00 en CDMX, lejos del cierre de mes
const HOUR = 3_600_000;
const LIVE_KEY = 'sk_live_abcdefghij';
/** El enlace /s/… de la orden de prueba (su `publicId`): la única forma de facturar una orden (D35). */
const LINK = { link: 'pub-abc-123' };
/** Una venta de mostrador: su folio impreso es su id (`RNR-` + 8 caracteres aleatorios). */
const SALE_ID = 'RNR-AB23CD45';
const SALE = { folio: SALE_ID, total: 100 };

const customer = {
  rfc: 'peña-800101-ab1',
  name: 'Juan  Peña Muñoz',
  email: ' Cliente@Ejemplo.mx ',
  address: { zip: '34000' },
  taxSystem: '612',
  cfdiUse: 'G03',
};

const order = (over: Doc = {}): Doc => ({
  folio: 'RNR-0001',
  publicId: 'pub-abc-123',
  status: 'Entregado',
  serviceLine: 'bodywork',
  deliveryDateTime: new Date(NOW.getTime() - 2 * HOUR).toISOString(),
  totalCost: 2500,
  customerName: 'Juan Peña',
  customerPhone: '6181234567',
  serviceItems: [
    { name: 'Reparación y pintura', itemName: 'Cofre', sellingPrice: 2000 },
    { name: 'Pulido', sellingPrice: 500 },
  ],
  payments: [{ method: 'Transferencia', amount: 2500 }],
  ...over,
});

const sale = (over: Doc = {}): Doc => ({
  status: 'Completado',
  saleDate: new Date(NOW.getTime() - HOUR).toISOString(),
  totalAmount: 100,
  items: [{ itemName: 'Lija 320', quantity: 1, unitPrice: 100, total: 100 }],
  payments: [{ method: 'Efectivo', amount: 100 }],
  ...over,
});

const satInvoice = (over: Doc = {}) => ({
  id: 'inv_1',
  uuid: 'UUID-1',
  status: 'valid',
  cancellation_status: 'none',
  total: 2500,
  livemode: true,
  idempotency_key: 'ranoro-orden-ord_secret_1-0',
  external_id: 'serviceRecords/ord_secret_1',
  customer: { legal_name: 'JUAN PENA MUNOZ', tax_id: 'PEÑA800101AB1', tax_system: '612', email: 'otro@ejemplo.mx', address: { zip: '34000' } },
  ...over,
});

let ipSeq = 0;
function seed(collections: Record<string, Record<string, Doc>>, key: string | null = LIVE_KEY) {
  // Cada orden con `publicId` tiene su copia pública (su enlace), salvo que la prueba traiga las suyas.
  const copies: Record<string, Doc> = {};
  for (const [id, data] of Object.entries(collections.serviceRecords ?? {})) {
    if (typeof data.publicId === 'string') copies[data.publicId] = { serviceId: id };
  }
  h.store = { serviceRecords: {}, sales: {}, publicServices: copies, cfdiInvoices: {}, auditLogs: {}, rateLimits: {}, settings: {}, ...collections };
  h.reads.length = 0;
  if (key) h.store.settings.billing = { liveSecretKey: key };
  // Una IP distinta por prueba: el límite en memoria es del módulo y no debe cruzar pruebas.
  h.xff = `203.0.113.${++ipSeq}, 35.191.0.1`;
}
const ticketOf = (coll: string, id: string) => h.store[coll][id];
const countOf = (coll: string) => Object.keys(h.store[coll] ?? {}).length;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  h.flag = true;
  h.configCalls.length = 0;
  h.failCommits = 0;
  h.sat.create.mockReset().mockResolvedValue(satInvoice());
  h.sat.list.mockReset().mockResolvedValue({ data: [] });
  h.sat.sendByEmail.mockReset().mockResolvedValue({});
  h.sat.retrieve.mockReset();
});

describe('pausa D16: con el flag apagado no se timbra', () => {
  it('ni se busca ni se timbra llamando las acciones directo, y la acción de timbrar lee el flag sin caché', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.flag = false;
    expect(await findTicketAction(LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.paused });
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.paused });
    expect(h.configCalls).toContainEqual({ fresh: true });
    expect(h.sat.create).not.toHaveBeenCalled();
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toEqual(order());
    expect(countOf('cfdiInvoices')).toBe(0);
  });

  it('sin llave de Facturapi tampoco: mismo aviso y nada persistido', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } }, null);
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.paused });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toEqual(order());
  });
});

describe('solo órdenes Entregadas y ventas Completadas (BILL-01, SEC-V01)', () => {
  const blocked: Array<[string, string, Doc, string]> = [
    ['orden En Taller', 'serviceRecords', order({ status: 'En Taller' }), INVOICE_MESSAGES.notInvoiceable],
    ['orden Listo para entregar', 'serviceRecords', order({ status: 'Listo para Entrega' }), INVOICE_MESSAGES.notInvoiceable],
    ['orden Cancelada', 'serviceRecords', order({ status: 'Cancelado' }), INVOICE_MESSAGES.cancelled],
    ['venta Cancelada', 'sales', sale({ status: 'Cancelado', totalAmount: 2500 }), INVOICE_MESSAGES.cancelled],
    ['venta sin estado', 'sales', sale({ status: undefined, totalAmount: 2500 }), INVOICE_MESSAGES.notInvoiceable],
  ];

  it.each(blocked)('%s: ni se encuentra ni se timbra', async (_label, coll, doc, error) => {
    const isSale = coll === 'sales';
    const fixed = isSale ? { ...doc, items: [{ itemName: 'Pintura', quantity: 1, total: 2500 }], payments: [{ method: 'Efectivo', amount: 2500 }] } : doc;
    const id = isSale ? SALE_ID : 't1';
    const query = isSale ? { folio: SALE_ID, total: 2500 } : LINK;
    seed({ [coll]: { [id]: fixed } });
    expect(await findTicketAction(query)).toEqual({ success: false, error });
    expect(await createInvoiceAction(customer, query)).toEqual({ success: false, error });
    expect(h.sat.create).not.toHaveBeenCalled();
    expect(ticketOf(coll, id)).toEqual(fixed);
  });
});

describe('ventas a crédito (D19)', () => {
  const credit: Array<[string, Doc]> = [
    ['nueva con parte a crédito', sale({ payments: [{ method: 'Efectivo', amount: 30 }, { method: 'Crédito', amount: 70 }], creditAmount: 70, creditStatus: 'Pendiente' })],
    ['vieja sin creditAmount', sale({ payments: [{ method: 'Crédito', amount: 100 }] })],
    ['a crédito ya liquidada', sale({ payments: [{ method: 'Crédito', amount: 100 }], creditAmount: 100, creditStatus: 'Pagado', creditPayments: [{ amount: 100 }] })],
  ];
  it.each(credit)('%s: ni se encuentra ni se timbra, y no llama a Facturapi', async (_label, doc) => {
    seed({ sales: { [SALE_ID]: doc } });
    expect(await findTicketAction(SALE)).toEqual({ success: false, error: INVOICE_MESSAGES.credit });
    expect(await createInvoiceAction(customer, SALE)).toEqual({ success: false, error: INVOICE_MESSAGES.credit });
    expect(h.sat.create).not.toHaveBeenCalled();
  });
});

const ORDER_SUMMARY = {
  kind: 'service',
  folio: 'RNR-0001',
  date: new Date(NOW.getTime() - 2 * HOUR).toISOString(),
  total: 2500,
  lines: [
    { description: 'Reparación y pintura — Cofre', amount: 2000 },
    { description: 'Pulido', amount: 500 },
  ],
  invoiced: false,
};

describe('búsqueda (BILL-05, BILL-23)', () => {
  it('la orden se encuentra por su enlace vigente y nunca devuelve el id ni datos del cliente', async () => {
    seed({
      serviceRecords: { ord_secret_1: order(), ord_vieja: order({ publicId: undefined }) },
      publicServices: {
        'pub-abc-123': {},
        ord_vieja: {},
      },
    });
    // Copia sin `serviceId`: la orden cuyo `publicId` es el enlace; orden vieja sin `publicId`: su propio id.
    for (const link of ['pub-abc-123', 'ord_vieja']) {
      const r = await findTicketAction({ link });
      expect(r).toEqual({ success: true, ticket: ORDER_SUMMARY });
      const json = JSON.stringify(r);
      expect(json).not.toContain('ord_secret_1');
      expect(json).not.toContain('ord_vieja');
      expect(json).not.toContain('Juan');
      expect(json).not.toContain('6181234567');
    }
  });

  it('un enlace que no es el vigente de su orden, sin copia o con forma inválida no encuentra nada', async () => {
    seed({
      serviceRecords: { ord_secret_1: order() },
      publicServices: {
        'pub-abc-123': { serviceId: 'ord_secret_1' },
        // Copia vieja guardada con el id de la orden: la orden ya tiene otro enlace.
        ord_secret_1: { serviceId: 'ord_secret_1' },
        'copia-huerfana': { serviceId: 'ord_borrada' },
      },
    });
    for (const link of ['ord_secret_1', 'copia-huerfana', 'no-existe-123', 'a/b', '', 'x'.repeat(200)]) {
      expect(await findTicketAction({ link })).toEqual({ success: false, error: INVOICE_MESSAGES.linkNotFound });
      expect(await createInvoiceAction(customer, { link })).toEqual({ success: false, error: INVOICE_MESSAGES.linkNotFound });
    }
    expect(h.sat.create).not.toHaveBeenCalled();
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toEqual(order());
  });

  it('un enlace sin copia pública no encuentra la orden aunque coincida el publicId o el id legado', async () => {
    seed({
      serviceRecords: {
        ord_secret_1: order(),
        ord_legada_sin_copia: order({ publicId: undefined }),
      },
      publicServices: {},
    });
    for (const query of [LINK, { link: 'ord_legada_sin_copia' }]) {
      expect(await findTicketAction(query)).toEqual({ success: false, error: INVOICE_MESSAGES.linkNotFound });
      expect(await createInvoiceAction(customer, query)).toEqual({ success: false, error: INVOICE_MESSAGES.linkNotFound });
    }
    expect(h.sat.create).not.toHaveBeenCalled();
  });

  it('D35: un tercero con el folio RNR y el monto exactos de una orden no la encuentra ni la timbra, y la respuesta no revela si existe', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    const existing = await findTicketAction({ folio: 'RNR-0001', total: 2500 });
    const missing = await findTicketAction({ folio: 'RNR-9999', total: 2500 });
    expect(existing).toEqual({ success: false, error: INVOICE_MESSAGES.notFound });
    expect(missing).toEqual(existing);
    // Tampoco con el enlace o el id interno tecleados como folio: el folio solo busca ventas.
    for (const folio of ['rnr-0001', 'pub-abc-123', 'ord_secret_1']) {
      expect(await findTicketAction({ folio, total: 2500 })).toEqual(existing);
    }
    expect(await createInvoiceAction(customer, { folio: 'RNR-0001', total: 2500 })).toEqual({ success: false, error: INVOICE_MESSAGES.notFound });
    expect(await createInvoiceAction(customer, { folio: 'RNR-9999', total: 2500 })).toEqual({ success: false, error: INVOICE_MESSAGES.notFound });
    // Ni una lectura de órdenes ni de copias públicas: no hay diferencia de trabajo (ni de tiempo) entre un folio real y uno inventado.
    expect(h.reads.filter((r) => r.startsWith('serviceRecords') || r.startsWith('publicServices'))).toEqual([]);
    expect(h.sat.create).not.toHaveBeenCalled();
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toEqual(order());
  });

  it('la venta se encuentra por su folio (su id, también en minúsculas) con el monto exacto', async () => {
    seed({ sales: { [SALE_ID]: sale() } });
    for (const folio of [SALE_ID, SALE_ID.toLowerCase()]) {
      expect(await findTicketAction({ folio, total: 100 })).toMatchObject({ success: true, ticket: { kind: 'sale', folio: SALE_ID, total: 100 } });
    }
    expect(await findTicketAction({ folio: SALE_ID, total: 99.99 })).toEqual({ success: false, error: INVOICE_MESSAGES.notFound });
  });

  it('un folio con forma inválida se rechaza sin buscar', async () => {
    seed({ sales: { [SALE_ID]: sale() } });
    for (const folio of ['RN', 'RNR 0001', 'a/b', '__x__', 'x'.repeat(61)]) {
      expect(await findTicketAction({ folio, total: 100 })).toEqual({ success: false, error: 'Escribe el folio tal como aparece en tu ticket.' });
    }
    expect(h.reads).toEqual([]);
  });

  it('avisa del plazo vencido, del otro mes y de la falta de fecha ya en la búsqueda', async () => {
    seed({ serviceRecords: { a: order({ deliveryDateTime: new Date(NOW.getTime() - 49 * HOUR).toISOString() }) } });
    expect(await findTicketAction(LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.expired });
    seed({ serviceRecords: { a: order({ deliveryDateTime: undefined }) } });
    expect(await findTicketAction(LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.noDate });
  });

  it('un ticket con CFDI vigente se reporta facturado; con CFDI cancelado, se pide en el taller', async () => {
    seed({ serviceRecords: { a: order({ invoiceId: 'inv_9', invoiceStatus: 'valid', deliveryDateTime: '2026-11-01T00:00:00.000Z' }) } });
    expect(await findTicketAction(LINK)).toMatchObject({ success: true, ticket: { invoiced: true, lines: [] } });
    seed({ serviceRecords: { a: order({ invoiceId: 'inv_9', invoiceStatus: 'canceled' }) } });
    expect(await findTicketAction(LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.previousCancelled });
  });
});

describe('timbrado', () => {
  it('timbra una vez con clave de idempotencia fija, guarda el CFDI en el índice y no deja datos fiscales en el ticket', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    const r = await createInvoiceAction(customer, LINK);
    expect(r).toEqual({ success: true, alreadyInvoiced: false, testMode: false, emailSent: true, pending: false });

    expect(h.sat.create).toHaveBeenCalledTimes(1);
    expect(h.sat.create.mock.calls[0][0]).toMatchObject({
      customer: { legal_name: 'JUAN PEÑA MUÑOZ', tax_id: 'PEÑA800101AB1', email: 'cliente@ejemplo.mx', address: { zip: '34000' } },
      payment_form: '03',
      payment_method: 'PUE',
      external_id: 'serviceRecords/ord_secret_1',
      idempotency_key: 'ranoro-orden-ord_secret_1-0',
    });
    expect(h.sat.sendByEmail).toHaveBeenCalledWith('inv_1');

    const ticket = ticketOf('serviceRecords', 'ord_secret_1');
    expect(ticket).toMatchObject({ invoiceId: 'inv_1', invoiceStatus: 'valid', invoiceIdempotencyKey: 'ranoro-orden-ord_secret_1-0' });
    expect(ticket).not.toHaveProperty('invoicingLockAt');
    expect(ticket).not.toHaveProperty('billingData');
    expect(ticket).not.toHaveProperty('invoiceUrl');

    const index = h.store.cfdiInvoices.inv_1;
    expect(index).toMatchObject({
      ticketCollection: 'serviceRecords',
      ticketId: 'ord_secret_1',
      folio: 'RNR-0001',
      livemode: true,
      total: 2500,
      paymentForm: '03',
      billingData: { rfc: 'PEÑA800101AB1', name: 'JUAN PEÑA MUÑOZ', email: 'cliente@ejemplo.mx', zip: '34000', taxSystem: '612', cfdiUse: 'G03' },
      source: 'portal',
    });
    expect(typeof index.emailSentAt).toBe('string');
    expect(String((index.billingData as Doc).name).normalize('NFC')).toBe(String((index.billingData as Doc).name));
    expect(Object.values(h.store.auditLogs)).toEqual([expect.objectContaining({ actionType: 'Crear', entityId: 'ord_secret_1', userName: 'Cliente (portal de facturación)' })]);

    // Segundo intento: ya facturado, sin otra llamada a Facturapi.
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: true, alreadyInvoiced: true, testMode: false, emailSent: false, pending: false });
    expect(h.sat.create).toHaveBeenCalledTimes(1);
  });

  it('una venta Completada se timbra con su total exacto', async () => {
    seed({ sales: { [SALE_ID]: sale() } });
    h.sat.create.mockResolvedValue(satInvoice({ id: 'inv_v', total: 100 }));
    expect(await createInvoiceAction(customer, SALE)).toMatchObject({ success: true });
    expect(h.sat.create.mock.calls[0][0]).toMatchObject({ idempotency_key: `ranoro-venta-${SALE_ID}-0`, payment_form: '01', external_id: `sales/${SALE_ID}` });
    expect(h.store.cfdiInvoices.inv_v).toMatchObject({ folio: SALE_ID, ticketId: SALE_ID });
  });

  it('tras un CFDI cancelado la clave cambia (re-emisión legítima solo desde el taller)', async () => {
    seed({ serviceRecords: { ord_secret_1: order({ canceledInvoiceIds: ['inv_0'] }) } });
    await createInvoiceAction(customer, LINK);
    expect(h.sat.create.mock.calls[0][0]).toMatchObject({ idempotency_key: 'ranoro-orden-ord_secret_1-1' });
  });

  it('datos fiscales inválidos se rechazan antes de tocar el ticket (BILL-V02)', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    const r = await createInvoiceAction({ ...customer, address: {}, cfdiUse: 'S01', taxSystem: '601' }, LINK);
    expect(r).toMatchObject({ success: false, fieldErrors: expect.objectContaining({ 'address.zip': expect.any(String) }) });
    expect(await createInvoiceAction(null, LINK)).toMatchObject({ success: false });
    expect(h.sat.create).not.toHaveBeenCalled();
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toEqual(order());
  });

  it('régimen de persona moral con RFC de persona física se rechaza', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    const r = await createInvoiceAction({ ...customer, taxSystem: '601' }, LINK);
    expect(r).toMatchObject({ success: false, fieldErrors: expect.objectContaining({ taxSystem: expect.any(String) }) });
  });
});

describe('candado e idempotencia (BILL-13, SEC-02)', () => {
  it('un candado reciente bloquea; uno vencido no', async () => {
    seed({ serviceRecords: { ord_secret_1: order({ invoicingLockAt: { toMillis: () => NOW.getTime() - 10_000 } }) } });
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.inProgress });
    expect(h.sat.create).not.toHaveBeenCalled();
    seed({ serviceRecords: { ord_secret_1: order({ invoicingLockAt: { toMillis: () => NOW.getTime() - 120_000 } }) } });
    expect(await createInvoiceAction(customer, LINK)).toMatchObject({ success: true });
  });

  it('un rechazo de validación suelta el candado y la marca: nada queda del intento', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockRejectedValue(new FacturapiError({ message: 'El RFC no está en la lista del SAT', status: 400 } as never));
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: false, error: 'El RFC no está en la lista del SAT' });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toEqual(order());
    expect(countOf('cfdiInvoices')).toBe(0);
  });

  it('un desenlace dudoso (5xx, red, 409 sin CFDI) suelta el candado pero deja la marca del intento', async () => {
    const failures: unknown[] = [
      new FacturapiError({ message: 'boom', status: 502 } as never),
      new Error('ECONNRESET'),
      new FacturapiError({ message: 'in use', status: 409 } as never),
    ];
    for (const failure of failures) {
      seed({ serviceRecords: { ord_secret_1: order() } });
      h.sat.create.mockReset().mockRejectedValue(failure);
      const r = await createInvoiceAction(customer, LINK);
      expect(r.success).toBe(false);
      const ticket = ticketOf('serviceRecords', 'ord_secret_1');
      expect(ticket).not.toHaveProperty('invoicingLockAt');
      expect(ticket).toMatchObject({ invoicingAttemptKey: 'ranoro-orden-ord_secret_1-0' });
      expect(ticket).not.toHaveProperty('invoiceId');
      expect(countOf('cfdiInvoices')).toBe(0);
    }
  });

  it('un 401/403/429 de la cuenta no llega al público', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockRejectedValue(new FacturapiError({ message: 'Invalid API key sk_live_…', status: 401 } as never));
    const r = await createInvoiceAction(customer, LINK);
    expect(r).toMatchObject({ success: false });
    expect(JSON.stringify(r)).not.toContain('API key');
  });

  it('un 409 recupera el CFDI ya emitido: lo registra con los datos del CFDI y lo manda por correo', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockRejectedValue(new FacturapiError({ message: 'idempotency_key_in_use', status: 409 } as never));
    h.sat.list.mockResolvedValue({ data: [satInvoice()] });
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: true, alreadyInvoiced: true, testMode: false, emailSent: true, pending: false });
    expect(h.sat.sendByEmail).toHaveBeenCalledWith('inv_1');
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ invoiceId: 'inv_1' });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).not.toHaveProperty('invoicingAttemptKey');
    expect(h.store.cfdiInvoices.inv_1).toMatchObject({ billingData: { email: 'otro@ejemplo.mx', rfc: 'PEÑA800101AB1' } });
  });

  it('si no se puede registrar, el reintento busca el mismo CFDI y lo registra sin volver a timbrar', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.failCommits = 3;
    const first = await createInvoiceAction(customer, LINK);
    expect(first).toMatchObject({ success: false, error: expect.stringContaining('no se emitirá otra') });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).not.toHaveProperty('invoicingLockAt');
    expect(h.sat.sendByEmail).not.toHaveBeenCalled();

    h.sat.create.mockReset();
    h.sat.list.mockResolvedValue({ data: [satInvoice()] });
    expect(await createInvoiceAction(customer, LINK)).toMatchObject({ success: true, alreadyInvoiced: true, emailSent: true });
    expect(h.sat.create).not.toHaveBeenCalled();
    expect(h.sat.list).toHaveBeenCalledWith({ external_id: 'serviceRecords/ord_secret_1', limit: 20 });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ invoiceId: 'inv_1' });
  }, 10_000);
});

describe('intentos sin confirmar: el CFDI no queda huérfano', () => {
  afterEach(() => {
    vi.setSystemTime(NOW);
  });

  it('el reintento ya fuera de plazo todavía encuentra y registra el CFDI timbrado', async () => {
    seed({ serviceRecords: { ord_secret_1: order({ deliveryDateTime: new Date(NOW.getTime() - 48 * HOUR + 60_000).toISOString() }) } });
    h.sat.create.mockRejectedValue(new FacturapiError({ message: 'bad gateway', status: 502 } as never));
    expect((await createInvoiceAction(customer, LINK)).success).toBe(false);

    vi.setSystemTime(new Date(NOW.getTime() + 2 * 60_000));
    // La búsqueda ya no rechaza por plazo: hay un intento por resolver.
    expect(await findTicketAction(LINK)).toMatchObject({ success: true, ticket: { invoiced: false } });
    h.sat.list.mockResolvedValue({ data: [satInvoice()] });
    expect(await createInvoiceAction(customer, LINK)).toMatchObject({ success: true, alreadyInvoiced: true });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ invoiceId: 'inv_1' });
    expect(h.store.cfdiInvoices.inv_1).toMatchObject({ ticketId: 'ord_secret_1', source: 'portal' });
  });

  it('si el intento no aparece y el ticket ya no se puede facturar: «en proceso» hasta 15 min, luego se libera', async () => {
    seed({ serviceRecords: { ord_secret_1: order({ deliveryDateTime: new Date(NOW.getTime() - 48 * HOUR + 60_000).toISOString() }) } });
    h.sat.create.mockRejectedValue(new Error('ETIMEDOUT'));
    await createInvoiceAction(customer, LINK);
    h.sat.create.mockReset();
    h.sat.list.mockResolvedValue({ data: [] });

    // Facturapi puede seguir terminando la petición cortada: no encontrarla aún no prueba nada.
    vi.setSystemTime(new Date(NOW.getTime() + 2 * 60_000));
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.inProgress });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ invoicingAttemptKey: 'ranoro-orden-ord_secret_1-0' });

    vi.setSystemTime(new Date(NOW.getTime() + 16 * 60_000));
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.expired });
    expect(h.sat.create).not.toHaveBeenCalled();
    expect(ticketOf('serviceRecords', 'ord_secret_1')).not.toHaveProperty('invoicingAttemptKey');
  });

  it('si el intento no timbró y sigue en plazo, se timbra con la MISMA clave', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockRejectedValueOnce(new Error('ETIMEDOUT'));
    await createInvoiceAction(customer, LINK);
    vi.setSystemTime(new Date(NOW.getTime() + 2 * 60_000));
    h.sat.list.mockResolvedValue({ data: [] });
    expect(await createInvoiceAction(customer, LINK)).toMatchObject({ success: true, alreadyInvoiced: false });
    expect(h.sat.create).toHaveBeenCalledTimes(2);
    expect(h.sat.create.mock.calls[1][0]).toMatchObject({ idempotency_key: 'ranoro-orden-ord_secret_1-0' });
  });

  it('el reintento renueva la hora del intento antes de volver a mandar la clave', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockRejectedValue(new Error('ETIMEDOUT'));
    await createInvoiceAction(customer, LINK);
    const later = new Date(NOW.getTime() + 2 * 60_000);
    vi.setSystemTime(later);
    h.sat.list.mockResolvedValue({ data: [] });
    await createInvoiceAction(customer, LINK);
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ invoicingAttemptAt: later.toISOString() });
  });

  it('si la clave quedó atada a un CFDI fallido, se registra y el siguiente intento usa otra clave', async () => {
    seed({ serviceRecords: { ord_secret_1: order({ invoicingAttemptKey: 'ranoro-orden-ord_secret_1-0' }) } });
    h.sat.list.mockResolvedValue({ data: [satInvoice({ id: 'inv_f', status: 'failed' })] });
    expect(await createInvoiceAction(customer, LINK)).toMatchObject({ success: false });
    expect(h.sat.create).not.toHaveBeenCalled();
    const ticket = ticketOf('serviceRecords', 'ord_secret_1');
    expect(ticket).toMatchObject({ failedInvoiceIds: ['inv_f'] });
    expect(ticket).not.toHaveProperty('invoicingAttemptKey');

    h.sat.list.mockResolvedValue({ data: [] });
    expect(await createInvoiceAction(customer, LINK)).toMatchObject({ success: true });
    expect(h.sat.create.mock.calls[0][0]).toMatchObject({ idempotency_key: 'ranoro-orden-ord_secret_1-1' });
  });

  it('un 409 cuyo único CFDI con esa clave falló también rota la clave', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockRejectedValueOnce(new FacturapiError({ message: 'in use', status: 409 } as never));
    h.sat.list.mockResolvedValue({ data: [satInvoice({ id: 'inv_f', status: 'failed' })] });
    expect(await createInvoiceAction(customer, LINK)).toMatchObject({ success: false });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ failedInvoiceIds: ['inv_f'] });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).not.toHaveProperty('invoicingAttemptKey');
  });

  it('si no se puede consultar Facturapi, la marca se queda', async () => {
    seed({ serviceRecords: { ord_secret_1: order({ invoicingAttemptKey: 'ranoro-orden-ord_secret_1-0' }) } });
    h.sat.list.mockRejectedValue(new Error('ECONNRESET'));
    expect(await createInvoiceAction(customer, LINK)).toMatchObject({ success: false });
    expect(h.sat.create).not.toHaveBeenCalled();
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ invoicingAttemptKey: 'ranoro-orden-ord_secret_1-0' });
  });
});

describe('estados del CFDI al timbrar', () => {
  it('pending se registra, avisa al cliente y no manda correo todavía', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockResolvedValue(satInvoice({ status: 'pending', uuid: null }));
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: true, alreadyInvoiced: false, testMode: false, emailSent: false, pending: true });
    expect(h.sat.sendByEmail).not.toHaveBeenCalled();
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ invoiceId: 'inv_1', invoiceStatus: 'pending' });
  });

  it('failed no se registra, libera el ticket y el siguiente intento usa otra clave', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockResolvedValueOnce(satInvoice({ id: 'inv_f', status: 'failed' }));
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.generic });
    const ticket = ticketOf('serviceRecords', 'ord_secret_1');
    expect(ticket).toMatchObject({ failedInvoiceIds: ['inv_f'] });
    expect(ticket).not.toHaveProperty('invoicingAttemptKey');
    expect(countOf('cfdiInvoices')).toBe(0);
    await createInvoiceAction(customer, LINK);
    expect(h.sat.create.mock.calls[1][0]).toMatchObject({ idempotency_key: 'ranoro-orden-ord_secret_1-1' });
  });

  it('un total distinto del ticket queda marcado en el índice', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockResolvedValue(satInvoice({ total: 2500.01 }));
    await createInvoiceAction(customer, LINK);
    expect(h.store.cfdiInvoices.inv_1).toMatchObject({ totalMismatch: { cfdi: 2500.01, ticket: 2500 } });
  });
});

describe('panel: conciliar y actualizar estado', () => {
  const actor = { uid: 'admin1', name: 'Admin' };

  it('la conciliación registra el CFDI timbrado, libera solo lo que ya es seguro y resuelve los pending', async () => {
    const old = new Date(NOW.getTime() - 20 * 60_000).toISOString();
    const recent = new Date(NOW.getTime() - 2 * 60_000).toISOString();
    seed({
      serviceRecords: { ord_secret_1: order({ invoicingAttemptKey: 'ranoro-orden-ord_secret_1-0', invoicingAttemptAt: recent, status: 'Cancelado' }) },
      sales: {
        v1: sale({ invoicingAttemptKey: 'ranoro-venta-v1-0', invoicingAttemptAt: old }),
        v2: sale({ invoicingAttemptKey: 'ranoro-venta-v2-0', invoicingAttemptAt: old, invoicingLockAt: { toMillis: () => NOW.getTime() - 5_000 } }),
        v3: sale({ invoicingAttemptKey: 'ranoro-venta-v3-0', invoicingAttemptAt: recent }),
        v4: sale({ invoicingAttemptKey: 'ranoro-venta-v4-0', invoicingAttemptAt: recent }),
      },
      cfdiInvoices: { inv_p: { invoiceId: 'inv_p', status: 'pending', ticketCollection: 'sales', ticketId: 'v9', folio: 'X' } },
    });
    h.sat.list.mockImplementation(async ({ external_id }: { external_id: string }) => ({
      data:
        external_id === 'serviceRecords/ord_secret_1'
          ? [satInvoice()]
          : external_id === 'sales/v4'
            ? [satInvoice({ id: 'inv_test', livemode: false, idempotency_key: 'ranoro-venta-v4-0', external_id })]
            : [],
    }));
    h.sat.retrieve.mockResolvedValue(satInvoice({ id: 'inv_p', status: 'valid' }));
    expect(await reconcileInvoiceAttempts(getAdminDb(), actor, NOW)).toEqual({ registered: 1, cleared: 2, refreshed: 1, unresolved: 2 });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toMatchObject({ invoiceId: 'inv_1' });
    expect(h.store.cfdiInvoices.inv_1).toMatchObject({ source: 'conciliacion', ticketId: 'ord_secret_1' });
    expect(ticketOf('sales', 'v1')).not.toHaveProperty('invoicingAttemptKey');
    expect(ticketOf('sales', 'v2')).toHaveProperty('invoicingAttemptKey');
    // Reciente y sin CFDI: Facturapi aún puede estar terminando la petición.
    expect(ticketOf('sales', 'v3')).toHaveProperty('invoicingAttemptKey');
    // Un CFDI de prueba nunca se registra.
    expect(ticketOf('sales', 'v4')).not.toHaveProperty('invoicingAttemptKey');
    expect(h.store.cfdiInvoices.inv_test).toBeUndefined();
    expect(h.store.cfdiInvoices.inv_p).toMatchObject({ status: 'valid', emailSentAt: expect.any(String) });
  });

  it('un CFDI que terminó en failed libera el ticket; uno pending que quedó vigente se manda por correo', async () => {
    seed({
      serviceRecords: { ord_secret_1: order({ invoiceId: 'inv_1', invoiceStatus: 'pending' }) },
      cfdiInvoices: { inv_1: { invoiceId: 'inv_1', status: 'pending', ticketCollection: 'serviceRecords', ticketId: 'ord_secret_1', folio: 'RNR-0001' } },
    });
    h.sat.retrieve.mockResolvedValueOnce(satInvoice({ status: 'valid' }));
    expect(await refreshInvoiceStatus(getAdminDb(), 'inv_1', actor)).toMatchObject({ status: 'valid', emailSentAt: expect.any(String) });
    expect(h.sat.sendByEmail).toHaveBeenCalledWith('inv_1');

    h.store.cfdiInvoices.inv_1.status = 'pending';
    h.sat.retrieve.mockResolvedValueOnce(satInvoice({ status: 'failed' }));
    await refreshInvoiceStatus(getAdminDb(), 'inv_1', actor);
    const ticket = ticketOf('serviceRecords', 'ord_secret_1');
    expect(ticket).not.toHaveProperty('invoiceId');
    expect(ticket).toMatchObject({ failedInvoiceIds: ['inv_1'] });
  });

  it('un CFDI que sigue pending no deja escrituras ni bitácora al conciliar varias veces', async () => {
    seed({ cfdiInvoices: { inv_p: { invoiceId: 'inv_p', status: 'pending', ticketCollection: 'sales', ticketId: 'v9', folio: 'X' } } });
    h.sat.retrieve.mockResolvedValue(satInvoice({ id: 'inv_p', status: 'pending' }));
    for (let i = 0; i < 3; i++) {
      expect(await reconcileInvoiceAttempts(getAdminDb(), actor, NOW)).toEqual({ registered: 0, cleared: 0, refreshed: 0, unresolved: 1 });
    }
    expect(countOf('auditLogs')).toBe(0);
    expect(h.store.cfdiInvoices.inv_p).not.toHaveProperty('statusCheckedAt');
  });
});

describe('llave de pruebas (BILL-V01)', () => {
  it('el CFDI de prueba no se guarda en el ticket ni en el índice', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } }, 'sk_test_abcdefghij');
    h.sat.create.mockResolvedValue(satInvoice({ livemode: false }));
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: true, alreadyInvoiced: false, testMode: true, emailSent: true, pending: false });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toEqual(order());
    expect(countOf('cfdiInvoices')).toBe(0);
    expect(countOf('auditLogs')).toBe(0);
  });

  it('con llave live, una respuesta sin livemode no se persiste', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    h.sat.create.mockResolvedValue(satInvoice({ livemode: false }));
    expect(await createInvoiceAction(customer, LINK)).toEqual({ success: false, error: INVOICE_MESSAGES.generic });
    expect(ticketOf('serviceRecords', 'ord_secret_1')).toEqual(order());
  });
});

describe('límite de intentos (BILL-03, C1V-SEC-RL-01)', () => {
  it('corta a una IP que martilla y no guarda la IP en Firestore', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await findTicketAction({ folio: `RNR-X${i}`, total: 1 }));
    expect(results.slice(0, 10).every((r) => !r.success && r.error === INVOICE_MESSAGES.notFound)).toBe(true);
    expect(results[10]).toEqual({ success: false, error: INVOICE_MESSAGES.tooManyAttempts });
    const ip = h.xff.split(',')[0].trim();
    expect(JSON.stringify(h.store.rateLimits)).not.toContain(ip);
    expect(Object.keys(h.store.rateLimits).some((id) => id.includes(ip))).toBe(false);
  });

  it('sin límite por folio (D35, R2): muchos intentos ajenos con un folio no bloquean a su dueño', async () => {
    seed({ sales: { [SALE_ID]: sale() } });
    for (let i = 0; i < 12; i++) {
      h.xff = `198.51.100.${i + 1}, 35.191.0.1`;
      expect(await findTicketAction({ folio: SALE_ID, total: 1000 + i })).toEqual({ success: false, error: INVOICE_MESSAGES.notFound });
    }
    h.xff = '198.51.100.200, 35.191.0.1';
    expect(await findTicketAction(SALE)).toMatchObject({ success: true });
    expect(Object.keys(h.store.rateLimits).filter((id) => !id.startsWith('salt-') && !id.startsWith('facturar-ip-'))).toEqual([]);
  });

  it('usa la IP que agrega el balanceador, no la que escribe el cliente al inicio de X-Forwarded-For', async () => {
    seed({ serviceRecords: { ord_secret_1: order() } });
    const results = [];
    for (let i = 0; i < 11; i++) {
      h.xff = `10.0.0.${i}, 192.0.2.77, 35.191.0.1`;
      results.push(await findTicketAction({ folio: `RNR-Y${i}`, total: 1 }));
    }
    expect(results[10]).toEqual({ success: false, error: INVOICE_MESSAGES.tooManyAttempts });
  });
});
