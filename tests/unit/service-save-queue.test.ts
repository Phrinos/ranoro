import { describe, it, expect } from 'vitest';
import {
  baseAfterWrite,
  hydrateServiceRecord,
  planServiceWrite,
  recordToPayload,
  toServicePayload,
  type SaveMode,
} from '@/lib/service-record';
import { createServiceSaveQueue, SaveBlockedError, type PersistedOrder } from '@/lib/service-save-queue';
import { TECHNICIAN_FIELDS } from '@/lib/service-permissions';
import type { SaveServiceInput, SaveServiceResult } from '@/lib/services/service.service';
import type { ServiceRecord } from '@/types';

type Doc = Record<string, unknown>;

const R1 = { id: 'r1', title: 'Recepción', category: 'service', photos: ['https://x/1.jpg'] };
const R2 = { id: 'r2', title: 'Daño', category: 'service', photos: ['https://x/2.jpg'] };

function order(): Doc {
  return {
    id: 'svc-1',
    publicId: 'pub-1',
    status: 'Cotizacion',
    serviceDate: '2026-12-10T16:00:00.000Z',
    vehicleId: 'veh-1',
    serviceItems: [{ id: 'a', name: 'Pintura', itemName: 'Cofre', sellingPrice: 2000, suppliesUsed: [] }],
    totalCost: 2000,
    recommendations: 'revisar frenos',
    photoReports: [R1],
  };
}

/**
 * Firestore de mentira con la misma fusión que `saveService` (plan, set merge y base calculada en la transacción). Cada
 * guardado tarda unos milisegundos; `writeBeforeNextSave` deja una escritura ajena para justo antes de la siguiente
 * transacción y `saveStarted` avisa cuando un guardado ya tomó su foto y está en vuelo.
 */
function fakeFirestore(initial: Doc) {
  let doc: Doc = { ...initial };
  let foreign: Doc | null = null;
  let onStart: (() => void) | null = null;
  const save = async ({ values, base, mode }: SaveServiceInput): Promise<SaveServiceResult> => {
    onStart?.();
    onStart = null;
    await new Promise((r) => setTimeout(r, 5));
    if (foreign) {
      doc = { ...doc, ...foreign };
      foreign = null;
    }
    const remote = recordToPayload(doc);
    const plan = planServiceWrite({ base, local: toServicePayload(values), remote, mode });
    doc = { ...doc, ...plan.writes };
    const synced = { ...doc };
    return { record: synced as ServiceRecord, synced, base: baseAfterWrite({ base, remote, plan, synced }), plan, created: false };
  };
  return {
    save,
    get doc() {
      return doc;
    },
    writeBeforeNextSave(patch: Doc) {
      foreign = patch;
    },
    saveStarted() {
      return new Promise<void>((resolve) => {
        onStart = resolve;
      });
    },
  };
}

function editor(
  store: ReturnType<typeof fakeFirestore>,
  canSave: (mode: SaveMode, v: Doc) => boolean = () => true,
  guard?: (values: Doc, persisted: PersistedOrder | null) => string | null
) {
  const form: Doc = { ...hydrateServiceRecord(store.doc) };
  let defaults: Doc = { ...form };
  const pendingLog: number[] = [];
  const queue = createServiceSaveQueue({
    getValues: () => form,
    setField: (field, value) => {
      form[field] = value;
    },
    getDefaults: () => defaults,
    canSave,
    guard,
    save: store.save,
    getUsers: () => [],
    onPendingChange: (n) => pendingLog.push(n),
  });
  queue.load({ record: store.doc, base: recordToPayload(store.doc) });
  const run = async (mode: SaveMode) => {
    const outcome = await queue.run(mode);
    defaults = outcome.defaults;
    return outcome;
  };
  return { form, queue, run, pendingLog };
}

describe('fila de guardados del editor', () => {
  // Hallazgo del verificador (escenario c): un guardado encolado mientras otro está en vuelo tomaba la foto al
  // encolarse, anterior a lo que traía el primero, y la escribía encima sin conflicto.
  for (const [first, second] of [
    ['autosave', 'explicit'],
    ['explicit', 'autosave'],
  ] as const) {
    it(`${first} en vuelo y ${second} encolado, con una escritura ajena en medio: no se pisa lo ajeno`, async () => {
      const store = fakeFirestore(order());
      const { form, run } = editor(store);
      form.notes = 'nota mía';
      store.writeBeforeNextSave({ status: 'Agendado', recommendations: 'cambiar balatas', photoReports: [R1, R2] });

      const inFlight = store.saveStarted();
      const p1 = run(first);
      await inFlight;
      const p2 = run(second);
      const [, o2] = await Promise.all([p1, p2]);

      expect(store.doc.status).toBe('Agendado');
      expect(store.doc.recommendations).toBe('cambiar balatas');
      expect(store.doc.photoReports).toEqual([R1, R2]);
      expect(store.doc.notes).toBe('nota mía');
      expect(o2.result?.plan.conflicts ?? []).toEqual([]);
      expect(form.status).toBe('Agendado');
    });
  }

  it('lo que el usuario teclea entre los dos guardados sí se escribe en el segundo', async () => {
    const store = fakeFirestore(order());
    const { form, run } = editor(store);
    form.notes = 'uno';
    const inFlight = store.saveStarted();
    const p1 = run('autosave');
    await inFlight;
    form.notes = 'uno y dos';
    const p2 = run('explicit');
    const [o1, o2] = await Promise.all([p1, p2]);
    expect(o1.result?.plan.writes.notes).toBe('uno');
    expect(o2.result?.plan.conflicts).toEqual([]);
    expect(store.doc.notes).toBe('uno y dos');
  });

  it('avisa cuántos guardados hay en fila: «Guardar» espera hasta que no quede ninguno', async () => {
    const store = fakeFirestore(order());
    const { form, run, pendingLog } = editor(store);
    form.notes = 'x';
    await Promise.all([run('autosave'), run('explicit')]);
    expect(pendingLog).toEqual([1, 2, 1, 0]);
  });

  it('si al ejecutarse el formulario ya no es válido: el explícito falla sin escribir y el autoguardado espera', async () => {
    const store = fakeFirestore(order());
    const { form, run } = editor(store, () => false);
    form.notes = 'x';
    const explicit = run('explicit');
    await expect(explicit).rejects.toBeInstanceOf(SaveBlockedError);
    await expect(explicit).rejects.toMatchObject({ incompleteForm: true });
    const auto = await run('autosave');
    expect(auto.result).toBeNull();
    expect(auto.skipped).toBe('blocked');
    expect(store.doc.notes).toBeUndefined();
  });

  it('la regla de dinero detiene el guardado explícito sin escribir nada, con su aviso', async () => {
    const store = fakeFirestore(order());
    const { form, run } = editor(store, () => true, (values, persisted) =>
      values.status === 'Entregado' && persisted?.base.status !== 'Entregado' ? 'usa Entregar y Cobrar' : null
    );
    form.status = 'Entregado';
    form.notes = 'x';
    await expect(run('explicit')).rejects.toMatchObject({ message: 'usa Entregar y Cobrar', incompleteForm: false });
    expect(store.doc.status).toBe('Cotizacion');
    expect(store.doc.notes).toBeUndefined();
  });

  it('autoguardado sin cambios del editor no escribe y deja pendiente el estado', async () => {
    const store = fakeFirestore(order());
    const { form, run } = editor(store);
    form.status = 'En Taller';
    const auto = await run('autosave');
    expect(auto.result).toBeNull();
    expect(auto.skipped).toBe('unchanged');
    expect(auto.defaults.status).toBe('Cotizacion');
    expect(store.doc.status).toBe('Cotizacion');
  });

  it('«Conservar mis cambios» va en la fila: el guardado siguiente escribe lo mío sobre la versión que vi', async () => {
    const store = fakeFirestore(order());
    const { form, queue, run } = editor(store);
    form.recommendations = 'mía';
    store.writeBeforeNextSave({ recommendations: 'del otro' });
    const first = await run('autosave');
    expect(first.result?.plan.conflicts).toEqual(['recommendations']);
    expect(store.doc.recommendations).toBe('del otro');

    void queue.acceptRemote(first.result!.plan.conflicts, first.result!.synced);
    const again = await run('autosave');
    expect(again.result?.plan.conflicts).toEqual([]);
    expect(store.doc.recommendations).toBe('mía');
  });

  it('H23: syncRemote actualiza en vivo etapa y fotos del Técnico sin tocar campos sucios ni mover el indicador de guardado', async () => {
    const store = fakeFirestore({ ...order(), status: 'En Taller', serviceLine: 'bodywork', bodyworkStage: 'reception' });
    const { form, queue, run, pendingLog } = editor(store);
    // El Asesor edita sus notas (aún sin guardar) mientras el Técnico cambia etapa y agrega una foto.
    form.notes = 'borrador del asesor';
    const remoteFromTech = { ...store.doc, bodyworkStage: 'paint_booth', photoReports: [R1, R2], subStatus: 'En cabina' };
    store.writeBeforeNextSave({ bodyworkStage: 'paint_booth', photoReports: [R1, R2], subStatus: 'En cabina' });

    let appliedFields: string[] = [];
    let nextDefaults: Doc = {};
    const applied = await queue.syncRemote(remoteFromTech, TECHNICIAN_FIELDS, (fields, defs) => {
      appliedFields = fields;
      nextDefaults = defs;
    });

    expect(applied.sort()).toEqual(['bodyworkStage', 'photoReports', 'subStatus']);
    expect(appliedFields.sort()).toEqual(['bodyworkStage', 'photoReports', 'subStatus']);
    expect(form.bodyworkStage).toBe('paint_booth');
    expect(form.photoReports).toEqual([R1, R2]);
    expect(form.subStatus).toBe('En cabina');
    expect(nextDefaults.bodyworkStage).toBe('paint_booth');
    // Las notas sucias del Asesor no se pisan, y syncRemote no dispara el contador visual `pending`.
    expect(form.notes).toBe('borrador del asesor');
    expect(pendingLog).toEqual([]);

    // Al guardar después el Asesor sus notas, no hay falsos conflictos ni se revierte lo del Técnico.
    const saved = await run('explicit');
    expect(saved.result?.plan.conflicts).toEqual([]);
    expect(store.doc.notes).toBe('borrador del asesor');
    expect(store.doc.bodyworkStage).toBe('paint_booth');
    expect(store.doc.photoReports).toEqual([R1, R2]);
  });

  it('H23: si el Asesor también cambió la etapa sin guardar, syncRemote no la pisa y el siguiente guardado muestra conflicto', async () => {
    const store = fakeFirestore({ ...order(), status: 'En Taller', serviceLine: 'bodywork', bodyworkStage: 'reception' });
    const { form, queue, run } = editor(store);
    form.bodyworkStage = 'priming';
    const remoteFromTech = { ...store.doc, bodyworkStage: 'paint_booth' };
    store.writeBeforeNextSave({ bodyworkStage: 'paint_booth' });

    const applied = await queue.syncRemote(remoteFromTech, TECHNICIAN_FIELDS);
    expect(applied).toEqual([]);
    expect(form.bodyworkStage).toBe('priming');

    const saved = await run('explicit');
    expect(saved.result?.plan.conflicts).toEqual(['bodyworkStage']);
    expect(store.doc.bodyworkStage).toBe('paint_booth');
  });
});
