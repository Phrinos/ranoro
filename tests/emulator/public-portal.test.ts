// Portal /s/[id] (Corte 12) contra el emulador de Firestore: la lectura en el servidor solo devuelve la lista blanca, las
// acciones del cliente reescriben la copia sin lo que sobra, cancelar regresa la orden a Cotización, la cita respeta
// las rondas de D4 y el guardado del editor limpia la copia vieja. El Admin SDK hace de servidor (Server Actions) y el
// SDK web va autenticado como el Superadministrador sembrado. Ver tests/emulator/support/env.ts para correrlo.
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
vi.mock('@/lib/workshop/server', async () => {
  const { WORKSHOP_DEFAULTS } = await import('@/lib/workshop/config');
  return { getWorkshopConfig: async () => ({ ...WORKSHOP_DEFAULTS, closedDates: [] }) };
});

const RUN = `emu-c12-${Date.now()}`;
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';
const ACTOR = { id: 'emu-superadmin', name: 'Superadmin Emu' };
// Lo que escribía el código viejo en la copia pública y ya no debe quedar.
const STALE = {
  customerPhone: '6181234567',
  payments: [{ method: 'Efectivo', amount: 2000 }],
  workshopInfo: { name: 'Taller viejo', phone: '4491425323' },
  originalQuoteItems: [{ name: 'Algo', price: 10 }],
  notes: 'nota interna',
};

type PortalModule = typeof import('@/app/(public)/s/actions');
type ReadModule = typeof import('@/lib/server/public-service');
type ServiceModule = typeof import('@/lib/services/service.service');
type RecordModule = typeof import('@/lib/service-record');
type AdminDb = import('firebase-admin/firestore').Firestore;
type Loose = Record<string, unknown>;

/** La ronda `time` del n-ésimo día con citas a partir de dentro de 5 días. */
function futureDay(nth = 0): string {
  let key = shiftDayKey(mxDayKey(), 5);
  for (let found = -1; ; key = shiftDayKey(key, 1)) {
    if (isAppointmentDay(key) && ++found === nth) return key;
  }
}
const slotIso = (dayKey: string, time = '12:00') => appointmentInstant(dayKey, time).toISOString();

describe.skipIf(!emulatorTestsEnabled)('portal /s/[id]: lista blanca y acciones del cliente (emulador)', { timeout: 60_000 }, () => {
  let portal: PortalModule;
  let read: ReadModule;
  let svc: ServiceModule['serviceService'];
  let rec: RecordModule;
  let admin: AdminDb;
  const created: string[] = [];

  beforeAll(async () => {
    portal = await import('@/app/(public)/s/actions');
    read = await import('@/lib/server/public-service');
    svc = (await import('@/lib/services/service.service')).serviceService;
    rec = await import('@/lib/service-record');
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
  });

  afterAll(async () => {
    if (!admin) return;
    for (const id of created) {
      await admin.doc(`publicServices/pub-${id}`).delete();
      await admin.doc(`publicServices/${id}`).delete();
      await admin.doc(`serviceRecords/${id}`).delete();
      const logs = await admin.collection('auditLogs').where('entityId', '==', id).get();
      await Promise.all(logs.docs.map((d) => d.ref.delete()));
    }
  });

  async function seedOrder(suffix: string, extra: Loose = {}): Promise<string> {
    const id = `${RUN}-${suffix}`;
    created.push(id);
    const order: Loose = {
      id,
      publicId: `pub-${id}`,
      serviceLine: 'bodywork',
      status: 'Cotizacion',
      vehicleId: 'emu-veh-1',
      vehicleIdentifier: 'Nissan Versa 2018 - EMU001',
      customerName: 'cliente sintético',
      customerPhone: '6181234567',
      notes: 'nota interna',
      serviceDate: '2026-12-15T16:00:00.000Z',
      serviceAdvisorName: 'Asesor Emu',
      serviceItems: [
        { id: 'a', name: 'Reparación y pintura', itemName: '', sellingPrice: 2000, listPrice: 3500, panel: 'hood', treatment: 'repair_paint', promoApplied: true, suppliesUsed: [{ supplyName: 'Masilla', quantity: 1 }] },
      ],
      totalCost: 2000,
      ...extra,
    };
    await admin.doc(`serviceRecords/${id}`).set(order);
    await admin.doc(`publicServices/pub-${id}`).set({ serviceId: id, status: order.status, isPublic: true, ...STALE });
    return id;
  }

  const getMain = async (id: string) => (await admin.doc(`serviceRecords/${id}`).get()).data() ?? {};
  const getPublic = async (id: string) => (await admin.doc(`publicServices/pub-${id}`).get()).data() ?? {};
  const expectNoStale = (doc: Loose) => {
    for (const key of Object.keys(STALE)) expect(doc, key).not.toHaveProperty(key);
  };
  const portalLogs = async (id: string) =>
    (await admin.collection('auditLogs').where('entityId', '==', id).get()).docs.map((d) => d.data()).filter((l) => l.userName === 'Cliente (portal)');

  it('la lectura del servidor solo entrega la lista blanca aunque la copia vieja traiga de más', async () => {
    const id = await seedOrder('lectura');
    const view = await read.getPublicService(`pub-${id}`);
    expect(view).not.toBeNull();
    expect(view).toMatchObject({ id: `pub-${id}`, serviceId: id, status: 'Cotizacion' });
    expectNoStale(view as unknown as Loose);
    expect(view).not.toHaveProperty('isPublic');
    expect(await read.getPublicService('no-existe-esta-copia')).toBeNull();
    expect(await read.getPublicService('../serviceRecords/x')).toBeNull();
  });

  it('agendar en una ronda: valoración Agendada sin confirmar, sin fecha compromiso y copia en lista blanca; queda en la bitácora', async () => {
    const id = await seedOrder('agenda');
    const day = futureDay(0);
    expect(await portal.scheduleAppointmentAction(`pub-${id}`, slotIso(day, '15:00'))).toEqual({ success: true });

    const main = await getMain(id);
    expect(main).toMatchObject({
      status: 'Agendado',
      appointmentStatus: 'Sin Confirmar',
      appointmentDateTime: slotIso(day, '15:00'),
      appointmentKind: 'valuation',
    });
    expect(main).not.toHaveProperty('promisedDeliveryDate');

    const pub = await getPublic(id);
    expectNoStale(pub);
    expect(pub).not.toHaveProperty('promisedDeliveryDate');
    expect(pub).toMatchObject({
      serviceId: id,
      status: 'Agendado',
      appointmentStatus: 'Sin Confirmar',
      appointmentKind: 'valuation',
      serviceLine: 'bodywork',
      customerName: 'cliente sintético',
    });
    expect(pub.serviceItems).toEqual([
      { id: 'a', name: 'Reparación y pintura', sellingPrice: 2000, listPrice: 3500, panel: 'hood', treatment: 'repair_paint', promoApplied: true },
    ]);
    expect((await portalLogs(id)).map((l) => l.actionType)).toEqual(['Editar']);
  });

  it('la cita fuera del horario, en domingo o en el pasado se rechaza sin escribir nada', async () => {
    const id = await seedOrder('fuera-de-horario');
    let sunday = shiftDayKey(mxDayKey(), 7);
    while (new Date(`${sunday}T12:00:00Z`).getUTCDay() !== 0) sunday = shiftDayKey(sunday, 1);
    const cases = [
      slotIso(futureDay(0), '08:30'),
      slotIso(futureDay(0), '20:00'),
      slotIso(futureDay(0), '12:30'),
      slotIso(sunday, '12:00'),
      slotIso(shiftDayKey(mxDayKey(), -2), '12:00'),
      'no-es-fecha',
    ];
    for (const when of cases) {
      const result = await portal.scheduleAppointmentAction(`pub-${id}`, when);
      expect(result.success, when).toBe(false);
      expect(result.error, when).toBeTruthy();
    }
    expect((await getMain(id)).status).toBe('Cotizacion');
    expect(await getPublic(id)).toHaveProperty('customerPhone');
    expect(await portalLogs(id)).toEqual([]);
  });

  it('cancelar la valoración regresa la orden a Cotización sin cita; se puede volver a agendar', async () => {
    const id = await seedOrder('cancelar');
    expect(await portal.scheduleAppointmentAction(`pub-${id}`, slotIso(futureDay(0)))).toEqual({ success: true });
    expect(await portal.confirmAppointmentAction(`pub-${id}`)).toEqual({ success: true });
    const before = await getMain(id);
    expect(before.appointmentStatus).toBe('Confirmada');

    expect(await portal.cancelAppointmentAction(`pub-${id}`)).toEqual({ success: true });
    const main = await getMain(id);
    expect(main.status).toBe('Cotizacion');
    expect(main).not.toHaveProperty('promiseLog');
    expect(await getPublic(id)).not.toHaveProperty('promiseLog');
    for (const f of ['appointmentDateTime', 'appointmentStatus', 'appointmentKind', 'promisedDeliveryDate', 'promiseStartedAt', 'promisedBusinessDays']) {
      expect(main, f).not.toHaveProperty(f);
      expect(await getPublic(id), f).not.toHaveProperty(f);
    }
    expect((await getPublic(id)).status).toBe('Cotizacion');
    const logs = await portalLogs(id);
    expect(logs.map((l) => l.actionType).sort()).toEqual(['Cancelar', 'Editar', 'Editar']);
    expect(logs.find((l) => l.actionType === 'Cancelar')?.description).toContain('volvió a Cotización');
    expect(logs.some((l) => String(l.description).startsWith('El cliente confirmó'))).toBe(true);

    const again = await portal.cancelAppointmentAction(`pub-${id}`);
    expect(again).toEqual({ success: false, error: 'Esta cotización no tiene una cita que cancelar.' });
    expect(await portal.scheduleAppointmentAction(`pub-${id}`, slotIso(futureDay(1)))).toEqual({ success: true });
    expect((await getMain(id)).status).toBe('Agendado');
  });

  it('reagendar retira el subestado de cita legado para no contradecir la cita nueva sin confirmar', async () => {
    const id = await seedOrder('reagendar', { status: 'Agendado', subStatus: 'Confirmada', appointmentStatus: 'Confirmada' });
    expect(await portal.scheduleAppointmentAction(`pub-${id}`, slotIso(futureDay(2)))).toEqual({ success: true });
    const main = await getMain(id);
    expect(main).toMatchObject({ status: 'Agendado', appointmentStatus: 'Sin Confirmar' });
    expect(main).not.toHaveProperty('subStatus');
    expect(await getPublic(id)).not.toHaveProperty('subStatus');
  });

  it('un mismo enlace no puede escribir sin límite (12 intentos por ventana)', async () => {
    const id = await seedOrder('limite');
    const results = [];
    for (let i = 0; i < 13; i++) results.push(await portal.confirmAppointmentAction(`pub-${id}`));
    expect(results.slice(0, 12).every((r) => r.error === 'Solo se puede confirmar una cita activa.')).toBe(true);
    expect(results[12].error).toMatch(/demasiados cambios/);
  });

  it('la firma solo entra en el estado que le toca y nunca se sobrescribe', async () => {
    const id = await seedOrder('firma', { status: 'En Taller', bodyworkStage: 'paint' });
    expect((await portal.saveSignatureAction(`pub-${id}`, SIGNATURE, 'delivery')).success).toBe(false);
    expect(await portal.saveSignatureAction(`pub-${id}`, SIGNATURE, 'reception')).toEqual({ success: true });
    expect((await getMain(id)).customerSignatureReception).toBe(SIGNATURE);
    const pub = await getPublic(id);
    expect(pub).toMatchObject({ customerSignatureReception: SIGNATURE, bodyworkStage: 'paint', status: 'En Taller' });
    expectNoStale(pub);
    expect((await portal.saveSignatureAction(`pub-${id}`, SIGNATURE, 'reception')).success).toBe(false);
    expect((await portal.saveSignatureAction(`pub-${id}`, 'javascript:alert(1)', 'reception')).success).toBe(false);
    expect((await portalLogs(id)).map((l) => l.description)).toEqual([
      expect.stringContaining('firmó desde el portal la autorización de recepción'),
    ]);
  });

  it('una copia vieja con el id de la orden no da acceso cuando la orden ya tiene otro publicId', async () => {
    const id = await seedOrder('copia-vieja', { status: 'Agendado', appointmentDateTime: slotIso(futureDay(3)), appointmentStatus: 'Sin Confirmar' });
    await admin.doc(`publicServices/${id}`).set({ serviceId: id, status: 'Agendado', isPublic: true, customerName: 'cliente sintético' });
    expect(await read.getPublicService(id)).toBeNull();
    const notFound = { success: false, error: 'El servicio no fue encontrado o el enlace es incorrecto.' };
    expect(await portal.confirmAppointmentAction(id)).toEqual(notFound);
    expect(await portal.cancelAppointmentAction(id)).toEqual(notFound);
    expect(await portal.scheduleAppointmentAction(id, slotIso(futureDay(4)))).toEqual(notFound);
    expect((await getMain(id)).status).toBe('Agendado');
    expect(await portalLogs(id)).toEqual([]);
    expect(await read.getPublicService(`pub-${id}`)).not.toBeNull();
    expect(await portal.confirmAppointmentAction(`pub-${id}`)).toEqual({ success: true });

    const legacy = `${RUN}-legacy`;
    await admin.doc(`serviceRecords/${legacy}`).set({ id: legacy, status: 'Cotizacion', serviceLine: 'bodywork' });
    await admin.doc(`publicServices/${legacy}`).set({ serviceId: legacy, status: 'Cotizacion', isPublic: true });
    created.push(legacy);
    expect(await read.getPublicService(legacy)).not.toBeNull();
  });

  it('una copia vigente sin serviceId (las viejas) llega a su orden por publicId; una sin orden no da acceso', async () => {
    const id = await seedOrder('sin-service-id', { status: 'Agendado', appointmentDateTime: slotIso(futureDay(5)), appointmentStatus: 'Sin Confirmar' });
    await admin.doc(`publicServices/pub-${id}`).set({ status: 'Agendado', isPublic: true, customerPhone: '6180000000' });
    const view = await read.getPublicService(`pub-${id}`);
    expect(view).toMatchObject({ id: `pub-${id}`, serviceId: id, status: 'Agendado' });
    expect(view).not.toHaveProperty('customerPhone');
    expect(await portal.confirmAppointmentAction(`pub-${id}`)).toEqual({ success: true });
    expect((await getMain(id)).appointmentStatus).toBe('Confirmada');
    const pub = await getPublic(id);
    expect(pub).toMatchObject({ serviceId: id, appointmentStatus: 'Confirmada' });
    expect(pub).not.toHaveProperty('customerPhone');

    const orphan = `${RUN}-huerfana`;
    created.push(orphan);
    await admin.doc(`publicServices/${orphan}`).set({ status: 'Entregado', isPublic: true, customerName: 'cliente sintético' });
    expect(await read.getPublicService(orphan)).toBeNull();
    expect(await portal.confirmAppointmentAction(orphan)).toEqual({ success: false, error: 'El servicio asociado ya no existe.' });
  });

  it('guardar la orden desde el editor reescribe la copia: quita lo viejo y conserva la firma del cliente', async () => {
    const id = await seedOrder('editor', { status: 'En Taller', bodyworkStage: 'paint' });
    await admin.doc(`publicServices/pub-${id}`).set({ customerSignatureReception: SIGNATURE, mileage: 12345 }, { merge: true });
    const remote = await getMain(id);
    const values = { ...rec.hydrateServiceRecord({ ...remote, id }), bodyworkStage: 'polish' };
    await svc.saveService({ values, base: rec.recordToPayload(remote), mode: 'explicit', actor: ACTOR });

    const pub = await getPublic(id);
    expectNoStale(pub);
    expect(pub).not.toHaveProperty('mileage');
    expect(pub).toMatchObject({ bodyworkStage: 'polish', customerSignatureReception: SIGNATURE, status: 'En Taller' });
  });

  it('el taller confirma desde la Agenda la cita que el cliente pidió en el portal', async () => {
    const id = await seedOrder('confirma-taller');
    expect(await portal.scheduleAppointmentAction(`pub-${id}`, slotIso(futureDay(1), '16:00'))).toEqual({ success: true });
    await svc.confirmScheduledAppointment(id, ACTOR);
    expect((await getMain(id)).appointmentStatus).toBe('Confirmada');
    expect((await getPublic(id)).appointmentStatus).toBe('Confirmada');
    const logs = (await admin.collection('auditLogs').where('entityId', '==', id).get()).docs.map((d) => d.data());
    expect(logs.some((l) => l.userName === ACTOR.name && String(l.description).startsWith('Confirmó la cita'))).toBe(true);

    const cotizacion = await seedOrder('confirma-sin-cita');
    await expect(svc.confirmScheduledAppointment(cotizacion, ACTOR)).rejects.toThrow('ya no tiene una cita activa');
  });

  it('«Compartir» una orden vieja con CFDI vigente y textos en null le pone enlace sin tocar lo bloqueado (Corte 15, H2)', async () => {
    const id = await seedOrder('compartir-cfdi', {
      status: 'Entregado',
      deliveryDateTime: '2026-12-10T18:00:00.000Z',
      invoiceId: 'inv-emu-c15',
      invoiceStatus: 'valid',
      cancellationReason: null,
      notes: null,
      publicId: null,
      serviceItems: [{ id: 'a', name: 'Pintura de cofre', description: null, sellingPrice: 2000, suppliesUsed: [{ supplyName: null, quantity: 1 }] }],
    });
    await svc.updateService(id, { publicId: id });
    const main = await getMain(id);
    expect(main.publicId).toBe(id);
    expect(main.cancellationReason).toBeNull();
    expect(main.notes).toBeNull();
    expect((main.serviceItems as Loose[])[0].description).toBeNull();
    const copy = (await admin.doc(`publicServices/${id}`).get()).data() ?? {};
    expect(copy).toMatchObject({ serviceId: id, status: 'Entregado' });
  });
});
