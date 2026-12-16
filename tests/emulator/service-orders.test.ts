// Cobro, cancelación, estados finales, folio y guardado del Técnico (Corte 6) contra el emulador de Firestore, con las
// reglas reales: el SDK web va autenticado como el Superadministrador sembrado y el Admin SDK hace de servidor (las
// Server Actions). Ver tests/emulator/support/env.ts para correrlo.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { Timestamp } from 'firebase-admin/firestore';
import { emulatorTestsEnabled } from './support/env';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebaseClient', () => import('./support/client-db'));

const RUN = `emu-c6-${Date.now()}`;
const VEHICLE_ID = 'emu-veh-1';
const SUPPLY_ID = `${RUN}-insumo`;
const ACTOR = { id: 'emu-superadmin', name: 'Superadmin Emu' };

type ServiceModule = typeof import('@/lib/services/service.service');
type RecordModule = typeof import('@/lib/service-record');
type OrdersModule = typeof import('@/lib/server/service-orders');
type FolioModule = typeof import('@/lib/service-folio');
type AdminDb = import('firebase-admin/firestore').Firestore;
type Loose = Record<string, unknown>;

describe.skipIf(!emulatorTestsEnabled)('órdenes: cobro, cancelación, folio y permisos (emulador)', { timeout: 60_000 }, () => {
  let svc: ServiceModule['serviceService'];
  let ServiceOrderError: ServiceModule['ServiceOrderError'];
  let rec: RecordModule;
  let orders: OrdersModule;
  let folios: FolioModule;
  let admin: AdminDb;
  const created: string[] = [];

  beforeAll(async () => {
    const mod = await import('@/lib/services/service.service');
    svc = mod.serviceService;
    ServiceOrderError = mod.ServiceOrderError;
    rec = await import('@/lib/service-record');
    orders = await import('@/lib/server/service-orders');
    folios = await import('@/lib/service-folio');
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
    await admin.doc(`inventoryItems/${SUPPLY_ID}`).set({ name: 'Masilla poliéster', stock: 50, unitPrice: 160 });
  });

  afterAll(async () => {
    if (!admin) return;
    for (const id of created) {
      const pubs = await admin.collection('publicServices').where('serviceId', '==', id).get();
      await Promise.all(pubs.docs.map((d) => d.ref.delete()));
      await admin.collection('publicServices').doc(`pub-${id}`).delete();
      await admin.collection('serviceRecords').doc(id).delete();
      const tx = await admin.collection('cashDrawerTransactions').where('relatedId', '==', id).get();
      await Promise.all(tx.docs.map((d) => d.ref.delete()));
    }
    await admin.doc(`inventoryItems/${SUPPLY_ID}`).delete();
  });

  /** Una orden escrita directo (como la dejaría el editor), con su copia pública. */
  async function seedOrder(suffix: string, extra: Loose = {}): Promise<string> {
    const id = `${RUN}-${suffix}`;
    created.push(id);
    const order: Loose = {
      id,
      publicId: `pub-${id}`,
      status: 'En Taller',
      vehicleId: VEHICLE_ID,
      serviceDate: '2026-12-15T16:00:00.000Z',
      serviceAdvisorId: 'emu-asesor',
      serviceAdvisorName: 'Asesor Emu',
      serviceItems: [
        {
          id: 'a',
          name: 'Hojalatería',
          itemName: 'Puerta delantera izquierda',
          sellingPrice: 1320,
          suppliesUsed: [{ supplyId: SUPPLY_ID, supplyName: 'Masilla poliéster', quantity: 2, unitPrice: 160 }],
        },
      ],
      totalCost: 1320,
      ...extra,
    };
    await admin.doc(`serviceRecords/${id}`).set(order);
    await admin.doc(`publicServices/pub-${id}`).set({ serviceId: id, status: order.status });
    return id;
  }

  const getMain = async (id: string) => (await admin.doc(`serviceRecords/${id}`).get()).data() ?? {};
  const getPublic = async (id: string) => (await admin.doc(`publicServices/pub-${id}`).get()).data() ?? {};
  const stock = async () => Number((await admin.doc(`inventoryItems/${SUPPLY_ID}`).get()).get('stock'));
  const cashFor = async (id: string) =>
    (await admin.collection('cashDrawerTransactions').where('relatedId', '==', id).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as Loose & { id: string });
  const auditsFor = async (id: string, action: string) =>
    (await admin.collection('auditLogs').where('entityId', '==', id).get()).docs.map((d) => d.data()).filter((d) => d.actionType === action);
  const codeOf = (e: unknown) => (e instanceof ServiceOrderError ? e.code : String(e));

  it('FIN-V01 / SRV-04: dos cobros a la vez dan una sola entrega, un solo descuento de stock y ningún movimiento duplicado', async () => {
    const id = await seedOrder('doble');
    const before = await stock();
    const charge = () => svc.completeService({ serviceId: id, payments: [{ method: 'Tarjeta', amount: 1320 }], actor: ACTOR });

    const results = await Promise.allSettled([charge(), charge()]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(codeOf(rejected?.reason)).toBe('ALREADY_DELIVERED');
    expect(await stock()).toBe(before - 2);

    const cash = await cashFor(id);
    expect(cash.map((t) => t.id).sort()).toEqual([`${id}__fee_0`, `${id}__pay_0`]);
    const entry = cash.find((t) => t.id === `${id}__pay_0`)!;
    expect(entry).toMatchObject({ type: 'Entrada', amount: 1320, origin: 'service', paymentMethod: 'Tarjeta', userId: ACTOR.id });
    expect(cash.find((t) => t.id === `${id}__fee_0`)).toMatchObject({ type: 'Salida', amount: 53.59, origin: 'card_fee' });

    const main = await getMain(id);
    expect(main).toMatchObject({ status: 'Entregado', stockDiscounted: { [SUPPLY_ID]: 2 }, cardCommission: 53.59, deliveredByUid: ACTOR.id });
    expect(typeof main.deliveryDateTime).toBe('string');
    const pub = await getPublic(id);
    expect(pub).toMatchObject({ status: 'Entregado', deliveryDateTime: main.deliveryDateTime });
    // PIVOT-V20: la copia pública se lee sin login; los pagos no viajan ahí.
    expect(pub).not.toHaveProperty('payments');
    expect(await auditsFor(id, 'Pagar')).toHaveLength(1);
  });

  it('el cobro rechaza cotizaciones, órdenes canceladas y pagos que no suman el total, sin escribir nada', async () => {
    const quote = await seedOrder('cot', { status: 'Cotizacion' });
    const cancelled = await seedOrder('cancelada', { status: 'Cancelado' });
    const short = await seedOrder('corto');
    const before = await stock();
    const pay = (serviceId: string, amount = 1320) =>
      svc.completeService({ serviceId, payments: [{ method: 'Efectivo', amount }], actor: ACTOR }).catch(codeOf);

    expect(await pay(quote)).toBe('NOT_DELIVERABLE');
    expect(await pay(cancelled)).toBe('CANCELLED');
    expect(await pay(short, 1000)).toBe('TOTAL_MISMATCH');
    expect(await svc.completeService({ serviceId: short, payments: [{ method: 'Efectivo', amount: 1320 }], actor: null }).catch(codeOf)).toBe('NO_ACTOR');

    expect(await stock()).toBe(before);
    expect((await getMain(short)).status).toBe('En Taller');
    expect(await cashFor(short)).toHaveLength(0);
  });

  it('D25: una orden ya cobrada o cancelada no se vuelve a cobrar aunque la regresen a un estado abierto', async () => {
    const { clientDbAs } = await import('./support/client-db-as');
    const { db: techDb } = clientDbAs('emu-tecnico');
    const cashSummary = async (id: string) =>
      (await cashFor(id)).map((t) => `${t.id}:${t.type}:${t.amount}:${t.paymentMethod ?? ''}`).sort();
    const recharge = (serviceId: string) =>
      svc.completeService({ serviceId, payments: [{ method: 'Efectivo', amount: 1320 }], actor: ACTOR }).catch(codeOf);

    // Entregada y reabierta. Desde el Corte 15 las reglas ya no dejan al Técnico reabrirla con el SDK del cliente; se
    // reabre con el Admin SDK para probar que el cobro se defiende solo.
    const delivered = await seedOrder('reabierta');
    await svc.completeService({ serviceId: delivered, payments: [{ method: 'Tarjeta', amount: 1320 }], actor: ACTOR });
    const before = await stock();
    const cashBefore = await cashSummary(delivered);
    await expect(updateDoc(doc(techDb, 'serviceRecords', delivered), { status: 'En Taller' })).rejects.toMatchObject({ code: 'permission-denied' });
    await admin.doc(`serviceRecords/${delivered}`).update({ status: 'En Taller' });
    expect(await recharge(delivered)).toBe('ALREADY_CHARGED');
    expect(await stock()).toBe(before);
    expect(await cashSummary(delivered)).toEqual(cashBefore);
    expect((await getMain(delivered)).status).toBe('En Taller');

    // Cancelada sin entregar y reabierta.
    const cancelled = await seedOrder('cancelada-reabierta');
    await svc.cancelService(cancelled, { reason: 'Cotizó en otro lado', actor: ACTOR, allowDelivered: false });
    await expect(updateDoc(doc(techDb, 'serviceRecords', cancelled), { status: 'En Taller' })).rejects.toMatchObject({ code: 'permission-denied' });
    await admin.doc(`serviceRecords/${cancelled}`).update({ status: 'En Taller' });
    expect(await recharge(cancelled)).toBe('ALREADY_CHARGED');
    expect(await cashFor(cancelled)).toHaveLength(0);

    // Sin marcas en la orden, pero con un movimiento que ya ocupa el id que el cobro iba a escribir.
    const clash = await seedOrder('id-ocupado');
    await admin.doc(`cashDrawerTransactions/${clash}__pay_0`).set({ type: 'Entrada', amount: 1320, relatedId: clash, concept: 'Cobro previo' });
    expect(await recharge(clash)).toBe('ALREADY_CHARGED');
    expect((await admin.doc(`cashDrawerTransactions/${clash}__pay_0`).get()).get('concept')).toBe('Cobro previo');
    expect((await getMain(clash)).status).toBe('En Taller');
    expect(await stock()).toBe(before);
  });

  it('FIN-04 / D25: cancelar una orden entregada registra contra-asientos, regresa el stock y deja un logAudit; repetirla no duplica', async () => {
    const id = await seedOrder('cancelar');
    const before = await stock();
    await svc.completeService({
      serviceId: id,
      payments: [
        { method: 'Efectivo', amount: 1000 },
        { method: 'Tarjeta', amount: 320 },
      ],
      actor: ACTOR,
    });
    // Un cobro del código anterior: id aleatorio, ligado por relatedId.
    await admin.doc(`cashDrawerTransactions/${id}-legacy`).set({
      type: 'Entrada', amount: 50, concept: 'Anticipo', paymentMethod: 'Efectivo', relatedType: 'Servicio', relatedId: id, date: '2026-12-14T18:00:00.000Z',
    });
    expect(await stock()).toBe(before - 2);

    const denied = await svc.cancelService(id, { reason: 'No se hizo', actor: ACTOR, allowDelivered: false }).catch(codeOf);
    expect(denied).toBe('NOT_DELIVERABLE');
    expect((await getMain(id)).status).toBe('Entregado');

    const outcome = await svc.cancelService(id, { reason: 'El cliente no recogió', actor: ACTOR, allowDelivered: true });
    expect(outcome).toEqual({ alreadyCancelled: false, wasDelivered: true, reversals: 4, deposit: { deposit: 0, refund: false, retained: 0 } });

    const cash = await cashFor(id);
    const reversals = cash.filter((t) => typeof t.reversalOf === 'string');
    expect(reversals.map((t) => t.id).sort()).toEqual(
      [`${id}-legacy__rev`, `${id}__fee_1__rev`, `${id}__pay_0__rev`, `${id}__pay_1__rev`].sort(),
    );
    for (const r of reversals) {
      const original = cash.find((t) => t.id === r.reversalOf)!;
      expect(r.type).toBe(original.type === 'Entrada' ? 'Salida' : 'Entrada');
      expect(r.amount).toBe(original.amount);
      expect(r).toMatchObject({ reason: 'El cliente no recogió', userId: ACTOR.id, relatedId: id });
    }
    // Nada se borró: los originales siguen ahí.
    expect(cash.filter((t) => typeof t.reversalOf !== 'string')).toHaveLength(4);
    expect(await stock()).toBe(before);

    const main = await getMain(id);
    expect(main).toMatchObject({ status: 'Cancelado', cancellationReason: 'El cliente no recogió', previousStatus: 'Entregado', cancelledByUid: ACTOR.id });
    expect((await getPublic(id)).status).toBe('Cancelado');
    const audits = await auditsFor(id, 'Cancelar');
    expect(audits).toHaveLength(1);
    expect(String(audits[0].description)).toContain('4 contra-asientos');

    const again = await svc.cancelService(id, { reason: 'otra vez', actor: ACTOR, allowDelivered: true });
    expect(again.alreadyCancelled).toBe(true);
    expect(await cashFor(id)).toHaveLength(cash.length);
    expect(await stock()).toBe(before);
    expect(await auditsFor(id, 'Cancelar')).toHaveLength(1);
  });

  it('cancelar sin entregar no mueve dinero; sin motivo o con CFDI vigente no se cancela (BILL-04)', async () => {
    const open = await seedOrder('abierta');
    expect(await svc.cancelService(open, { reason: '  ', actor: ACTOR, allowDelivered: false }).catch(codeOf)).toBe('INVALID');
    const outcome = await svc.cancelService(open, { reason: 'Cotizó en otro lado', actor: ACTOR, allowDelivered: false });
    expect(outcome).toEqual({ alreadyCancelled: false, wasDelivered: false, reversals: 0, deposit: { deposit: 0, refund: false, retained: 0 } });
    expect(await cashFor(open)).toHaveLength(0);
    expect((await getMain(open)).previousStatus).toBe('En Taller');

    const invoiced = await seedOrder('cfdi', { status: 'Entregado', invoiceId: 'inv_123', invoiceStatus: 'valid' });
    expect(await svc.cancelService(invoiced, { reason: 'x', actor: ACTOR, allowDelivered: true }).catch(codeOf)).toBe('INVOICED');
    expect((await getMain(invoiced)).status).toBe('Entregado');
  });

  it('BILL-04: mientras el cliente factura (candado invoicingLockAt vigente) la orden no se cancela; vencido el candado, sí', async () => {
    const locked = await seedOrder('candado', { invoicingLockAt: Timestamp.now() });
    expect(await svc.cancelService(locked, { reason: 'x', actor: ACTOR, allowDelivered: false }).catch(codeOf)).toBe('INVOICED');
    expect((await getMain(locked)).status).toBe('En Taller');

    const expired = await seedOrder('candado-vencido', { invoicingLockAt: Timestamp.fromMillis(Date.now() - 10 * 60_000) });
    const outcome = await svc.cancelService(expired, { reason: 'x', actor: ACTOR, allowDelivered: false });
    expect(outcome.alreadyCancelled).toBe(false);
    expect((await getMain(expired)).status).toBe('Cancelado');
  });

  it('SRV-V03: en una orden entregada el guardado no reescribe trabajos, total ni estado (los devuelve en plan.locked)', async () => {
    const id = await seedOrder('v03', {
      status: 'Entregado',
      deliveryDateTime: '2026-12-15T20:00:00.000Z',
      payments: [{ method: 'Efectivo', amount: 1320 }],
    });
    const before = await stock();
    const remote = await getMain(id);
    const values = rec.hydrateServiceRecord(remote) as Loose;
    const items = (values.serviceItems as Loose[]).map((it) => ({ ...it, sellingPrice: 4600 }));

    const result = await svc.saveService({
      values: { ...values, serviceItems: items, notes: 'corrección del superadmin' },
      base: rec.recordToPayload(remote),
      mode: 'explicit',
    });

    expect(result.plan.locked).toEqual(expect.arrayContaining(['serviceItems']));
    expect(result.plan.writes.serviceItems).toBeUndefined();
    const main = await getMain(id);
    expect(main.notes).toBe('corrección del superadmin');
    expect(main.totalCost).toBe(1320);
    expect((main.serviceItems as Loose[])[0].sellingPrice).toBe(1320);
    expect(main.status).toBe('Entregado');
    expect(await stock()).toBe(before);
  });

  it('el guardado nunca entrega ni cancela: eso es «Entregar y Cobrar» y «Cancelar orden»', async () => {
    const id = await seedOrder('selector');
    const remote = await getMain(id);
    const values = rec.hydrateServiceRecord(remote) as Loose;
    for (const status of ['Entregado', 'Cancelado', 'Proveedor Externo']) {
      await expect(
        svc.saveService({ values: { ...values, status }, base: rec.recordToPayload(remote), mode: 'explicit' }),
      ).rejects.toBeInstanceOf(rec.ServiceStateError);
    }
    expect((await getMain(id)).status).toBe('En Taller');
    expect(await cashFor(id)).toHaveLength(0);
  });

  it('acta 004 (A+B): guardar una orden Entregado sin fecha de entrega la completa con la fecha inferida', async () => {
    const id = await seedOrder('sinfecha', { status: 'Entregado', payments: [{ method: 'Efectivo', amount: 1320, date: '2026-12-10T18:30:00.000Z' }] });
    const remote = await getMain(id);
    const values = rec.hydrateServiceRecord(remote) as Loose;
    await svc.saveService({ values: { ...values, notes: 'x' }, base: rec.recordToPayload(remote), mode: 'autosave' });
    expect((await getMain(id)).deliveryDateTime).toBe('2026-12-10T18:30:00.000Z');
  });

  it('SRV-16 / D27: el folio RNR sale del contador del servidor, es consecutivo e igual en la orden, la copia pública y la vista', async () => {
    const counterBefore = Number((await admin.doc(orders.SERVICE_FOLIO_COUNTER_PATH).get()).get('last')) || 0;
    const first = await seedOrder('folio-1', { status: 'Cotizacion', folioPending: true });
    const second = await seedOrder('folio-2', { status: 'Cotizacion', folioPending: true });
    const legacy = await seedOrder('folio-legacy', { status: 'Entregado', deliveryDateTime: '2026-11-01T18:00:00.000Z' });
    const open = await seedOrder('folio-abierta');
    const withLegacyFolio = await seedOrder('folio-viejo', { folio: 'RNR-AB23CD45' });

    const [f1, f2] = await Promise.all([orders.assignServiceFolio(admin, first), orders.assignServiceFolio(admin, second)]);
    expect([f1, f2].sort()).toEqual([folios.formatServiceFolio(counterBefore + 1), folios.formatServiceFolio(counterBefore + 2)].sort());
    expect(await orders.assignServiceFolio(admin, first)).toBe(f1);
    expect(Number((await admin.doc(orders.SERVICE_FOLIO_COUNTER_PATH).get()).get('last'))).toBe(counterBefore + 2);

    const main = await getMain(first);
    expect(main.folio).toBe(f1);
    expect('folioPending' in main).toBe(false);
    expect((await getPublic(first)).folio).toBe(f1);
    expect(folios.displayServiceFolio({ ...main, id: first })).toBe(f1);
    expect(f1).toMatch(/^RNR-\d{5,}$/);

    // Una orden ya cerrada sin folio no se numera: conserva su folio de siempre (los últimos 6 del id).
    expect(await orders.assignServiceFolio(admin, legacy)).toBeNull();
    expect((await getMain(legacy)).folio).toBeUndefined();
    expect(folios.displayServiceFolio({ id: legacy })).toBe(legacy.slice(-6));
    // Una abierta de antes del consecutivo sí, para que su ticket se pueda facturar; un folio viejo nunca cambia.
    expect(await orders.assignServiceFolio(admin, open)).toBe(folios.formatServiceFolio(counterBefore + 3));
    expect(await orders.assignServiceFolio(admin, withLegacyFolio)).toBe('RNR-AB23CD45');
    expect((await getMain(withLegacyFolio)).folio).toBe('RNR-AB23CD45');
  });

  it('saveService marca la orden nueva con folioPending (y solo al crearla)', async () => {
    const id = `${RUN}-nueva`;
    created.push(id);
    const values = {
      id,
      publicId: `pub-${id}`,
      status: 'Cotizacion',
      serviceDate: new Date('2026-12-15T16:00:00Z'),
      vehicleId: VEHICLE_ID,
      serviceAdvisorId: 'emu-asesor',
      serviceItems: [{ id: 'a', name: 'Pintura', itemName: 'Cofre', sellingPrice: 2000, suppliesUsed: [] }],
    };
    const result = await svc.saveService({ values, base: null, mode: 'explicit' });
    expect(result.created).toBe(true);
    expect((await getMain(id)).folioPending).toBe(true);
    const folio = await orders.assignServiceFolio(admin, id);
    const remote = await getMain(id);
    await svc.saveService({ values: { ...rec.hydrateServiceRecord(remote), id, notes: 'y' }, base: rec.recordToPayload(remote), mode: 'autosave' });
    const after = await getMain(id);
    expect(after.folio).toBe(folio);
    expect('folioPending' in after).toBe(false);
  });

  it('SRV-17 / SRV-V02: el Técnico guarda por el servidor solo sus campos; partidas y dinero se quedan como estaban', async () => {
    const id = await seedOrder('tecnico', { notes: 'a' });
    const remote = await getMain(id);
    const base = rec.recordToPayload(remote);
    const local = rec.toServicePayload({
      ...rec.hydrateServiceRecord(remote),
      notes: 'Se cambió la masilla',
      technicianId: 'emu-tecnico',
      subStatus: 'Pintura',
      serviceItems: [{ id: 'a', name: 'Hojalatería', itemName: 'Puerta', sellingPrice: 1, suppliesUsed: [] }],
    });

    const result = await orders.saveServiceAsTechnician(admin, { uid: 'emu-tecnico' }, {
      serviceId: id,
      local: JSON.parse(JSON.stringify(local)),
      base: JSON.parse(JSON.stringify(base)),
      mode: 'autosave',
    });

    expect(result.plan.locked).toEqual(expect.arrayContaining(['serviceItems']));
    const main = await getMain(id);
    expect(main).toMatchObject({ notes: 'Se cambió la masilla', technicianId: 'emu-tecnico', subStatus: 'Pintura', lastTechnicianUpdateByUid: 'emu-tecnico' });
    expect(typeof main.technicianName).toBe('string');
    expect(main.totalCost).toBe(1320);
    expect((main.serviceItems as Loose[])[0].sellingPrice).toBe(1320);
    expect((await getPublic(id)).subStatus).toBe('Pintura');
    // El resultado cruza la frontera de la Server Action: JSON plano.
    expect(JSON.parse(JSON.stringify(result.record)).notes).toBe('Se cambió la masilla');

    const closed = await seedOrder('tecnico-cerrada', { status: 'Entregado', deliveryDateTime: '2026-12-15T20:00:00.000Z' });
    const closedRemote = await getMain(closed);
    await expect(
      orders.saveServiceAsTechnician(admin, { uid: 'emu-tecnico' }, {
        serviceId: closed,
        local: JSON.parse(JSON.stringify(rec.toServicePayload({ ...rec.hydrateServiceRecord(closedRemote), notes: 'z' }))),
        base: JSON.parse(JSON.stringify(rec.recordToPayload(closedRemote))),
        mode: 'autosave',
      }),
    ).rejects.toBeInstanceOf(rec.ServiceStateError);
  });

  it('Corte 9: la etapa que mueve el Técnico queda en stageLog con su nombre y nunca fija ni mueve la fecha compromiso', async () => {
    const techSave = async (id: string, change: Loose) => {
      const remote = await getMain(id);
      const local = rec.toServicePayload({ ...rec.hydrateServiceRecord(remote), ...change });
      return orders.saveServiceAsTechnician(admin, { uid: 'emu-tecnico' }, {
        serviceId: id,
        local: JSON.parse(JSON.stringify(local)),
        base: JSON.parse(JSON.stringify(rec.recordToPayload(remote))),
        mode: 'autosave',
      });
    };
    const techName = String((await admin.doc('users/emu-tecnico').get()).get('name') ?? '');
    expect(techName).not.toBe('');
    const promise = { promiseStartedAt: '2026-12-15T18:00:00.000Z', promisedDeliveryDate: '2026-12-23', promisedBusinessDays: 7 };
    const previous = [{ stage: 'reception', at: '2026-12-15T18:00:00.000Z', byUid: ACTOR.id, byName: ACTOR.name }];

    const id = await seedOrder('tecnico-etapa', { serviceLine: 'bodywork', bodyworkStage: 'reception', stageLog: previous, ...promise });
    const result = await techSave(id, { bodyworkStage: 'paint' });
    const main = await getMain(id);
    expect(main.bodyworkStage).toBe('paint');
    expect(main.stageLog).toEqual([...previous, { stage: 'paint', at: expect.any(String), byUid: 'emu-tecnico', byName: techName }]);
    expect(main).toMatchObject(promise);
    expect((result.record.stageLog as Loose[]).at(-1)).toMatchObject({ stage: 'paint', byUid: 'emu-tecnico' });

    // Guardar sin cambiar la etapa no agrega entradas.
    await techSave(id, { notes: 'Lijado listo' });
    expect((await getMain(id)).stageLog).toHaveLength(2);

    // Autorizada sin promesa (antes del corte): mover la etapa no la fija; eso es del Asesor al autorizar.
    const noPromise = await seedOrder('tecnico-sin-promesa', { serviceLine: 'bodywork', status: 'Agendado', bodyworkStage: 'reception' });
    await techSave(noPromise, { bodyworkStage: 'appraisal' });
    const unpromised = await getMain(noPromise);
    expect(unpromised.bodyworkStage).toBe('appraisal');
    expect((unpromised.stageLog as Loose[]).map((e) => e.stage)).toEqual(['appraisal']);
    for (const f of Object.keys(promise)) expect(unpromised[f]).toBeUndefined();

    // Una orden de mecánica no lleva etapa ni bitácora, y una etapa fuera del catálogo no se guarda.
    const mechanical = await seedOrder('tecnico-mecanica', { serviceLine: 'mechanical' });
    await expect(techSave(mechanical, { bodyworkStage: 'paint', notes: 'z' })).rejects.toThrow('Etapa no válida');
    const untouched = await getMain(mechanical);
    expect(untouched.bodyworkStage).toBeUndefined();
    expect(untouched.stageLog).toBeUndefined();
    expect(untouched.notes).not.toBe('z');

    await expect(techSave(id, { bodyworkStage: 'secado' })).rejects.toThrow('Etapa no válida');
    expect((await getMain(id)).bodyworkStage).toBe('paint');
  });

  it('un rol sin permiso no cobra ni cierra la orden: las reglas lo rechazan aunque se salte la UI', async () => {
    const id = await seedOrder('sinpermiso');
    const { clientDbAs } = await import('./support/client-db-as');
    const { db: techDb } = clientDbAs('emu-tecnico');
    await expect(
      setDoc(doc(techDb, 'cashDrawerTransactions', `${id}__pay_0`), { type: 'Entrada', amount: 1320, relatedId: id }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(techDb, 'serviceRecords', id), { status: 'Entregado' })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(updateDoc(doc(techDb, 'serviceRecords', id), { totalCost: 1 })).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await getMain(id)).toMatchObject({ status: 'En Taller', totalCost: 1320 });

    expect(await orders.roleHasPermission(admin, 'Técnico', 'services:edit')).toBe(true);
    expect(await orders.roleHasPermission(admin, 'Tecnico', 'services:edit')).toBe(true);
    expect(await orders.roleHasPermission(admin, 'Técnico', 'services:delete')).toBe(false);
    expect(await orders.roleHasPermission(admin, 'Rol inexistente', 'services:view')).toBe(false);
  });

  it('D25: solo se borra una cotización sin cobros, con su copia pública y su logAudit', async () => {
    const quote = await seedOrder('borrar', { status: 'Cotizacion' });
    const order = await seedOrder('noborrar');
    expect(await svc.deleteQuote(order, ACTOR).catch(codeOf)).toBe('NOT_DELETABLE');
    expect((await admin.doc(`serviceRecords/${order}`).get()).exists).toBe(true);

    await svc.deleteQuote(quote, ACTOR);
    expect((await admin.doc(`serviceRecords/${quote}`).get()).exists).toBe(false);
    expect((await admin.doc(`publicServices/pub-${quote}`).get()).exists).toBe(false);
    expect(await auditsFor(quote, 'Eliminar')).toHaveLength(1);
  });
});
