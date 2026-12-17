// firestore.rules (Corte 15) contra el emulador del carril con @firebase/rules-unit-testing: cada rol (Superadministrador,
// Asesor, Técnico con y sin acento, archivado, rol fuera de la lista y anónimo) contra cada colección. Los datos se
// siembran con las reglas apagadas y con ids propios de la corrida; nunca se borra el emulador (lo comparten el seed y
// otras pruebas). Correr como dice tests/emulator/support/env.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, beforeAll, afterAll } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { EMULATOR_HOST, EMULATOR_PROJECT, emulatorTestsEnabled } from './support/env';

type Db = firebase.firestore.Firestore;
type Loose = Record<string, unknown>;

const RUN = `r15-${Date.now()}`;
const UID = {
  super: `${RUN}-super`,
  asesor: `${RUN}-asesor`,
  tecnico: `${RUN}-tecnico`,
  tecnicoAcento: `${RUN}-tecnico-acento`,
  archivado: `${RUN}-archivado`,
  cajero: `${RUN}-cajero`,
};
const ID = (name: string) => `${RUN}-${name}`;
const DAY_MS = 86_400_000;
const nowIso = () => new Date().toISOString();
// Día de CDMX (UTC−6 fijo) con desfase en días, como `mxDayKey` de la app.
const mxDayKey = (offsetDays: number) => new Date(Date.now() - 6 * 3_600_000 + offsetDays * DAY_MS).toISOString().slice(0, 10);
// Un día pasado al azar: el emulador es compartido y un corte por día no se puede volver a crear.
const pastDayKey = () =>
  `${1000 + Math.floor(Math.random() * 900)}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;
const deleteField = () => firebase.firestore.FieldValue.delete();

const ORDER: Loose = {
  status: 'En Taller',
  serviceLine: 'bodywork',
  folio: 'RNR-90001',
  vehicleId: 'v-1',
  serviceDate: '2026-12-10T18:00:00.000Z',
  serviceItems: [{ name: 'Puerta', price: 2000 }],
  totalCost: 2000,
  notes: 'nota',
};

describe.skipIf(!emulatorTestsEnabled)('firestore.rules por rol (emulador, Corte 15)', { timeout: 120_000 }, () => {
  let env: RulesTestEnvironment;
  const as = (uid: string): Db => env.authenticatedContext(uid).firestore();
  const anon = (): Db => env.unauthenticatedContext().firestore();
  const seed = (docs: Record<string, Loose>) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await Promise.all(Object.entries(docs).map(([p, data]) => db.doc(p).set(data)));
    });

  beforeAll(async () => {
    const [host, port] = EMULATOR_HOST.split(':');
    env = await initializeTestEnvironment({
      projectId: EMULATOR_PROJECT,
      firestore: { host, port: Number(port), rules: readFileSync(path.resolve('firestore.rules'), 'utf8') },
    });
    await seed({
      [`users/${UID.super}`]: { name: 'Super', role: 'Superadministrador' },
      [`users/${UID.asesor}`]: { name: 'Asesor', role: 'Asesor' },
      [`users/${UID.tecnico}`]: { name: 'Técnico prod', role: 'Tecnico' },
      [`users/${UID.tecnicoAcento}`]: { name: 'Técnico', role: 'Técnico' },
      [`users/${UID.archivado}`]: { name: 'Archivado', role: 'Asesor', isArchived: true },
      [`users/${UID.cajero}`]: { name: 'Cajero legado', role: 'Cajero' },
      [`users/${UID.asesor}/private/hr`]: { monthlySalary: 9000, commissionRate: 5, updatedByUid: 'claudio', updatedByName: 'Cambios de Claudio' },
      [`users/${UID.tecnico}/private/hr`]: { monthlySalary: 8000, commissionRate: 10, updatedByUid: 'claudio', updatedByName: 'Cambios de Claudio' },
      [`users/${UID.archivado}/private/hr`]: { monthlySalary: 7000, commissionRate: 3, updatedByUid: 'claudio', updatedByName: 'Cambios de Claudio' },
      [`serviceRecords/${ID('abierta')}`]: ORDER,
      [`serviceRecords/${ID('abierta-2')}`]: ORDER,
      [`serviceRecords/${ID('firmada-otro')}`]: { ...ORDER, lastTechnicianUpdateByUid: 'otro-tecnico' },
      [`serviceRecords/${ID('entregada')}`]: { ...ORDER, status: 'Entregado', deliveryDateTime: nowIso() },
      [`serviceRecords/${ID('entregada-2')}`]: { ...ORDER, status: 'Entregado', deliveryDateTime: nowIso() },
      [`serviceRecords/${ID('cancelada')}`]: { ...ORDER, status: 'Cancelado' },
      [`serviceRecords/${ID('facturada')}`]: { ...ORDER, status: 'Entregado', invoiceId: 'inv-1', invoiceStatus: 'valid' },
      [`serviceRecords/${ID('intento')}`]: { ...ORDER, status: 'Entregado', invoicingAttemptKey: 'k-1' },
      [`serviceRecords/${ID('cotizacion')}`]: { ...ORDER, status: 'Cotizacion', folio: null },
      [`serviceRecords/${ID('autorizada')}`]: { ...ORDER, status: 'Autorizado', depositAmount: 1000, depositPaidAt: nowIso() },
      [`publicServices/${ID('copia')}`]: { status: 'En Taller', folio: 'RNR-90001', isPublic: true, customerPhone: '6180000000' },
      [`sales/${ID('hoy')}`]: { status: 'Completado', saleDate: nowIso(), totalAmount: 100, registeredById: UID.super },
      [`sales/${ID('hoy-2')}`]: { status: 'Completado', saleDate: nowIso(), totalAmount: 100, registeredById: UID.super },
      [`sales/${ID('ts-hoy')}`]: { status: 'Completado', saleDate: firebase.firestore.Timestamp.now(), totalAmount: 100, registeredById: UID.super },
      [`sales/${ID('vieja')}`]: { status: 'Completado', saleDate: new Date(Date.now() - 3 * DAY_MS).toISOString(), totalAmount: 100 },
      [`sales/${ID('vieja-2')}`]: { status: 'Completado', saleDate: new Date(Date.now() - 3 * DAY_MS).toISOString(), totalAmount: 100 },
      [`sales/${ID('facturada')}`]: { status: 'Completado', saleDate: nowIso(), totalAmount: 100, invoiceId: 'inv-2', invoiceStatus: 'valid' },
      [`sales/${ID('credito')}`]: { status: 'Completado', saleDate: nowIso(), totalAmount: 300, creditAmount: 300, creditPaid: 0, creditPayments: [], creditStatus: 'Pendiente' },
      [`cashDrawerTransactions/${ID('mov')}`]: { type: 'Entrada', amount: 100, userId: UID.super, date: nowIso() },
      [`dailyCuts/${ID('cerrado')}`]: { date: '2026-12-01', status: 'closed', closedBy: UID.super, history: [] },
      [`dailyCuts/${ID('reabierto')}`]: { date: '2026-12-02', status: 'reopened', closedBy: UID.super, income: 100, expenses: 20, netBalance: 80, transactionCount: 3, history: [] },
      [`quoteRequests/${ID('sol')}`]: { status: 'nueva', statusLog: [], customerName: 'X' },
      [`vehicles/${ID('veh')}`]: { licensePlate: 'ABC123' },
      [`appointments/${ID('cita')}`]: { status: 'Pendiente' },
      [`suppliers/${ID('prov')}`]: { name: 'Proveedor' },
      [`purchases/${ID('compra')}`]: { status: 'Completado', invoiceTotal: 100, createdBy: { userId: UID.super, userName: 'Super' } },
      [`purchases/${ID('compra-cancelada')}`]: { status: 'Cancelado', invoiceTotal: 100, createdBy: { userId: UID.super, userName: 'Super' }, voidedByUid: UID.super, voidReason: 'x' },
      [`payableAccounts/${ID('cxp')}`]: { status: 'Pendiente', totalAmount: 100, paidAmount: 0, payments: [] },
      [`inventoryItems/${ID('item')}`]: { name: 'Pintura', stock: 3 },
      [`system/dashboard_stats`]: { updatedAt: nowIso() },
      [`settings/workshopContact`]: { contactPersonName: 'Contacto' },
      [`settings/billing`]: { apiKey: 'sk_test_x' },
      [`settings/whatsapp-agent`]: { token: 'x' },
      [`workAreas/${ID('area')}`]: { name: 'Área' },
      [`masterCatalogData/${ID('marca')}`]: { name: 'NISSAN' },
      [`fixedExpenses/${ID('gasto')}`]: { amount: 1 },
      [`systemStats/${ID('stats')}`]: { n: 1 },
      [`inventory/${ID('inv')}`]: { n: 1 },
      [`cfdiInvoices/${ID('cfdi')}`]: { n: 1 },
      [`rateLimits/${ID('rl')}`]: { n: 1 },
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  describe('usuarios y RR. HH. (D26, AUTH-V02, AUTH-V03, SHARED-V05)', () => {
    it('un archivado lee su propio doc y nada más', async () => {
      const db = as(UID.archivado);
      await assertSucceeds(db.doc(`users/${UID.archivado}`).get());
      await assertFails(db.doc(`users/${UID.super}`).get());
      await assertFails(db.doc(`serviceRecords/${ID('abierta')}`).get());
      // Su sueldo ya no: el hr propio exige estar activo.
      await assertFails(db.doc(`users/${UID.archivado}/private/hr`).get());
    });

    it('nadie crea su propio doc de usuario (ni con un rol cualquiera); el alta es del Superadministrador', async () => {
      const nuevo = ID('nuevo-sin-doc');
      await assertFails(as(nuevo).doc(`users/${nuevo}`).set({ name: 'Nuevo', role: 'Técnico' }));
      await assertFails(as(nuevo).doc(`users/${nuevo}`).set({ name: 'Nuevo', role: 'Superadministrador' }));
      await assertFails(as(UID.asesor).doc(`users/${ID('otro-nuevo')}`).set({ name: 'Otro', role: 'Asesor' }));
      await assertSucceeds(as(UID.super).doc(`users/${ID('alta')}`).set({ name: 'Alta', role: 'Asesor' }));
    });

    it('el Técnico lee el directorio y su propio sueldo, pero no el de otros', async () => {
      for (const uid of [UID.tecnico, UID.tecnicoAcento]) {
        const db = as(uid);
        await assertSucceeds(db.doc(`users/${UID.asesor}`).get());
        await assertFails(db.doc(`users/${UID.asesor}/private/hr`).get());
      }
      await assertSucceeds(as(UID.tecnico).doc(`users/${UID.tecnico}/private/hr`).get());
    });

    it('el staff lee sueldos; solo el Superadministrador los escribe, con forma válida y firmados', async () => {
      await assertSucceeds(as(UID.asesor).doc(`users/${UID.tecnico}/private/hr`).get());
      const valid = { monthlySalary: 9500, commissionRate: 5, updatedAt: nowIso(), updatedByName: 'Asesor' };
      await assertFails(as(UID.asesor).doc(`users/${UID.asesor}/private/hr`).set({ ...valid, updatedByUid: UID.asesor }));
      const sup = as(UID.super);
      await assertSucceeds(sup.doc(`users/${UID.asesor}/private/hr`).set({ ...valid, updatedByUid: UID.super }));
      await assertFails(sup.doc(`users/${UID.asesor}/private/hr`).set({ ...valid, updatedByUid: UID.super, bonus: 1 }));
      await assertFails(sup.doc(`users/${UID.asesor}/private/hr`).set({ ...valid, updatedByUid: UID.super, commissionRate: 150 }));
      await assertFails(sup.doc(`users/${UID.asesor}/private/hr`).set({ ...valid, updatedByUid: UID.super, monthlySalary: -1 }));
      await assertFails(sup.doc(`users/${UID.asesor}/private/hr`).set({ ...valid, updatedByUid: 'otro' }));
      await assertFails(sup.doc(`users/${UID.asesor}/private/otro`).set({ ...valid, updatedByUid: UID.super }));
    });

    it('nadie se auto-promueve ni se pone sueldo; sí edita su teléfono', async () => {
      const db = as(UID.tecnico);
      await assertFails(db.doc(`users/${UID.tecnico}`).update({ role: 'Superadministrador' }));
      await assertFails(db.doc(`users/${UID.tecnico}`).update({ monthlySalary: 99999 }));
      await assertFails(db.doc(`users/${UID.tecnico}`).update({ isArchived: false, hireDate: '2020-01-01' }));
      await assertFails(db.doc(`users/${UID.tecnico}`).update({ name: 'Sara Superadmin' }));
      await assertFails(db.doc(`users/${UID.tecnico}`).update({ roleClass: 'staff' }));
      await assertSucceeds(db.doc(`users/${UID.tecnico}`).update({ phone: '6180000001' }));
      await assertFails(as(UID.asesor).doc(`users/${UID.tecnico}`).update({ phone: '1' }));
      await assertFails(as(UID.asesor).doc(`appRoles/${ID('rol')}`).set({ name: 'Asesor', permissions: [] }));
    });

    it('un rol fuera de los tres fijos no lee nada de la operación (C1V-RULES-TEC-01)', async () => {
      const db = as(UID.cajero);
      await assertFails(db.doc(`serviceRecords/${ID('abierta')}`).get());
      await assertFails(db.doc(`sales/${ID('hoy')}`).get());
      await assertFails(db.doc(`cashDrawerTransactions/${ID('mov')}`).get());
      await assertFails(db.doc(`users/${UID.asesor}`).get());
      await assertFails(db.collection('users').limit(1).get());
      await assertSucceeds(db.doc(`users/${UID.cajero}`).get());
    });
  });

  describe('órdenes: Técnico con lista blanca y estados finales (SEC-V03, SRV-17, acta 021)', () => {
    it('el Técnico no cierra órdenes', async () => {
      for (const uid of [UID.tecnico, UID.tecnicoAcento]) {
        const db = as(uid);
        for (const status of ['Entregado', 'Cancelado']) {
          await assertFails(db.doc(`serviceRecords/${ID('abierta')}`).update({ status, lastTechnicianUpdateByUid: uid }));
        }
      }
    });

    it('el Técnico no reabre ni toca una orden entregada o cancelada', async () => {
      const db = as(UID.tecnico);
      await assertFails(db.doc(`serviceRecords/${ID('entregada')}`).update({ status: 'En Taller' }));
      await assertFails(db.doc(`serviceRecords/${ID('cancelada')}`).update({ status: 'En Taller' }));
      await assertFails(db.doc(`serviceRecords/${ID('entregada')}`).update({ notes: 'x', lastTechnicianUpdateByUid: UID.tecnico }));
    });

    it('el Técnico solo escribe campos operativos de una orden abierta, firmados por él', async () => {
      const db = as(UID.tecnico);
      await assertSucceeds(db.doc(`serviceRecords/${ID('abierta')}`).update({ notes: 'lijado', subStatus: 'Pintura', lastTechnicianUpdateByUid: UID.tecnico }));
      await assertFails(db.doc(`serviceRecords/${ID('firmada-otro')}`).update({ notes: 'sin firma' }));
      await assertFails(db.doc(`serviceRecords/${ID('abierta')}`).update({ notes: 'ajena', lastTechnicianUpdateByUid: UID.asesor }));
    });

    it('el Técnico no escribe estado, dinero, anticipo, pintura, citas, promesa, etapa ni folio', async () => {
      const db = as(UID.tecnico);
      await assertFails(db.doc(`serviceRecords/${ID('abierta')}`).update({ status: 'Autorizado', lastTechnicianUpdateByUid: UID.tecnico }));
      const forbidden: Loose[] = [
        { status: 'Agendado' },
        { depositAmount: 1 },
        { depositPaidAt: nowIso() },
        { depositByUid: UID.tecnico },
        { retainedDeposit: 500 },
        { depositRefunded: true },
        { paint: { ordered: true } },
        { appointmentKind: 'ingreso' },
        { valuationDateTime: nowIso() },
        { intakeProposedAt: nowIso() },
        { payments: [{ method: 'Efectivo', amount: 1000, kind: 'deposit' }] },
        { serviceItems: [] },
        { totalCost: 1 },
        { promisedDeliveryDate: nowIso() },
        { promiseLog: [] },
        { stageLog: [] },
        { bodyworkStage: 'pintura' },
        { folio: 'RNR-1' },
        { deliveryDateTime: nowIso() },
        { stockDiscounted: {} },
        { cardCommission: 0 },
        { cancellationReason: 'x' },
        { paymentMethod: 'Efectivo' },
        { invoicingLockAt: nowIso() },
        { technicianId: UID.tecnico },
      ];
      for (const patch of forbidden) {
        await assertFails(db.doc(`serviceRecords/${ID('abierta')}`).update({ ...patch, lastTechnicianUpdateByUid: UID.tecnico }));
        await assertFails(db.doc(`serviceRecords/${ID('autorizada')}`).update({ ...patch, lastTechnicianUpdateByUid: UID.tecnico }));
      }
    });

    it('el Técnico no crea ni borra órdenes, ni escribe la copia pública', async () => {
      const db = as(UID.tecnico);
      await assertFails(db.doc(`serviceRecords/${ID('tec-nueva')}`).set({ ...ORDER, status: 'Cotizacion' }));
      await assertFails(db.doc(`serviceRecords/${ID('abierta')}`).delete());
      await assertFails(db.doc(`publicServices/${ID('copia')}`).set({ status: 'Entregado' }, { merge: true }));
    });

    it('el Asesor no reabre una orden final; solo cancela una entregada', async () => {
      const db = as(UID.asesor);
      await assertFails(db.doc(`serviceRecords/${ID('cancelada')}`).update({ status: 'En Taller' }));
      await assertFails(db.doc(`serviceRecords/${ID('entregada')}`).update({ status: 'En Taller' }));
      await assertFails(db.doc(`serviceRecords/${ID('entregada-2')}`).update({ status: 'Cancelado', cancellationReason: 'x', cancelledByUid: UID.super }));
      await assertFails(db.doc(`serviceRecords/${ID('entregada-2')}`).update({ status: 'Cancelado', cancellationReason: '', cancelledByUid: UID.asesor }));
      await assertFails(db.doc(`serviceRecords/${ID('abierta-2')}`).update({ status: 'Cancelado' }));
      await assertSucceeds(db.doc(`serviceRecords/${ID('entregada-2')}`).update({ status: 'Cancelado', cancellationReason: 'x', cancelledByUid: UID.asesor }));
      await assertSucceeds(db.doc(`serviceRecords/${ID('abierta-2')}`).update({ status: 'Autorizado', depositAmount: 1000 }));
    });

    it('el Asesor no cambia un folio ya asignado; el Superadministrador sí', async () => {
      await assertFails(as(UID.asesor).doc(`serviceRecords/${ID('abierta')}`).update({ folio: 'RNR-00001' }));
      await assertSucceeds(as(UID.asesor).doc(`serviceRecords/${ID('cotizacion')}`).update({ folio: 'RNR-90002' }));
      await assertSucceeds(as(UID.super).doc(`serviceRecords/${ID('abierta')}`).update({ folio: 'RNR-90009' }));
    });

    it('nadie escribe campos de CFDI desde el cliente (los pone el servidor)', async () => {
      await assertFails(as(UID.asesor).doc(`serviceRecords/${ID('abierta')}`).update({ invoiceId: 'falso' }));
      await assertFails(as(UID.super).doc(`serviceRecords/${ID('abierta')}`).update({ invoiceUrl: 'https://x' }));
      await assertFails(as(UID.super).doc(`serviceRecords/${ID('abierta')}`).update({ billingData: { rfc: 'XAXX010101000' } }));
      await assertFails(as(UID.asesor).doc(`serviceRecords/${ID('nueva-cfdi')}`).set({ ...ORDER, status: 'Cotizacion', billingData: {} }));
      await assertFails(as(UID.super).doc(`serviceRecords/${ID('facturada')}`).update({ invoiceStatus: 'canceled' }));
    });

    it('con CFDI vigente o intento abierto la orden no cambia dinero ni estado, y no se borra', async () => {
      const db = as(UID.asesor);
      for (const id of [ID('facturada'), ID('intento')]) {
        await assertFails(db.doc(`serviceRecords/${id}`).update({ status: 'Cancelado', cancellationReason: 'x' }));
        await assertFails(db.doc(`serviceRecords/${id}`).update({ payments: [] }));
        await assertFails(db.doc(`serviceRecords/${id}`).update({ serviceItems: [] }));
        await assertSucceeds(db.doc(`serviceRecords/${id}`).update({ notes: 'llamar al cliente' }));
        await assertFails(as(UID.super).doc(`serviceRecords/${id}`).delete());
      }
    });

    it('el Asesor crea órdenes abiertas pero no cerradas, y no borra; el Superadministrador sí borra', async () => {
      const db = as(UID.asesor);
      await assertSucceeds(db.doc(`serviceRecords/${ID('nueva')}`).set({ ...ORDER, status: 'Cotizacion', folio: null }));
      await assertFails(db.doc(`serviceRecords/${ID('nueva-cerrada')}`).set({ ...ORDER, status: 'Entregado' }));
      await assertFails(db.doc(`serviceRecords/${ID('nueva')}`).delete());
      await assertSucceeds(as(UID.super).doc(`serviceRecords/${ID('nueva')}`).delete());
    });
  });

  describe('portal y anónimos', () => {
    it('un anónimo hace get de publicServices pero no list, y no escribe', async () => {
      const db = anon();
      await assertSucceeds(db.doc(`publicServices/${ID('copia')}`).get());
      await assertFails(db.collection('publicServices').limit(1).get());
      await assertFails(db.doc(`publicServices/${ID('copia')}`).update({ depositAmount: 0 }));
      await assertFails(db.doc(`publicServices/${ID('copia')}`).update({ customerSignatureDelivery: 'data:image/png;base64,x' }));
    });

    it('un anónimo no lee ni escribe órdenes, ventas, usuarios ni configuración privada', async () => {
      const db = anon();
      await assertFails(db.doc(`serviceRecords/${ID('abierta')}`).get());
      await assertFails(db.doc(`serviceRecords/${ID('autorizada')}`).update({ depositAmount: 0, paint: {}, appointmentKind: 'ingreso' }));
      await assertFails(db.doc(`sales/${ID('hoy')}`).get());
      await assertFails(db.doc(`users/${UID.super}`).get());
      await assertFails(db.doc('settings/workshopContact').get());
      await assertSucceeds(db.doc('workshopConfig/main').get());
    });

    it('el staff escribe en la copia solo la lista blanca; borrar sobrantes sí se puede', async () => {
      const db = as(UID.asesor);
      await assertSucceeds(db.collection('publicServices').where('isPublic', '==', true).limit(1).get());
      await assertSucceeds(db.doc(`publicServices/${ID('copia')}`).set({ status: 'Entregado', updatedAt: nowIso() }, { merge: true }));
      await assertFails(db.doc(`publicServices/${ID('copia')}`).set({ notes: 'interna' }, { merge: true }));
      await assertFails(db.doc(`publicServices/${ID('copia')}`).set({ customerPhone: '6181111111' }, { merge: true }));
      await assertSucceeds(db.doc(`publicServices/${ID('copia')}`).update({ customerPhone: deleteField() }));
      await assertFails(db.doc(`publicServices/${ID('copia-nueva')}`).set({ status: 'En Taller', payments: [] }));
      await assertSucceeds(db.doc(`publicServices/${ID('copia-nueva')}`).set({ status: 'En Taller', isPublic: true, serviceId: 'x' }));
      await assertFails(db.doc(`publicServices/${ID('copia-nueva')}`).delete());
    });

    it('quoteRequests es solo del staff', async () => {
      await assertFails(anon().doc(`quoteRequests/${ID('sol')}`).get());
      await assertFails(as(UID.tecnico).doc(`quoteRequests/${ID('sol')}`).get());
      await assertFails(as(UID.tecnico).collection('quoteRequests').limit(1).get());
      await assertSucceeds(as(UID.asesor).doc(`quoteRequests/${ID('sol')}`).get());
      await assertFails(as(UID.asesor).doc(`quoteRequests/${ID('sol-nueva')}`).set({ status: 'nueva' }));
    });
  });

  describe('caja, cortes y finanzas (FIN-16, FIN-22, SEC-V04, D25)', () => {
    it('el Técnico no lee finanzas, sueldos ni el tablero', async () => {
      const db = as(UID.tecnico);
      for (const p of [`cashDrawerTransactions/${ID('mov')}`, `sales/${ID('hoy')}`, `dailyCuts/${ID('cerrado')}`, `purchases/${ID('compra')}`, `suppliers/${ID('prov')}`, 'system/dashboard_stats', `users/${UID.asesor}/private/hr`]) {
        await assertFails(db.doc(p).get());
      }
    });

    it('un movimiento de caja lo da de alta quien lo firma; corregir o borrar es del Superadministrador', async () => {
      const db = as(UID.asesor);
      const mov = { type: 'Entrada', amount: 50, date: nowIso(), concept: 'Prueba', paymentMethod: 'Efectivo' };
      await assertSucceeds(db.doc(`cashDrawerTransactions/${ID('svc__deposit')}`).set({ ...mov, userId: UID.asesor }));
      await assertFails(db.doc(`cashDrawerTransactions/${ID('ajeno')}`).set({ ...mov, userId: UID.super }));
      await assertFails(db.doc(`cashDrawerTransactions/${ID('negativo')}`).set({ ...mov, userId: UID.asesor, amount: -50 }));
      await assertFails(db.doc(`cashDrawerTransactions/${ID('tipo')}`).set({ ...mov, userId: UID.asesor, type: 'Ajuste' }));
      await assertFails(db.doc(`cashDrawerTransactions/${ID('enorme')}`).set({ ...mov, userId: UID.asesor, amount: 1e8 }));
      await assertFails(db.doc(`cashDrawerTransactions/${ID('mov')}`).update({ amount: 1 }));
      await assertFails(db.doc(`cashDrawerTransactions/${ID('mov')}`).delete());
      await assertFails(db.doc(`cashDrawerTransactions/${ID('svc__deposit')}`).set({ ...mov, userId: UID.asesor, amount: 1 }));
      await assertFails(as(UID.tecnico).doc(`cashDrawerTransactions/${ID('tec')}`).set({ ...mov, userId: UID.tecnico }));
      await assertSucceeds(as(UID.super).doc(`cashDrawerTransactions/${ID('mov')}`).delete());
    });

    it('el Asesor cierra un corte firmado, no lo reabre ni lo borra; reabrir es del Superadministrador', async () => {
      const db = as(UID.asesor);
      const cut = { status: 'closed', income: 0, expenses: 0, history: [] };
      await assertSucceeds(db.doc(`dailyCuts/${pastDayKey()}`).set({ ...cut, closedBy: UID.asesor }));
      await assertFails(db.doc(`dailyCuts/${pastDayKey()}`).set({ ...cut, closedBy: UID.super }));
      await assertFails(db.doc(`dailyCuts/${ID('no-es-dia')}`).set({ ...cut, closedBy: UID.asesor }));
      await assertFails(db.doc(`dailyCuts/${mxDayKey(1)}`).set({ ...cut, closedBy: UID.asesor }));
      await assertFails(db.doc('dailyCuts/2999-01-01').set({ ...cut, closedBy: UID.asesor }));
      // Hoy (CDMX) sí se cierra; solo se prueba si el emulador no trae ya el corte de hoy, y se limpia lo escrito.
      const today = mxDayKey(0);
      let todayTaken = true;
      await env.withSecurityRulesDisabled(async (ctx) => {
        todayTaken = (await ctx.firestore().doc(`dailyCuts/${today}`).get()).exists;
      });
      if (!todayTaken) {
        await assertSucceeds(db.doc(`dailyCuts/${today}`).set({ ...cut, closedBy: UID.asesor }));
        await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`dailyCuts/${today}`).delete());
      }
      await assertFails(db.doc(`dailyCuts/${ID('cerrado')}`).delete());
      await assertFails(db.doc(`dailyCuts/${ID('cerrado')}`).update({ status: 'reopened' }));
      await assertFails(db.doc(`dailyCuts/${ID('cerrado')}`).update({ income: 999 }));
      await assertSucceeds(as(UID.super).doc(`dailyCuts/${ID('cerrado')}`).update({ status: 'reopened', reopenedBy: UID.super, reopenReason: 'x' }));
    });

    it('un corte reabierto se vuelve a cerrar guardando el cierre anterior', async () => {
      const db = as(UID.asesor);
      const reclose = { date: '2026-12-02', status: 'closed', closedBy: UID.asesor };
      const previous = { income: 100, expenses: 20, netBalance: 80, transactionCount: 3, closedByName: 'Super' };
      await assertFails(db.doc(`dailyCuts/${ID('reabierto')}`).set({ ...reclose, history: [] }));
      await assertFails(db.doc(`dailyCuts/${ID('reabierto')}`).set({ ...reclose, closedBy: UID.super, history: [previous] }));
      await assertFails(db.doc(`dailyCuts/${ID('reabierto')}`).set({ ...reclose, history: [{ ...previous, income: 0, netBalance: -20 }] }));
      await assertSucceeds(db.doc(`dailyCuts/${ID('reabierto')}`).set({ ...reclose, history: [previous] }));
    });

    it('gastos fijos, saldos de caja (sin regla) y el tablero: lectura del staff, escritura del Superadministrador o de nadie', async () => {
      await assertSucceeds(as(UID.asesor).doc('system/dashboard_stats').get());
      await assertFails(as(UID.super).doc('system/dashboard_stats').set({ x: 1 }));
      await assertFails(as(UID.asesor).doc(`fixedMonthlyExpenses/${ID('gasto')}`).set({ amount: 1 }));
      await assertFails(as(UID.super).doc('cashDrawerState/initialBalance').set({ balance: 1 }));
      await assertFails(as(UID.super).doc('cashDrawerState/initialBalance').get());
      await assertFails(as(UID.super).doc(`monthlyBalances/${ID('mes')}`).set({ x: 1 }));
      await assertFails(as(UID.asesor).doc(`monthlyBalances/${ID('mes')}`).get());
    });
  });

  describe('ventas del punto de venta (D19, D25, acta 014)', () => {
    const cancel = (by: string) => ({ status: 'Cancelado', cancellationReason: 'Cliente se arrepintió', cancellationTimestamp: nowIso(), cancelledByUid: by, cancelledByName: 'x', cancellationReversals: 1, updatedAt: nowIso() });

    it('el Asesor cancela con motivo solo las ventas de hoy (día de CDMX); el Superadministrador cualquiera', async () => {
      const db = as(UID.asesor);
      await assertSucceeds(db.doc(`sales/${ID('hoy')}`).update(cancel(UID.asesor)));
      await assertSucceeds(db.doc(`sales/${ID('ts-hoy')}`).update(cancel(UID.asesor)));
      await assertFails(db.doc(`sales/${ID('vieja')}`).update(cancel(UID.asesor)));
      await assertFails(db.doc(`sales/${ID('hoy-2')}`).update({ ...cancel(UID.asesor), cancellationReason: '' }));
      await assertFails(db.doc(`sales/${ID('hoy-2')}`).update(cancel(UID.super)));
      await assertFails(db.doc(`sales/${ID('hoy-2')}`).update({ ...cancel(UID.asesor), totalAmount: 0 }));
      await assertSucceeds(as(UID.super).doc(`sales/${ID('vieja-2')}`).update(cancel(UID.super)));
    });

    it('una venta con CFDI vigente no se cancela ni se borra, ni por el Superadministrador', async () => {
      await assertFails(as(UID.asesor).doc(`sales/${ID('facturada')}`).update(cancel(UID.asesor)));
      await assertFails(as(UID.super).doc(`sales/${ID('facturada')}`).update(cancel(UID.super)));
      await assertFails(as(UID.super).doc(`sales/${ID('facturada')}`).delete());
      await assertFails(as(UID.super).doc(`sales/${ID('hoy-2')}`).update({ billingData: { rfc: 'X' }, invoiceUrl: 'https://x' }));
    });

    it('un abono agrega una entrada firmada, positiva, que sube creditPaid lo mismo y entra a caja (sale.service)', async () => {
      const db = as(UID.asesor);
      const saleId = ID('credito');
      const cashId = `${saleId}__abono_0`;
      type Abono = { amount: number; by?: string; paid?: number; entryId?: string; cash?: number | null; extra?: Loose };
      const abono = ({ amount, by = UID.asesor, paid = amount, entryId = cashId, cash = amount, extra = {} }: Abono) => {
        const batch = db.batch();
        batch.update(db.doc(`sales/${saleId}`), {
          creditPayments: [{ id: entryId, requestId: 'r1', amount, method: 'Efectivo', date: nowIso(), userId: by }],
          creditPaid: paid,
          creditStatus: paid >= 300 ? 'Pagado' : 'Parcial',
          lastCreditPaymentAt: nowIso(),
          updatedAt: nowIso(),
          ...extra,
        });
        if (cash !== null) {
          batch.set(db.doc(`cashDrawerTransactions/${cashId}`), { type: 'Entrada', amount: cash, userId: UID.asesor, date: nowIso(), relatedId: saleId });
        }
        return batch.commit();
      };
      await assertFails(abono({ amount: 301 }));
      await assertFails(abono({ amount: 100, by: UID.super }));
      await assertFails(abono({ amount: 100, extra: { totalAmount: 200 } }));
      await assertFails(abono({ amount: 100, cash: null }));
      await assertFails(abono({ amount: 100, cash: 50 }));
      await assertFails(abono({ amount: 100, paid: 300 }));
      await assertFails(abono({ amount: 300, paid: 0 }));
      await assertFails(abono({ amount: -100, paid: -100, cash: 0 }));
      await assertFails(abono({ amount: 100, entryId: 'otro' }));
      await assertSucceeds(abono({ amount: 100 }));
    });

    it('una venta nueva la firma quien la registra, nace completada y el Asesor no la borra', async () => {
      const db = as(UID.asesor);
      const sale = { saleDate: nowIso(), items: [], totalAmount: 50, payments: [], status: 'Completado' };
      await assertSucceeds(db.doc(`sales/${ID('nueva')}`).set({ ...sale, registeredById: UID.asesor }));
      await assertFails(db.doc(`sales/${ID('nueva-ajena')}`).set({ ...sale, registeredById: UID.super }));
      await assertFails(db.doc(`sales/${ID('nueva-cancelada')}`).set({ ...sale, registeredById: UID.asesor, status: 'Cancelado' }));
      await assertFails(db.doc(`sales/${ID('nueva')}`).delete());
      await assertFails(as(UID.tecnico).doc(`sales/${ID('nueva-tec')}`).set({ ...sale, registeredById: UID.tecnico }));
    });
  });

  describe('borrado solo del Superadministrador (CAT-35, SEC-V04)', () => {
    it('el Asesor no borra vehículos, citas, proveedores, compras ni artículos', async () => {
      const db = as(UID.asesor);
      for (const p of [`vehicles/${ID('veh')}`, `appointments/${ID('cita')}`, `suppliers/${ID('prov')}`, `purchases/${ID('compra')}`, `inventoryItems/${ID('item')}`]) {
        await assertFails(db.doc(p).delete());
      }
      await assertSucceeds(db.doc(`vehicles/${ID('veh')}`).update({ color: 'Rojo' }));
      await assertSucceeds(as(UID.super).doc(`vehicles/${ID('veh')}`).delete());
    });

    it('una compra cancelada no la revive el Asesor', async () => {
      await assertFails(as(UID.asesor).doc(`purchases/${ID('compra-cancelada')}`).update({ status: 'Completado' }));
      await assertSucceeds(as(UID.asesor).doc(`purchases/${ID('compra-cancelada')}`).update({ note: 'x' }));
    });
  });

  describe('autoría firmada en inventario, compras, cuentas por pagar y órdenes (SHARED-10)', () => {
    it('inventoryMovements solo se crea firmado por quien escribe', async () => {
      const db = as(UID.asesor);
      await assertFails(db.doc(`inventoryMovements/${ID('mov-ajeno')}`).set({ itemId: 'x', type: 'adjustment', quantityChanged: 1, userId: UID.super }));
      await assertFails(db.doc(`inventoryMovements/${ID('mov-sin-uid')}`).set({ itemId: 'x', type: 'adjustment', quantityChanged: 1 }));
      await assertSucceeds(db.doc(`inventoryMovements/${ID('mov-propio')}`).set({ itemId: 'x', type: 'adjustment', quantityChanged: 1, userId: UID.asesor }));
    });

    it('purchases exige firma propia en alta, edición con updatedBy y anulación, y protege createdBy', async () => {
      const db = as(UID.asesor);
      await assertFails(db.doc(`purchases/${ID('c-ajena')}`).set({ status: 'Completado', invoiceTotal: 50, createdBy: { userId: UID.super } }));
      await assertFails(db.doc(`purchases/${ID('c-cancel')}`).set({ status: 'Cancelado', invoiceTotal: 50, createdBy: { userId: UID.asesor } }));
      await assertSucceeds(db.doc(`purchases/${ID('c-propia')}`).set({ status: 'Completado', invoiceTotal: 50, createdBy: { userId: UID.asesor } }));
      await assertFails(db.doc(`purchases/${ID('c-propia')}`).update({ createdBy: { userId: UID.super } }));
      await assertFails(db.doc(`purchases/${ID('c-propia')}`).update({ updatedBy: { userId: UID.super }, note: 'x' }));
      await assertSucceeds(db.doc(`purchases/${ID('c-propia')}`).update({ updatedBy: { userId: UID.asesor }, note: 'x' }));
      await assertFails(db.doc(`purchases/${ID('c-propia')}`).update({ status: 'Cancelado', voidedByUid: UID.super, voidReason: 'error' }));
      await assertFails(db.doc(`purchases/${ID('c-propia')}`).update({ status: 'Cancelado', voidedByUid: UID.asesor, voidReason: '' }));
      await assertSucceeds(db.doc(`purchases/${ID('c-propia')}`).update({ status: 'Cancelado', voidedByUid: UID.asesor, voidReason: 'Duplicada' }));
      await assertFails(db.doc(`purchases/${ID('c-propia')}`).update({ voidedByUid: deleteField() }));
    });

    it('payableAccounts nace sin pagos y solo anexa pagos firmados por quien paga', async () => {
      const db = as(UID.asesor);
      await assertFails(db.doc(`payableAccounts/${ID('cxp-falsa')}`).set({ status: 'Pendiente', payments: [{ amount: 50, userId: UID.asesor }] }));
      await assertSucceeds(db.doc(`payableAccounts/${ID('cxp-ok')}`).set({ status: 'Pendiente', payments: [] }));
      const p1 = { requestId: 'r1', amount: 40, method: 'Efectivo', userId: UID.asesor };
      await assertFails(db.doc(`payableAccounts/${ID('cxp')}`).update({ payments: [{ ...p1, userId: UID.super }] }));
      await assertSucceeds(db.doc(`payableAccounts/${ID('cxp')}`).update({ payments: [p1], paidAmount: 40 }));
      await assertFails(db.doc(`payableAccounts/${ID('cxp')}`).update({ payments: deleteField() }));
      await assertFails(db.doc(`payableAccounts/${ID('cxp')}`).update({ payments: [] }));
    });

    it('inventoryItems exige firma propia al archivar y permite restaurar con null', async () => {
      const db = as(UID.asesor);
      await assertFails(db.doc(`inventoryItems/${ID('it-falso')}`).set({ name: 'Lija', archivedBy: { userId: UID.super } }));
      await assertFails(db.doc(`inventoryItems/${ID('item')}`).update({ isArchived: true, archivedBy: { userId: UID.super } }));
      await assertSucceeds(db.doc(`inventoryItems/${ID('item')}`).update({ isArchived: true, archivedBy: { userId: UID.asesor } }));
      await assertSucceeds(db.doc(`inventoryItems/${ID('item')}`).update({ isArchived: false, archivedBy: null }));
    });

    it('serviceRecords exige firma propia al escribir depositByUid, deliveredByUid o intakeOverride', async () => {
      const db = as(UID.asesor);
      await assertFails(db.doc(`serviceRecords/${ID('o-falsa')}`).set({ ...ORDER, status: 'Cotizacion', depositByUid: UID.super }));
      await assertFails(db.doc(`serviceRecords/${ID('abierta-2')}`).update({ depositByUid: UID.super }));
      await assertFails(db.doc(`serviceRecords/${ID('abierta-2')}`).update({ deliveredByUid: UID.super }));
      await assertFails(db.doc(`serviceRecords/${ID('abierta-2')}`).update({ intakeOverride: { byUid: UID.super, reason: 'urgente' } }));
      await assertSucceeds(db.doc(`serviceRecords/${ID('abierta-2')}`).update({ depositByUid: UID.asesor, intakeOverride: { byUid: UID.asesor, reason: 'urgente' } }));
    });
  });

  describe('configuración, bitácora y colecciones sin uso', () => {
    it('settings: solo el Superadministrador (el staff lee el contacto), y billing y whatsapp-agent ni él desde el cliente', async () => {
      await assertSucceeds(as(UID.asesor).doc('settings/workshopContact').get());
      await assertFails(as(UID.asesor).doc('settings/otro').get());
      await assertFails(as(UID.cajero).doc('settings/workshopContact').get());
      await assertFails(as(UID.tecnico).doc('settings/workshopContact').get());
      await assertFails(as(UID.asesor).doc('settings/workshopContact').set({ contactPersonName: 'x' }, { merge: true }));
      await assertSucceeds(as(UID.super).doc('settings/workshopContact').get());
      await assertFails(as(UID.super).doc('settings/billing').get());
      await assertFails(as(UID.super).doc('settings/billing').set({ apiKey: 'x' }));
      await assertFails(as(UID.super).doc('settings/whatsapp-agent').get());
    });

    it('auditLogs: cada quien firma lo suyo y nada se reescribe', async () => {
      const db = as(UID.asesor);
      await assertSucceeds(db.doc(`auditLogs/${ID('log')}`).set({ userId: UID.asesor, action: 'Editar' }));
      await assertFails(db.doc(`auditLogs/${ID('log-ajeno')}`).set({ userId: UID.super, action: 'Editar' }));
      await assertFails(db.doc(`auditLogs/${ID('log')}`).get());
      await assertFails(as(UID.super).doc(`auditLogs/${ID('log')}`).update({ action: 'x' }));
    });

    it('las colecciones sin regla quedan cerradas, también para el Superadministrador', async () => {
      const db = as(UID.super);
      for (const p of [`workAreas/${ID('area')}`, `masterCatalogData/${ID('marca')}`, `fixedExpenses/${ID('gasto')}`, `systemStats/${ID('stats')}`, `inventory/${ID('inv')}`, `cfdiInvoices/${ID('cfdi')}`, `rateLimits/${ID('rl')}`, `drivers/${ID('d')}`]) {
        await assertFails(db.doc(p).get());
      }
    });
  });
});
