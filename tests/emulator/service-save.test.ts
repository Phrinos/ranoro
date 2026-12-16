// Integridad del guardado de órdenes (Corte 3) contra el emulador de Firestore, con las reglas reales y el SDK web
// autenticado como Superadministrador. Ver tests/emulator/support/env.ts para correrlo.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { emulatorTestsEnabled } from './support/env';

vi.mock('@/lib/firebaseClient', () => import('./support/client-db'));

// Para simular a otro actor que escribe entre el commit de la transacción y la lectura que hace saveService después.
const injected = vi.hoisted(() => ({ beforeRead: null as null | (() => Promise<void>) }));
vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    getDoc: async (...args: Parameters<typeof actual.getDoc>) => {
      const hook = injected.beforeRead;
      if (hook && args[0].path.startsWith('serviceRecords/')) {
        injected.beforeRead = null;
        await hook();
      }
      return actual.getDoc(...args);
    },
  };
});

const RUN = `emu-c3-${Date.now()}`;
const SIGNATURE = 'data:image/png;base64,AAAA';
const VEHICLE_ID = 'emu-veh-1';
const R1 = { id: 'r1', title: 'Recepción', category: 'service', photos: ['https://x/1.jpg'] };
const R2 = { id: 'r2', title: 'Daño', category: 'service', photos: ['https://x/2.jpg'] };

type ServiceModule = typeof import('@/lib/services/service.service');
type RecordModule = typeof import('@/lib/service-record');
type QueueModule = typeof import('@/lib/service-save-queue');
type SaveResult = import('@/lib/services/service.service').SaveServiceResult;
type AdminDb = import('firebase-admin/firestore').Firestore;
type FormValues = Record<string, unknown>;

describe.skipIf(!emulatorTestsEnabled)('saveService contra el emulador', () => {
  let svc: ServiceModule['serviceService'];
  let rec: RecordModule;
  let queues: QueueModule;
  let admin: AdminDb;
  const created: string[] = [];

  beforeAll(async () => {
    svc = (await import('@/lib/services/service.service')).serviceService;
    rec = await import('@/lib/service-record');
    queues = await import('@/lib/service-save-queue');
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
  });

  afterAll(async () => {
    if (!admin) return;
    for (const id of created) {
      const pubs = await admin.collection('publicServices').where('serviceId', '==', id).get();
      await Promise.all(pubs.docs.map((d) => d.ref.delete()));
      await admin.collection('serviceRecords').doc(id).delete();
      const tx = await admin.collection('cashDrawerTransactions').where('relatedId', '==', id).get();
      await Promise.all(tx.docs.map((d) => d.ref.delete()));
    }
  });

  /** La página del editor: su formulario y la misma fila de guardados (`createServiceSaveQueue`) con el saveService real. */
  class Editor {
    form: FormValues;
    defaults: FormValues;
    queue: import('@/lib/service-save-queue').ServiceSaveQueue;
    /** Escritura de otro actor justo antes de la transacción del siguiente guardado (ya tomó su foto). */
    beforeNextSave: null | (() => Promise<void>) = null;
    private started: null | (() => void) = null;

    constructor(record: object | null, draft?: FormValues) {
      this.form = { ...rec.hydrateServiceRecord(record ?? draft ?? {}) };
      this.defaults = { ...this.form };
      this.queue = queues.createServiceSaveQueue({
        getValues: () => this.form,
        setField: (field, value) => {
          this.form[field] = value;
        },
        getDefaults: () => this.defaults,
        canSave: () => true,
        save: async (input) => {
          this.started?.();
          this.started = null;
          const hook = this.beforeNextSave;
          this.beforeNextSave = null;
          if (hook) await hook();
          return svc.saveService(input);
        },
        getUsers: () => [],
      });
      this.queue.load(record ? { record, base: rec.recordToPayload(record) } : null);
    }

    async save(mode: 'autosave' | 'explicit'): Promise<SaveResult> {
      const { result, defaults } = await this.queue.run(mode);
      this.defaults = defaults;
      if (!result) throw new Error('el guardado no escribió nada');
      return result;
    }

    /** Se resuelve cuando el siguiente guardado ya tomó su foto y está en vuelo. */
    saveStarted() {
      return new Promise<void>((resolve) => {
        this.started = resolve;
      });
    }

    /** «Conservar mis cambios» del diálogo de conflicto. */
    keepMine(result: SaveResult) {
      return this.queue.acceptRemote(result.plan.conflicts, result.synced);
    }
  }

  function draft(id: string, extra: FormValues = {}): FormValues {
    created.push(id);
    return {
      id,
      publicId: `pub-${id}`,
      status: 'Cotizacion',
      serviceDate: new Date('2026-12-15T16:00:00Z'),
      vehicleId: VEHICLE_ID,
      serviceAdvisorId: 'emu-asesor',
      serviceItems: [
        { id: 'a', name: 'Hojalatería', itemName: 'Puerta delantera izquierda', sellingPrice: 2000, suppliesUsed: [] },
        { id: 'b', name: 'Pintura', itemName: 'Cofre completo', sellingPrice: 2000, suppliesUsed: [] },
      ],
      ...extra,
    };
  }

  const getMain = async (id: string) => (await admin.collection('serviceRecords').doc(id).get()).data() ?? {};
  const getPublic = async (publicId: string) => (await admin.collection('publicServices').doc(publicId).get()).data() ?? {};
  const publicCopies = async (id: string) => (await admin.collection('publicServices').where('serviceId', '==', id).get()).size;

  it('un documento de users sin name no truena el guardado al buscar al asesor por nombre', async () => {
    const nameless = `${RUN}-sin-nombre`;
    await admin.collection('users').doc(nameless).set({ role: 'Asesor', email: 'sin-nombre@ranoro.test' });
    try {
      const id = `${RUN}-getuser`;
      const editor = new Editor(null, draft(id));
      await editor.save('explicit');
      await svc.updateService(id, { serviceAdvisorId: '', serviceAdvisorName: 'Nadie Existe' } as never);
      expect((await getMain(id)).serviceAdvisorName).toBe('Nadie Existe');
    } finally {
      await admin.collection('users').doc(nameless).delete();
    }
  });

  it('SRV-V01 + SRV-31: un borrador guardado varias veces tiene una sola copia pública y conserva publicId y createdAt', async () => {
    const id = `${RUN}-v01`;
    const editor = new Editor(null, draft(id));
    const first = await editor.save('autosave');
    expect(first.created).toBe(true);
    const createdAt = (await getMain(id)).createdAt;
    expect(typeof createdAt?.toMillis).toBe('function');

    editor.form.notes = 'primera nota';
    await editor.save('explicit');
    await new Promise((r) => setTimeout(r, 1100));
    editor.form.notes = 'segunda nota';
    await editor.save('autosave');

    const main = await getMain(id);
    expect(main.publicId).toBe(`pub-${id}`);
    expect(main.createdAt.toMillis()).toBe(createdAt.toMillis());
    expect(main.notes).toBe('segunda nota');
    expect(await publicCopies(id)).toBe(1);
    expect((await getPublic(`pub-${id}`)).createdAt?.toMillis()).toBe(createdAt.toMillis());
  });

  it('SRV-V01: una orden legacy sin publicId adopta su copia canónica publicServices/{id}; no se duplica', async () => {
    const id = `${RUN}-sinpub`;
    const values = draft(id);
    delete values.publicId;
    await admin.collection('serviceRecords').doc(id).set({ ...values, serviceDate: '2026-12-15T16:00:00.000Z' });
    await admin.collection('publicServices').doc(id).set({ serviceId: id, status: 'Cotizacion', isPublic: true });
    const editor = new Editor({ ...(await getMain(id)), id });
    editor.form.notes = 'a';
    const r1 = await editor.save('autosave');
    editor.form.notes = 'b';
    const r2 = await editor.save('autosave');
    expect(r1.record.publicId).toBe(id);
    expect(r2.record.publicId).toBe(id);
    expect(await publicCopies(id)).toBe(1);
  });

  it('SRV-03 / PIVOT-20: tipo y descripción de cada partida sobreviven guardar y recargar', async () => {
    const id = `${RUN}-items`;
    const editor = new Editor(null, draft(id));
    await editor.save('explicit');
    const items = editor.form.serviceItems as FormValues[];
    items[1] = { ...items[1], itemName: 'Cofre y salpicadera derecha' };
    await editor.save('autosave');

    const reloaded = rec.hydrateServiceRecord({ ...(await getMain(id)), id });
    expect(reloaded.serviceItems.map((i) => [i.name, i.itemName])).toEqual([
      ['Hojalatería', 'Puerta delantera izquierda'],
      ['Pintura', 'Cofre y salpicadera derecha'],
    ]);
    expect((await getMain(id)).totalCost).toBe(4000);
  });

  it('SRV-09: la firma y la cita que llegan del portal no se pisan ni con autoguardado ni con «Guardar»', async () => {
    const id = `${RUN}-portal`;
    const editor = new Editor(null, draft(id));
    await editor.save('explicit');

    const portal = {
      status: 'Agendado',
      appointmentStatus: 'Sin Confirmar',
      appointmentDateTime: '2026-12-20T17:00:00.000Z',
      customerSignatureReception: SIGNATURE,
    };
    await admin.collection('serviceRecords').doc(id).update(portal);
    await admin.collection('publicServices').doc(`pub-${id}`).update(portal);

    editor.form.notes = 'nota mientras el cliente firmaba';
    const auto = await editor.save('autosave');
    expect(auto.plan.pulls).toEqual(expect.arrayContaining(['status', 'customerSignatureReception', 'appointmentDateTime']));
    editor.form.recommendations = 'revisar en 6 meses';
    await editor.save('explicit');

    for (const doc of [await getMain(id), await getPublic(`pub-${id}`)]) {
      expect(doc.status).toBe('Agendado');
      expect(doc.customerSignatureReception).toBe(SIGNATURE);
      expect(doc.appointmentStatus).toBe('Sin Confirmar');
    }
    expect((await getMain(id)).notes).toBe('nota mientras el cliente firmaba');
  });

  it('SRV-09: si otro usuario cambió los mismos trabajos, esos no se pisan, lo demás se guarda y el usuario elige', async () => {
    const id = `${RUN}-conflict`;
    const editorA = new Editor(null, draft(id));
    await editorA.save('explicit');
    const editorB = new Editor({ ...(await getMain(id)), id });

    (editorB.form.serviceItems as FormValues[])[0].sellingPrice = 2600;
    await editorB.save('explicit');
    (editorA.form.serviceItems as FormValues[])[0].sellingPrice = 1800;
    editorA.form.notes = 'nota de A';

    const result = await editorA.save('autosave');
    expect(result.plan.conflicts.sort()).toEqual(['serviceItems', 'totalCost']);
    expect((await getMain(id)).totalCost).toBe(4600);
    expect((await getMain(id)).notes).toBe('nota de A');
    // Otro autoguardado sin elegir sigue sin pisar.
    expect((await editorA.save('autosave')).plan.conflicts.length).toBe(2);
    expect((await getMain(id)).totalCost).toBe(4600);

    void editorA.keepMine(result);
    const again = await editorA.save('autosave');
    expect(again.plan.conflicts).toEqual([]);
    expect((await getMain(id)).totalCost).toBe(3800);
  });

  for (const [first, second] of [
    ['autosave', 'explicit'],
    ['explicit', 'autosave'],
  ] as const) {
    it(`SRV-09: ${first} en vuelo y ${second} encolado, con una escritura ajena en medio, no pisan lo ajeno`, async () => {
      const id = `${RUN}-fila-${first}`;
      const editor = new Editor(null, draft(id, { photoReports: [R1], recommendations: 'revisar frenos' }));
      await editor.save('explicit');

      editor.form.notes = 'nota mía';
      editor.beforeNextSave = async () => {
        await admin
          .collection('serviceRecords')
          .doc(id)
          .update({ status: 'Agendado', recommendations: 'cambiar balatas', photoReports: [R1, R2] });
      };
      const inFlight = editor.saveStarted();
      const p1 = editor.queue.run(first);
      await inFlight;
      const p2 = editor.queue.run(second);
      const [, o2] = await Promise.all([p1, p2]);

      const main = await getMain(id);
      expect(main.status).toBe('Agendado');
      expect(main.recommendations).toBe('cambiar balatas');
      expect(main.photoReports).toEqual([R1, R2]);
      expect(main.notes).toBe('nota mía');
      expect(o2.result?.plan.conflicts ?? []).toEqual([]);
      expect(editor.form.status).toBe('Agendado');
    });
  }

  it('el total que se cobra sale de las partidas: guardar corrige uno viejo o ausente; una orden entregada no se toca', async () => {
    const legacyDate = { serviceDate: '2026-12-15T16:00:00.000Z' };
    const stale = `${RUN}-total`;
    await admin.collection('serviceRecords').doc(stale).set({ ...draft(stale, { status: 'En Taller' }), ...legacyDate, totalCost: 3000 });
    const saved = await new Editor({ ...(await getMain(stale)), id: stale }).save('explicit');
    expect(saved.plan.writes.totalCost).toBe(4000);
    expect(saved.record.totalCost).toBe(4000);
    expect((await getPublic(`pub-${stale}`)).totalCost).toBe(4000);

    const absent = `${RUN}-total-ausente`;
    const priceOnly = [{ id: 'a', name: 'Pintura', itemName: 'Retoque de defensa', price: 850, suppliesUsed: [] }];
    await admin.collection('serviceRecords').doc(absent).set({ ...draft(absent, { status: 'En Taller', serviceItems: priceOnly }), ...legacyDate });
    expect((await new Editor({ ...(await getMain(absent)), id: absent }).save('explicit')).record.totalCost).toBe(850);

    const delivered = `${RUN}-total-entregada`;
    await admin.collection('serviceRecords').doc(delivered).set({
      ...draft(delivered, { status: 'Entregado' }),
      ...legacyDate,
      totalCost: 3000,
      payments: [{ method: 'Efectivo', amount: 3000 }],
    });
    const superadmin = new Editor({ ...(await getMain(delivered)), id: delivered });
    superadmin.form.notes = 'corrección';
    await superadmin.save('explicit');
    expect((await getMain(delivered)).totalCost).toBe(3000);
  });

  it('una escritura ajena entre el commit y la lectura posterior no se revierte en el siguiente guardado', async () => {
    const id = `${RUN}-carrera`;
    const editor = new Editor(null, draft(id));
    await editor.save('explicit');

    editor.form.notes = 'nota';
    injected.beforeRead = async () => {
      await admin.collection('serviceRecords').doc(id).update({ status: 'Agendado', appointmentStatus: 'Sin Confirmar' });
    };
    const first = await editor.save('autosave');
    expect(injected.beforeRead).toBeNull();
    expect(first.base.status).toBe('Cotizacion');

    editor.form.recommendations = 'revisar frenos';
    const second = await editor.save('explicit');
    expect(second.plan.pulls).toContain('status');
    expect((await getMain(id)).status).toBe('Agendado');
    expect(editor.form.status).toBe('Agendado');
  });

  it('vaciar el kilometraje lo quita también de la copia pública (sin escribir null en ella)', async () => {
    const id = `${RUN}-km`;
    const editor = new Editor(null, draft(id, { mileage: 50000 }));
    await editor.save('explicit');
    expect((await getPublic(`pub-${id}`)).mileage).toBe(50000);
    editor.form.mileage = null;
    await editor.save('autosave');
    const pub = await getPublic(`pub-${id}`);
    expect('mileage' in pub).toBe(false);
  });

  it('SRV-13: la firma de entrega capturada en el editor se autoguarda en customerSignatureDelivery y llega al portal', async () => {
    const id = `${RUN}-firma`;
    const editor = new Editor(null, draft(id, { status: 'En Taller' }));
    await editor.save('explicit');
    editor.form.customerSignatureDelivery = SIGNATURE;
    const auto = await editor.save('autosave');
    expect(auto.plan.writes).toEqual({ customerSignatureDelivery: SIGNATURE });
    expect((await getMain(id)).customerSignatureDelivery).toBe(SIGNATURE);
    expect((await getPublic(`pub-${id}`)).customerSignatureDelivery).toBe(SIGNATURE);
  });

  it('CAT-V01 / SRV-34: un vehículo borrado no tumba ni el guardado ni el cobro, y no se crea un vehículo fantasma', async () => {
    const id = `${RUN}-sinveh`;
    const ghost = `${RUN}-vehiculo-borrado`;
    const editor = new Editor(null, draft(id, { status: 'En Taller', vehicleId: ghost }));
    await editor.save('explicit');
    await admin.collection('serviceRecords').doc(id).update({
      status: 'Entregado',
      deliveryDateTime: '2026-12-15T20:00:00.000Z',
      payments: [{ method: 'Efectivo', amount: 4000 }],
    });
    const delivered = new Editor({ ...(await getMain(id)), id });
    delivered.form.notes = 'corrección del superadmin';
    await expect(delivered.save('explicit')).resolves.toBeTruthy();
    expect((await admin.collection('vehicles').doc(ghost).get()).exists).toBe(false);

    const id2 = `${RUN}-cobro`;
    const toCharge = new Editor(null, draft(id2, { status: 'En Taller', vehicleId: ghost }));
    const saved = await toCharge.save('explicit');
    await svc.completeService({
      serviceId: saved.record.id,
      payments: [{ method: 'Efectivo', amount: 4000 }],
      actor: { id: 'emu-superadmin', name: 'Superadmin Emu' },
    });
    expect((await getMain(id2)).status).toBe('Entregado');
    const movements = await admin.collection('cashDrawerTransactions').where('relatedId', '==', id2).get();
    expect(movements.size).toBe(1);
    expect((await admin.collection('vehicles').doc(ghost).get()).exists).toBe(false);
  });

  it('la última fecha de servicio del vehículo solo avanza', async () => {
    const id = `${RUN}-lastsvc`;
    const vehicleRef = admin.collection('vehicles').doc(VEHICLE_ID);
    const before = (await vehicleRef.get()).get('lastServiceDate');
    await vehicleRef.update({ lastServiceDate: '2099-01-01T00:00:00.000Z' });
    try {
      const editor = new Editor(null, draft(id, { status: 'En Taller' }));
      await editor.save('explicit');
      await admin.collection('serviceRecords').doc(id).update({ status: 'Entregado', deliveryDateTime: '2026-12-15T20:00:00.000Z' });
      const delivered = new Editor({ ...(await getMain(id)), id });
      delivered.form.notes = 'x';
      await delivered.save('explicit');
      expect((await vehicleRef.get()).get('lastServiceDate')).toBe('2099-01-01T00:00:00.000Z');
    } finally {
      await vehicleRef.update({ lastServiceDate: before ?? null });
    }
  });
});
