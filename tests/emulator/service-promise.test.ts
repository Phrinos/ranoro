// Carrocería (Corte 9, D8 reescrita en el Corte 21) contra el emulador de Firestore: etapa y bitácora, fecha compromiso
// al ingresar al taller (nunca al agendar), su registro y su cambio con motivo, y la etapa al entregar. El SDK web va autenticado como
// el Superadministrador sembrado; el Admin SDK hace de servidor. Ver tests/emulator/support/env.ts para correrlo.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { emulatorTestsEnabled } from './support/env';
import { appointmentInstant, isAppointmentDay } from '@/lib/appointment-slots';
import { mxDayKey, shiftDayKey } from '@/lib/date-mx';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebaseClient', () => import('./support/client-db'));
vi.mock('@/lib/firebaseAdmin', async () => {
  const { getEmulatorAdminDb } = await import('./support/admin-db');
  const { FieldValue } = await import('firebase-admin/firestore');
  return { getAdminDb: () => getEmulatorAdminDb(), serverTimestamp: () => FieldValue.serverTimestamp() };
});
// Los cierres que lee el portal (servidor) se fijan por prueba: workshopConfig/main del emulador es compartido.
const serverClosures = vi.hoisted(() => ({ dates: [] as string[] }));
vi.mock('@/lib/workshop/server', async () => {
  const { WORKSHOP_DEFAULTS } = await import('@/lib/workshop/config');
  return { getWorkshopConfig: async () => ({ ...WORKSHOP_DEFAULTS, closedDates: serverClosures.dates }) };
});

const RUN = `emu-c9-${Date.now()}`;
const VEHICLE_ID = 'emu-veh-1';
const ACTOR = { id: 'emu-superadmin', name: 'Superadmin Emu' };
const PROMISE_FIELDS = ['promiseStartedAt', 'promisedDeliveryDate', 'promisedBusinessDays'] as const;

type ServiceModule = typeof import('@/lib/services/service.service');
type RecordModule = typeof import('@/lib/service-record');
type PortalModule = typeof import('@/app/(public)/s/actions');
type BusinessDaysModule = typeof import('@/lib/business-days');
type AdminDb = import('firebase-admin/firestore').Firestore;
type Loose = Record<string, unknown>;

/** La ronda de las 12:00 del n-ésimo día con citas a partir de dentro de 5 días: el portal rechaza citas pasadas (Corte 12). */
function futureSlot(nth = 0): string {
  let key = shiftDayKey(mxDayKey(), 5);
  for (let found = -1; ; key = shiftDayKey(key, 1)) {
    if (isAppointmentDay(key) && ++found === nth) return appointmentInstant(key, '12:00').toISOString();
  }
}

/** Anticipo ya cobrado (Corte 21): sin él, una orden de carrocería no entra al taller. */
const DEPOSIT: Loose = {
  payments: [{ kind: 'deposit', method: 'Efectivo', amount: 1000, date: '2026-12-15T17:00:00.000Z', requestId: 'seed' }],
  depositAmount: 1000,
  depositPaidAt: '2026-12-15T17:00:00.000Z',
};

const panelItem = (id: string, panel: string, sellingPrice = 2000): Loose => ({
  id,
  name: 'Reparación y pintura',
  itemName: '',
  sellingPrice,
  panel,
  treatment: 'repair_paint',
  promoApplied: sellingPrice === 2000,
  suppliesUsed: [],
});

describe.skipIf(!emulatorTestsEnabled)('carrocería: etapas y fecha compromiso (emulador)', { timeout: 60_000 }, () => {
  let svc: ServiceModule['serviceService'];
  let ServiceOrderError: ServiceModule['ServiceOrderError'];
  let rec: RecordModule;
  let portal: PortalModule;
  let days: BusinessDaysModule;
  let admin: AdminDb;
  const created: string[] = [];

  beforeAll(async () => {
    const mod = await import('@/lib/services/service.service');
    svc = mod.serviceService;
    ServiceOrderError = mod.ServiceOrderError;
    rec = await import('@/lib/service-record');
    portal = await import('@/app/(public)/s/actions');
    days = await import('@/lib/business-days');
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
  });

  afterAll(async () => {
    if (!admin) return;
    for (const id of created) {
      const pubs = await admin.collection('publicServices').where('serviceId', '==', id).get();
      await Promise.all(pubs.docs.map((d) => d.ref.delete()));
      await admin.doc(`publicServices/pub-${id}`).delete();
      await admin.doc(`serviceRecords/${id}`).delete();
      const tx = await admin.collection('cashDrawerTransactions').where('relatedId', '==', id).get();
      await Promise.all(tx.docs.map((d) => d.ref.delete()));
    }
  });

  /** Una orden escrita directo (como la dejaría el editor), con su copia pública. */
  async function seedOrder(suffix: string, extra: Loose = {}): Promise<string> {
    const id = `${RUN}-${suffix}`;
    created.push(id);
    const order: Loose = {
      id,
      publicId: `pub-${id}`,
      serviceLine: 'bodywork',
      status: 'Cotizacion',
      vehicleId: VEHICLE_ID,
      serviceDate: '2026-12-15T16:00:00.000Z',
      serviceAdvisorId: 'emu-asesor',
      serviceAdvisorName: 'Asesor Emu',
      serviceItems: [panelItem('a', 'hood')],
      totalCost: 2000,
      ...extra,
    };
    await admin.doc(`serviceRecords/${id}`).set(order);
    await admin.doc(`publicServices/pub-${id}`).set({ serviceId: id, status: order.status });
    return id;
  }

  const getMain = async (id: string) => (await admin.doc(`serviceRecords/${id}`).get()).data() ?? {};
  const getPublic = async (id: string) => (await admin.doc(`publicServices/pub-${id}`).get()).data() ?? {};
  const promiseOf = (doc: Loose) => Object.fromEntries(PROMISE_FIELDS.map((f) => [f, doc[f]]));
  const codeOf = (e: unknown) => (e instanceof ServiceOrderError ? e.code : String(e));
  const workshopClosures = async () => {
    const { normalizeClosedDates } = await import('@/lib/workshop/config');
    return normalizeClosedDates((await admin.doc('workshopConfig/main').get()).get('closedDates'));
  };

  /** El editor: carga la orden, cambia lo que se pida y guarda con saveService real. */
  async function saveFromEditor(id: string, change: Loose, mode: 'autosave' | 'explicit' = 'explicit') {
    const remote = await getMain(id);
    const values = { ...rec.hydrateServiceRecord({ ...remote, id }), ...change };
    return svc.saveService({ values, base: rec.recordToPayload(remote), mode, actor: ACTOR });
  }

  /** La promesa que pudo fijarse entre `before` y `after` (si el día cambió en medio, cualquiera de los dos). */
  function expectPromiseBetween(doc: Loose, before: Date, after: Date, closures: readonly string[]) {
    const candidates = new Set([before, after].map((d) => days.addBusinessDaysMX(d, 7, { closures })));
    expect(candidates).toContain(doc.promisedDeliveryDate);
    const started = Date.parse(String(doc.promiseStartedAt));
    expect(started).toBeGreaterThanOrEqual(before.getTime());
    expect(started).toBeLessThanOrEqual(after.getTime());
    expect(doc.promisedBusinessDays).toBe(7);
  }

  it('Autorizado → En Taller desde el editor: fecha compromiso, etapa Recepción y su bitácora; volver a guardar no mueve la fecha', async () => {
    const id = `${RUN}-editor`;
    created.push(id);
    const draft = {
      id,
      publicId: `pub-${id}`,
      serviceLine: 'bodywork',
      status: 'Cotizacion',
      serviceDate: new Date('2026-12-15T16:00:00Z'),
      vehicleId: VEHICLE_ID,
      serviceAdvisorId: 'emu-asesor',
      serviceItems: [panelItem('a', 'hood'), panelItem('b', 'front_bumper', 3500)],
    };
    await svc.saveService({ values: draft, base: null, mode: 'explicit', actor: ACTOR });
    const quote = await getMain(id);
    for (const f of PROMISE_FIELDS) expect(quote[f]).toBeUndefined();
    expect(quote.bodyworkStage).toBeUndefined();

    // Sin anticipo ni pintura recibida no entra al taller por guardado normal; con ambos sí pasa y fija promesa.
    await expect(saveFromEditor(id, { status: 'En Taller' })).rejects.toBeInstanceOf(rec.ServiceStateError);
    await svc.registerServiceDeposit(id, { requestId: `${id}-dep`, method: 'Efectivo', expectedAmount: 2750, actor: ACTOR });
    const authorizedQuote = await getMain(id);
    expect(authorizedQuote.status).toBe('Autorizado');
    for (const f of PROMISE_FIELDS) expect(authorizedQuote[f]).toBeUndefined();
    await expect(saveFromEditor(id, { status: 'En Taller' })).rejects.toBeInstanceOf(rec.ServiceStateError);
    await svc.updatePaintSupply(id, { colorCode: 'Blanco 040', ordered: true }, ACTOR);
    await svc.updatePaintSupply(id, { received: true }, ACTOR);

    const closures = await workshopClosures();
    const before = new Date();
    await saveFromEditor(id, { status: 'En Taller' });
    const after = new Date();

    const authorized = await getMain(id);
    expectPromiseBetween(authorized, before, after, closures);
    expect(authorized.bodyworkStage).toBe('reception');
    expect(authorized.stageLog).toEqual([{ stage: 'reception', at: expect.any(String), byUid: ACTOR.id, byName: ACTOR.name }]);
    const promise = promiseOf(authorized);

    await saveFromEditor(id, { notes: 'otra nota' }, 'autosave');
    // Ya ingresó: no regresa a un estado anterior (la fecha solo se mueve con motivo).
    await expect(saveFromEditor(id, { status: 'Agendado' })).rejects.toThrow(/ya ingresó al taller/);
    await saveFromEditor(id, { status: 'En Taller', notes: 'sigue en el taller' });

    const resaved = await getMain(id);
    expect(resaved.status).toBe('En Taller');
    expect(resaved.notes).toBe('sigue en el taller');
    expect(promiseOf(resaved)).toEqual(promise);
    expect(resaved.bodyworkStage).toBe('reception');
    expect(resaved.stageLog).toHaveLength(1);

    await saveFromEditor(id, { bodyworkStage: 'paint' }, 'autosave');
    const painted = await getMain(id);
    expect(painted.bodyworkStage).toBe('paint');
    expect((painted.stageLog as Loose[]).map((e) => e.stage)).toEqual(['reception', 'paint']);
    expect(promiseOf(painted)).toEqual(promise);
  });

  it('la copia pública lleva la línea de servicio: carrocería la publica y una orden legado sin línea no la inventa', async () => {
    const draftOf = (suffix: string, extra: Loose) => {
      const id = `${RUN}-${suffix}`;
      created.push(id);
      return {
        id,
        publicId: `pub-${id}`,
        status: 'Cotizacion',
        serviceDate: new Date('2026-12-15T16:00:00Z'),
        vehicleId: VEHICLE_ID,
        serviceAdvisorId: 'emu-asesor',
        mileage: 45000,
        ...extra,
      };
    };
    const bodywork = draftOf('publica-carroceria', { serviceLine: 'bodywork', serviceItems: [panelItem('a', 'hood')] });
    await svc.saveService({ values: bodywork, base: null, mode: 'explicit', actor: ACTOR });
    expect((await getPublic(bodywork.id)).serviceLine).toBe('bodywork');

    const legacy = draftOf('publica-legado', {
      serviceItems: [{ id: 'a', name: 'Afinación', itemName: 'Afinación mayor', sellingPrice: 1800, suppliesUsed: [] }],
    });
    await svc.saveService({ values: legacy, base: null, mode: 'explicit', actor: ACTOR });
    const legacyPublic = await getPublic(legacy.id);
    expect(legacyPublic.status).toBe('Cotizacion');
    expect(legacyPublic).not.toHaveProperty('serviceLine');
  });

  it('una orden de mecánica no recibe fecha compromiso ni etapa al autorizarse', async () => {
    const id = await seedOrder('mecanica', {
      serviceLine: 'mechanical',
      serviceItems: [{ id: 'a', name: 'Afinación', itemName: 'Afinación mayor', sellingPrice: 1800, suppliesUsed: [] }],
      totalCost: 1800,
    });
    await saveFromEditor(id, { status: 'En Taller' });
    const main = await getMain(id);
    expect(main.status).toBe('En Taller');
    for (const f of [...PROMISE_FIELDS, 'bodyworkStage', 'stageLog']) expect(main[f]).toBeUndefined();
  });

  it('fixServicePromise («Registrar ingreso hoy») fija la fecha una sola vez, solo En Taller, y rechaza la mecánica', async () => {
    const id = await seedOrder('fijar', { status: 'En Taller', ...DEPOSIT });
    const closures = await workshopClosures();
    const before = new Date();
    const first = await svc.fixServicePromise(id, ACTOR);
    const after = new Date();
    expect(first.changed).toBe(true);
    const fixed = await getMain(id);
    expectPromiseBetween(fixed, before, after, closures);

    const second = await svc.fixServicePromise(id, ACTOR);
    expect(second.changed).toBe(false);
    expect(second.promisedDeliveryDate).toBe(first.promisedDeliveryDate);
    expect(promiseOf(await getMain(id))).toEqual(promiseOf(fixed));

    const mechanical = await seedOrder('fijar-mecanica', { serviceLine: 'mechanical', status: 'En Taller' });
    expect(await svc.fixServicePromise(mechanical, ACTOR).catch(codeOf)).toBe('INVALID');
    expect((await getMain(mechanical)).promisedDeliveryDate).toBeUndefined();

    // Antes del ingreso no hay fecha compromiso (D8): ni en cotización, ni autorizada, ni con la cita de ingreso.
    const quote = await seedOrder('fijar-cotizacion');
    const authorized = await seedOrder('fijar-autorizada', { status: 'Autorizado', ...DEPOSIT });
    const intake = await seedOrder('fijar-cita', { status: 'Agendado', appointmentKind: 'intake', ...DEPOSIT });
    for (const other of [quote, authorized, intake]) {
      expect(await svc.fixServicePromise(other, ACTOR).catch(codeOf)).toBe('INVALID');
      expect((await getMain(other)).promisedDeliveryDate).toBeUndefined();
    }
  });

  it('el editor y fixServicePromise brincan los días de cierre del taller (workshopConfig/main)', async () => {
    const { loadWorkshopConfig } = await import('@/lib/workshop/client');
    const configRef = admin.doc('workshopConfig/main');
    const previous = (await configRef.get()).get('closedDates');
    const closure = days.addBusinessDaysMX(new Date(), 1);
    await configRef.set({ closedDates: [closure] }, { merge: true });
    try {
      await loadWorkshopConfig({ force: true });
      const paintReady = { paint: { orderedAt: '2026-12-15T16:00:00.000Z', receivedAt: '2026-12-15T17:00:00.000Z' } };
      const viaEditor = await seedOrder('cierre-editor', { status: 'Autorizado', ...DEPOSIT, ...paintReady });
      const viaButton = await seedOrder('cierre-boton', { status: 'En Taller', ...DEPOSIT, ...paintReady });

      const before = new Date();
      await saveFromEditor(viaEditor, { status: 'En Taller' });
      await svc.fixServicePromise(viaButton, ACTOR);
      const after = new Date();

      for (const id of [viaEditor, viaButton]) {
        const main = await getMain(id);
        expectPromiseBetween(main, before, after, [closure]);
        expect(main.promisedDeliveryDate).not.toBe(days.addBusinessDaysMX(before, 7));
      }
    } finally {
      await configRef.set({ closedDates: previous ?? [] }, { merge: true });
      await loadWorkshopConfig({ force: true });
    }
  });

  it('rescheduleServicePromise suma días hábiles con motivo, anexa a promiseLog y rechaza un motivo corto', async () => {
    const startedAt = '2026-12-18T18:00:00.000Z';
    const id = await seedOrder('mover', {
      status: 'En Taller',
      bodyworkStage: 'disassembly',
      promiseStartedAt: startedAt,
      promisedDeliveryDate: '2026-12-28',
      promisedBusinessDays: 7,
    });
    const closures = await workshopClosures();

    expect(await svc.rescheduleServicePromise(id, { extraBusinessDays: 2, reason: 'no' }, ACTOR).catch(codeOf)).toBe('INVALID');
    expect(await svc.rescheduleServicePromise(id, { extraBusinessDays: 0, reason: 'Falta la pieza del proveedor' }, ACTOR).catch(codeOf)).toBe('INVALID');
    expect((await getMain(id)).promisedDeliveryDate).toBe('2026-12-28');
    expect((await getMain(id)).promiseLog).toBeUndefined();

    const moved = await svc.rescheduleServicePromise(id, { extraBusinessDays: 2, reason: '  Falta la pieza del proveedor  ' }, ACTOR);
    const expected = days.addBusinessDaysMX('2026-12-28', 2, { closures });
    expect(moved.promisedDeliveryDate).toBe(expected);
    const main = await getMain(id);
    expect(main.promisedDeliveryDate).toBe(expected);
    expect(main.promiseStartedAt).toBe(startedAt);
    expect(main.promiseLog).toEqual([
      {
        at: expect.any(String),
        byUid: ACTOR.id,
        byName: ACTOR.name,
        reason: 'Falta la pieza del proveedor',
        previousDate: '2026-12-28',
        newDate: expected,
        extraBusinessDays: 2,
      },
    ]);

    await svc.rescheduleServicePromise(id, { extraBusinessDays: 1, reason: 'Retraso en pintura' }, ACTOR);
    const log = (await getMain(id)).promiseLog as Loose[];
    expect(log).toHaveLength(2);
    expect(log[1]).toMatchObject({ previousDate: expected, newDate: days.addBusinessDaysMX(expected, 1, { closures }) });
  });

  it('completeService deja la etapa en Entrega con su entrada en la bitácora', async () => {
    const id = await seedOrder('entregar', {
      status: 'En Taller',
      totalCost: 3000,
      serviceItems: [panelItem('a', 'hood', 3000)],
      ...DEPOSIT,
      bodyworkStage: 'wash',
      stageLog: [{ stage: 'wash', at: '2026-12-15T18:00:00.000Z', byUid: 'emu-tecnico', byName: 'Técnico' }],
      promisedDeliveryDate: '2026-12-28',
    });
    await svc.completeService({ serviceId: id, payments: [{ method: 'Efectivo', amount: 2000 }], actor: ACTOR });
    const main = await getMain(id);
    expect(main.status).toBe('Entregado');
    expect(main.bodyworkStage).toBe('delivery');
    expect((main.payments as Loose[]).map((p) => [p.kind ?? 'saldo', p.amount])).toEqual([['deposit', 1000], ['saldo', 2000]]);
    expect((main.stageLog as Loose[]).map((e) => [e.stage, e.byUid])).toEqual([
      ['wash', 'emu-tecnico'],
      ['delivery', ACTOR.id],
    ]);
    expect(main.promisedDeliveryDate).toBe('2026-12-28');
  });

  it('D8 reescrita: agendar o reagendar la valoración desde el portal NO fija la fecha compromiso', async () => {
    const id = await seedOrder('portal');
    expect(await portal.scheduleAppointmentAction(`pub-${id}`, futureSlot(0))).toEqual({ success: true });
    const main = await getMain(id);
    expect(main.status).toBe('Agendado');
    expect(main.appointmentKind).toBe('valuation');
    for (const f of PROMISE_FIELDS) expect(main[f]).toBeUndefined();
    expect(main.bodyworkStage).toBeUndefined();
    const pub = await getPublic(id);
    expect(pub).toMatchObject({ status: 'Agendado', appointmentKind: 'valuation' });
    for (const f of PROMISE_FIELDS) expect(pub[f]).toBeUndefined();

    const moved = futureSlot(1);
    expect(await portal.scheduleAppointmentAction(`pub-${id}`, moved)).toEqual({ success: true });
    const rescheduled = await getMain(id);
    expect(rescheduled.appointmentDateTime).toBe(moved);
    for (const f of PROMISE_FIELDS) expect(rescheduled[f]).toBeUndefined();
  });

  it('el portal no fija promesa a una orden de mecánica ni pisa la que ya tenía la cotización', async () => {
    const mechanical = await seedOrder('portal-mecanica', { serviceLine: 'mechanical' });
    expect(await portal.scheduleAppointmentAction(`pub-${mechanical}`, futureSlot(0))).toEqual({ success: true });
    const main = await getMain(mechanical);
    expect(main.status).toBe('Agendado');
    for (const f of PROMISE_FIELDS) expect(main[f]).toBeUndefined();

    const fixedBefore = { promiseStartedAt: '2026-12-10T18:00:00.000Z', promisedDeliveryDate: '2026-12-18', promisedBusinessDays: 7 };
    const withPromise = await seedOrder('portal-con-promesa', fixedBefore);
    expect(await portal.scheduleAppointmentAction(`pub-${withPromise}`, futureSlot(0))).toEqual({ success: true });
    expect(promiseOf(await getMain(withPromise))).toEqual(fixedBefore);
  });
});
