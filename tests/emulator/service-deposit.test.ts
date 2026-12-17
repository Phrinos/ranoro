// Antes del ingreso (Corte 21: D30–D33, D8 reescrita) contra el emulador de Firestore: el anticipo y su caja, el doble
// clic, la propuesta de ingreso con pintura y piezas, el rechazo en el portal, la promesa al ingresar, el cobro del saldo
// y la cancelación con anticipo devuelto o retenido (D31). El SDK web va autenticado como el Superadministrador sembrado;
// el Admin SDK hace de servidor. Ver tests/emulator/support/env.ts para correrlo.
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

const RUN = `emu-c21-${Date.now()}`;
const VEHICLE_ID = 'emu-veh-1';
const ACTOR = { id: 'emu-superadmin', name: 'Superadmin Emu' };
const PROMISE_FIELDS = ['promiseStartedAt', 'promisedDeliveryDate', 'promisedBusinessDays'] as const;

type ServiceModule = typeof import('@/lib/services/service.service');
type RecordModule = typeof import('@/lib/service-record');
type PortalModule = typeof import('@/app/(public)/s/actions');
type AdminDb = import('firebase-admin/firestore').Firestore;
type Loose = Record<string, unknown>;

const item = (id: string, treatment: 'repair_paint' | 'replacement', sellingPrice: number, extra: Loose = {}): Loose => ({
  id,
  name: treatment === 'replacement' ? 'Reemplazo' : 'Reparación y pintura',
  itemName: '',
  sellingPrice,
  panel: id === 'a' ? 'hood' : 'front_bumper',
  treatment,
  promoApplied: treatment === 'repair_paint' && sellingPrice === 2000,
  suppliesUsed: [],
  ...extra,
});

describe.skipIf(!emulatorTestsEnabled)('carrocería antes del ingreso: anticipo, pintura, piezas y saldo (emulador)', { timeout: 90_000 }, () => {
  let svc: ServiceModule['serviceService'];
  let ServiceOrderError: ServiceModule['ServiceOrderError'];
  let rec: RecordModule;
  let portal: PortalModule;
  let admin: AdminDb;
  let closures: string[] = [];
  const created: string[] = [];

  beforeAll(async () => {
    const mod = await import('@/lib/services/service.service');
    svc = mod.serviceService;
    ServiceOrderError = mod.ServiceOrderError;
    rec = await import('@/lib/service-record');
    portal = await import('@/app/(public)/s/actions');
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
    const { normalizeClosedDates } = await import('@/lib/workshop/config');
    closures = normalizeClosedDates((await admin.doc('workshopConfig/main').get()).get('closedDates'));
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

  /** Una ronda de las 12:00 dentro de unos días que el taller (y su configuración del emulador) sí abre. */
  function futureSlot(nth = 0): string {
    let key = shiftDayKey(mxDayKey(), 5);
    for (let found = -1; ; key = shiftDayKey(key, 1)) {
      if (isAppointmentDay(key, { closures }) && ++found === nth) return appointmentInstant(key, '12:00').toISOString();
    }
  }

  /** Cotización de carrocería por $4,000: una pieza de promoción y un reemplazo de $2,000. */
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
      serviceItems: [item('a', 'repair_paint', 2000), item('b', 'replacement', 2000)],
      totalCost: 4000,
      ...extra,
    };
    await admin.doc(`serviceRecords/${id}`).set(order);
    await admin.doc(`publicServices/pub-${id}`).set({ serviceId: id, status: order.status });
    return id;
  }

  const getMain = async (id: string) => (await admin.doc(`serviceRecords/${id}`).get()).data() ?? {};
  const getPublic = async (id: string) => (await admin.doc(`publicServices/pub-${id}`).get()).data() ?? {};
  const cashFor = async (id: string) =>
    (await admin.collection('cashDrawerTransactions').where('relatedId', '==', id).get()).docs
      .map((d) => ({ id: d.id, ...d.data() }) as Loose & { id: string })
      .sort((a, b) => a.id.localeCompare(b.id));
  const cashSummary = async (id: string) => (await cashFor(id)).map((t) => `${t.id.slice(id.length)}:${t.type}:${t.amount}:${t.origin ?? ''}`);
  const auditsFor = async (id: string, action: string) =>
    (await admin.collection('auditLogs').where('entityId', '==', id).get()).docs.map((d) => d.data()).filter((d) => d.actionType === action);
  const codeOf = (e: unknown) => (e instanceof ServiceOrderError ? e.code : String(e));

  async function saveFromEditor(id: string, change: Loose) {
    const remote = await getMain(id);
    const values = { ...rec.hydrateServiceRecord({ ...remote, id }), ...change };
    return svc.saveService({ values, base: rec.recordToPayload(remote), mode: 'explicit', actor: ACTOR });
  }

  const deposit = (
    id: string,
    requestId = `${id}-dep`,
    method: 'Efectivo' | 'Tarjeta' | 'Transferencia' = 'Efectivo',
    folio?: string,
    expectedAmount = 2000,
  ) => svc.registerServiceDeposit(id, { requestId, method, folio, expectedAmount, actor: ACTOR });

  /** El editor marca la pieza de reemplazo como recibida (campo de la partida). */
  async function receiveParts(id: string) {
    const remote = await getMain(id);
    await saveFromEditor(id, {
      serviceItems: (remote.serviceItems as Loose[]).map((it) => (it.treatment === 'replacement' ? { ...it, supplyStatus: 'recibida' } : it)),
    });
  }

  /** Anticipo, pintura pedida y recibida, y el reemplazo recibido. */
  async function readyForIntake(id: string) {
    await deposit(id);
    await svc.updatePaintSupply(id, { colorCode: 'Blanco 040', ordered: true }, ACTOR);
    await svc.updatePaintSupply(id, { received: true }, ACTOR);
    await receiveParts(id);
  }

  it('el anticipo es el 50 % del total: Autorizado, caja del día con id fijo y comisión una vez; la valoración queda guardada', async () => {
    const slot = futureSlot(0);
    const id = await seedOrder('anticipo', {
      status: 'Agendado',
      appointmentKind: 'valuation',
      appointmentDateTime: slot,
      appointmentStatus: 'Confirmada',
    });
    expect(await deposit(id, `${id}-tarjeta`, 'Tarjeta').catch(codeOf)).toBe('INVALID');

    const result = await deposit(id, `${id}-tarjeta`, 'Tarjeta', 'AUT-123');
    expect(result).toEqual({ amount: 2000, method: 'Tarjeta', alreadyRegistered: false });

    const main = await getMain(id);
    expect(main).toMatchObject({ status: 'Autorizado', depositAmount: 2000, valuationDateTime: slot, depositByUid: ACTOR.id });
    expect(main.payments).toEqual([
      expect.objectContaining({ kind: 'deposit', method: 'Tarjeta', amount: 2000, folio: 'AUT-123', requestId: `${id}-tarjeta` }),
    ]);
    for (const f of ['appointmentKind', 'appointmentDateTime', 'appointmentStatus', ...PROMISE_FIELDS]) expect(main, f).not.toHaveProperty(f);

    expect(await cashSummary(id)).toEqual(['__deposit:Entrada:2000:service', '__deposit_fee:Salida:81.2:card_fee']);
    const [cashIn] = await cashFor(id);
    expect(String(cashIn.date).slice(0, 10)).toBe(String(main.depositPaidAt).slice(0, 10));

    const pub = await getPublic(id);
    expect(pub).toMatchObject({ status: 'Autorizado', depositAmount: 2000 });
    for (const f of ['payments', 'paint', 'appointmentKind', 'appointmentDateTime', 'depositByUid', 'valuationDateTime']) expect(pub, f).not.toHaveProperty(f);
    expect(await auditsFor(id, 'Pagar')).toHaveLength(1);
  });

  it('doble clic con la misma llave cobra una vez; dos llaves a la vez dejan un solo anticipo', async () => {
    const id = await seedOrder('doble-clic');
    const [a, b] = await Promise.all([deposit(id, `${id}-k1`), deposit(id, `${id}-k1`)]);
    expect([a.alreadyRegistered, b.alreadyRegistered].sort()).toEqual([false, true]);
    expect(a.amount).toBe(2000);
    expect(b.amount).toBe(2000);
    expect((await getMain(id)).payments).toHaveLength(1);
    expect(await cashSummary(id)).toEqual(['__deposit:Entrada:2000:service']);
    expect(await auditsFor(id, 'Pagar')).toHaveLength(2);

    const other = await seedOrder('dos-llaves');
    const outcomes = await Promise.allSettled([deposit(other, `${other}-k1`), deposit(other, `${other}-k2`)]);
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.find((o): o is PromiseRejectedResult => o.status === 'rejected');
    expect(codeOf(rejected?.reason)).toBe('ALREADY_DEPOSITED');
    expect((await getMain(other)).payments).toHaveLength(1);
    expect(await cashSummary(other)).toEqual(['__deposit:Entrada:2000:service']);

    // Con la orden ya autorizada, otra apertura del diálogo tampoco cobra.
    expect(await deposit(other, `${other}-k3`).catch(codeOf)).toBe('ALREADY_DEPOSITED');
  });

  it('si el total cambió en otra sesión, el anticipo que vio el cajero no se registra', async () => {
    const id = await seedOrder('total-cambio');
    await admin.doc(`serviceRecords/${id}`).update({ totalCost: 5000 });
    expect(await deposit(id).catch(codeOf)).toBe('TOTAL_MISMATCH');
    expect((await getMain(id)).status).toBe('Cotizacion');
    expect(await cashFor(id)).toHaveLength(0);
    expect(await deposit(id, `${id}-dep`, 'Efectivo', undefined, 2500)).toMatchObject({ amount: 2500, alreadyRegistered: false });
  });

  it('el anticipo no se cobra a mecánica, sin total ni a una orden cerrada', async () => {
    const mechanical = await seedOrder('mecanica', { serviceLine: 'mechanical' });
    const empty = await seedOrder('sin-total', { totalCost: 0, serviceItems: [] });
    const delivered = await seedOrder('entregada', { status: 'Entregado' });
    expect(await deposit(mechanical).catch(codeOf)).toBe('INVALID');
    expect(await deposit(empty).catch(codeOf)).toBe('INVALID');
    expect(await deposit(delivered).catch(codeOf)).toBe('ALREADY_DELIVERED');
    for (const id of [mechanical, empty, delivered]) expect(await cashFor(id)).toHaveLength(0);
  });

  it('sin anticipo no entra a En Taller; sin pintura y piezas no se propone el ingreso; listo, se propone y el portal lo rechaza', async () => {
    const id = await seedOrder('ingreso');
    await expect(saveFromEditor(id, { status: 'En Taller' })).rejects.toBeInstanceOf(rec.ServiceStateError);
    await expect(saveFromEditor(id, { status: 'Autorizado' })).rejects.toBeInstanceOf(rec.ServiceStateError);
    expect(await svc.updatePaintSupply(id, { ordered: true }, ACTOR).catch(codeOf)).toBe('INVALID');
    expect(await svc.proposeIntake(id, { appointmentDateTime: futureSlot(1) }, ACTOR).catch(codeOf)).toBe('NOT_READY');

    await deposit(id);
    expect(await svc.proposeIntake(id, { appointmentDateTime: futureSlot(1) }, ACTOR).catch(codeOf)).toBe('NOT_READY');
    await svc.updatePaintSupply(id, { ordered: true }, ACTOR);
    await svc.updatePaintSupply(id, { received: true }, ACTOR);
    const notYet = await svc.proposeIntake(id, { appointmentDateTime: futureSlot(1) }, ACTOR).catch((e: unknown) => e);
    expect(codeOf(notYet)).toBe('NOT_READY');
    expect(String((notYet as Error).message)).toContain('pieza de reemplazo');
    expect((await getMain(id)).status).toBe('Autorizado');

    await receiveParts(id);
    expect((await getMain(id)).serviceItems).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'b', supplyStatus: 'recibida' })]));
    const slot = futureSlot(1);
    await svc.proposeIntake(id, { appointmentDateTime: slot }, ACTOR);
    const proposed = await getMain(id);
    expect(proposed).toMatchObject({ status: 'Agendado', appointmentKind: 'intake', appointmentDateTime: slot, appointmentStatus: 'Sin Confirmar' });
    for (const f of PROMISE_FIELDS) expect(proposed, f).not.toHaveProperty(f);
    expect(await getPublic(id)).toMatchObject({ status: 'Agendado', appointmentKind: 'intake', appointmentStatus: 'Sin Confirmar' });

    // El cliente no reagenda el ingreso (lo propone el taller) y sí lo puede rechazar: la orden regresa a Autorizado.
    const resched = await portal.scheduleAppointmentAction(`pub-${id}`, futureSlot(2));
    expect(resched.success).toBe(false);
    expect((await getMain(id)).appointmentDateTime).toBe(slot);
    expect(await portal.cancelAppointmentAction(`pub-${id}`)).toEqual({ success: true });
    const rejected = await getMain(id);
    expect(rejected.status).toBe('Autorizado');
    for (const f of ['appointmentKind', 'appointmentDateTime', 'appointmentStatus', ...PROMISE_FIELDS]) expect(rejected, f).not.toHaveProperty(f);
    const pub = await getPublic(id);
    expect(pub.status).toBe('Autorizado');
    for (const f of ['appointmentKind', 'appointmentDateTime', 'appointmentStatus']) expect(pub, f).not.toHaveProperty(f);
    expect(rejected.payments).toHaveLength(1);
    expect(await cashSummary(id)).toEqual(['__deposit:Entrada:2000:service']);

    // Se propone otra vez y el taller la retira.
    await svc.proposeIntake(id, { appointmentDateTime: futureSlot(3) }, ACTOR);
    await svc.withdrawIntakeProposal(id, ACTOR);
    expect((await getMain(id)).status).toBe('Autorizado');
    expect(await svc.withdrawIntakeProposal(id, ACTOR).catch(codeOf)).toBe('INVALID');
  });

  it('confirmar en el portal deja la cita de ingreso confirmada; al ingresar se fija la promesa y el saldo es total − anticipo', async () => {
    const id = await seedOrder('saldo');
    await readyForIntake(id);
    await svc.proposeIntake(id, { appointmentDateTime: futureSlot(1) }, ACTOR);
    expect(await portal.confirmAppointmentAction(`pub-${id}`)).toEqual({ success: true });
    expect(await getMain(id)).toMatchObject({ status: 'Agendado', appointmentKind: 'intake', appointmentStatus: 'Confirmada' });

    await saveFromEditor(id, { status: 'En Taller' });
    const inShop = await getMain(id);
    expect(inShop.status).toBe('En Taller');
    expect(inShop.promisedDeliveryDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(inShop.promisedBusinessDays).toBe(7);

    // Cobrar el total completo, o el saldo con anticipo de más, se rechaza; el saldo exacto entrega.
    expect(
      await svc.completeService({ serviceId: id, payments: [{ method: 'Efectivo', amount: 4000 }], actor: ACTOR }).catch(codeOf),
    ).toBe('TOTAL_MISMATCH');
    await svc.completeService({ serviceId: id, payments: [{ method: 'Efectivo', amount: 2000 }], actor: ACTOR });
    const done = await getMain(id);
    expect(done.status).toBe('Entregado');
    expect((done.payments as Loose[]).map((p) => [p.kind ?? 'saldo', p.amount])).toEqual([['deposit', 2000], ['saldo', 2000]]);
    expect(await cashSummary(id)).toEqual(['__deposit:Entrada:2000:service', '__pay_0:Entrada:2000:service']);
  });

  it('cancelar sin pintura pedida devuelve el anticipo con contra-asiento (también su comisión), con motivo y bitácora', async () => {
    const id = await seedOrder('cancela-sin-pintura');
    await deposit(id, `${id}-dep`, 'Tarjeta', 'AUT-9');
    expect(await svc.cancelService(id, { reason: ' ', actor: ACTOR, allowDelivered: false }).catch(codeOf)).toBe('INVALID');

    const result = await svc.cancelService(id, { reason: 'El cliente ya no quiso', actor: ACTOR, allowDelivered: false });
    expect(result.deposit).toEqual({ deposit: 2000, refund: true, retained: 0 });
    expect(result.reversals).toBe(2);
    const main = await getMain(id);
    expect(main).toMatchObject({ status: 'Cancelado', depositRefunded: true, cancellationReason: 'El cliente ya no quiso' });
    expect(main).not.toHaveProperty('retainedDeposit');
    expect(await cashSummary(id)).toEqual([
      '__deposit:Entrada:2000:service',
      '__deposit__rev:Salida:2000:service',
      '__deposit_fee:Salida:81.2:card_fee',
      '__deposit_fee__rev:Entrada:81.2:card_fee',
    ]);
    const audits = await auditsFor(id, 'Cancelar');
    expect(audits).toHaveLength(1);
    expect(audits[0].description).toContain('devuelto');
    expect(audits[0].description).toContain('El cliente ya no quiso');

    const again = await svc.cancelService(id, { reason: 'otra vez', actor: ACTOR, allowDelivered: false });
    expect(again.alreadyCancelled).toBe(true);
    expect(await cashFor(id)).toHaveLength(4);
  });

  it('cancelar con la pintura pedida retiene el anticipo: sin contra-asiento y con retainedDeposit', async () => {
    const id = await seedOrder('cancela-con-pintura');
    await deposit(id);
    await svc.updatePaintSupply(id, { ordered: true }, ACTOR);
    const result = await svc.cancelService(id, { reason: 'Se fue con otro taller', actor: ACTOR, allowDelivered: false });
    expect(result.deposit).toEqual({ deposit: 2000, refund: false, retained: 2000 });
    expect(result.reversals).toBe(0);
    const main = await getMain(id);
    expect(main).toMatchObject({ status: 'Cancelado', retainedDeposit: 2000, previousStatus: 'Autorizado' });
    expect(main).not.toHaveProperty('depositRefunded');
    expect(await cashSummary(id)).toEqual(['__deposit:Entrada:2000:service']);
    const audits = await auditsFor(id, 'Cancelar');
    expect(audits).toHaveLength(1);
    expect(audits[0].description).toContain('retenido');
    expect(audits[0].description).toContain('Se fue con otro taller');
  });

  it('cancelar una orden entregada anula la venta completa: revierte el saldo y también el anticipo', async () => {
    const id = await seedOrder('cancela-entregada');
    await readyForIntake(id);
    await svc.proposeIntake(id, { appointmentDateTime: futureSlot(1) }, ACTOR);
    await saveFromEditor(id, { status: 'En Taller' });
    await svc.completeService({ serviceId: id, payments: [{ method: 'Efectivo', amount: 2000 }], actor: ACTOR });

    expect(await svc.cancelService(id, { reason: 'x', actor: ACTOR, allowDelivered: false }).catch(codeOf)).toBe('NOT_DELIVERABLE');
    const result = await svc.cancelService(id, { reason: 'Garantía: se devolvió el importe total', actor: ACTOR, allowDelivered: true });
    expect(result).toMatchObject({ wasDelivered: true, reversals: 2, deposit: { deposit: 2000, refund: true, retained: 0 } });
    expect(await cashSummary(id)).toEqual([
      '__deposit:Entrada:2000:service',
      '__deposit__rev:Salida:2000:service',
      '__pay_0:Entrada:2000:service',
      '__pay_0__rev:Salida:2000:service',
    ]);
    const main = await getMain(id);
    expect(main.depositRefunded).toBe(true);
    expect(main).not.toHaveProperty('retainedDeposit');
    expect((await getPublic(id)).depositOutcome).toBe('refunded');
  });

  it('desde En Taller la orden no regresa, y la pintura solo se desmarca en Autorizado', async () => {
    const id = await seedOrder('sin-regreso');
    await readyForIntake(id);
    await svc.proposeIntake(id, { appointmentDateTime: futureSlot(1) }, ACTOR);
    expect(await svc.updatePaintSupply(id, { received: false }, ACTOR).catch(codeOf)).toBe('INVALID');
    await saveFromEditor(id, { status: 'En Taller' });
    await expect(saveFromEditor(id, { status: 'Autorizado' })).rejects.toThrow(/ya ingresó al taller/);
    await expect(saveFromEditor(id, { status: 'Cotizacion' })).rejects.toThrow(/ya ingresó al taller/);
    expect((await getMain(id)).status).toBe('En Taller');
  });
});
