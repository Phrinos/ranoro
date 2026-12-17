// Fila de guardados del editor de órdenes (Corte 3). El autoguardado, «Guardar», «Entregar y Cobrar» y la resolución de
// un conflicto comparten una sola fila, y cada guardado toma la foto del formulario y la base AL EJECUTARSE, no al
// encolarse. Una foto tomada al encolar es anterior a lo que trae el guardado que estaba en vuelo, pero su base ya lo
// incluye: el guardado encolado reescribiría el valor viejo sin conflicto ni aviso. La usan la página del editor y
// tests/emulator/service-save.test.ts.
import { cloneFormValues } from '@/hooks/useAutosave';
import type { User } from '@/types';
import type { SaveServiceInput, SaveServiceResult } from '@/lib/services/service.service';
import {
  hasEditorChanges,
  hydrateServiceRecord,
  pendingIntentFields,
  recordToPayload,
  reconcileAfterSave,
  sameValue,
  toServicePayload,
  type PlannedField,
  type SaveMode,
  type ServicePayload,
} from '@/lib/service-record';

type FormRecord = Record<string, unknown>;

export interface PersistedOrder {
  /** Última versión de la orden que el editor sabe que está en Firestore. */
  record: object;
  /** Base de la fusión de tres vías: lo que el formulario ya refleja. */
  base: ServicePayload;
}

export interface SaveOutcome {
  /** null si no se escribió nada (ver `skipped`). */
  result: SaveServiceResult | null;
  /** Nuevos defaults del formulario (lo guardado): lo que siga distinto de ellos queda pendiente. */
  defaults: FormRecord;
  /** Autoguardado que no escribió: `blocked` = no cumple el mínimo; `unchanged` = nada del editor por guardar. */
  skipped?: 'blocked' | 'unchanged';
}

/** El guardado explícito no se hizo y no se escribió nada; `message` es el aviso para el usuario. */
export class SaveBlockedError extends Error {
  constructor(message: string, readonly incompleteForm = false) {
    super(message);
    this.name = 'SaveBlockedError';
  }
}

export interface ServiceSaveQueueDeps {
  /** Valores vivos del formulario. */
  getValues: () => FormRecord;
  /** Pone en el formulario un valor que trajo el servidor, sin marcarlo como cambio del usuario. */
  setField: (field: string, value: unknown) => void;
  /** Defaults actuales del formulario. */
  getDefaults: () => FormRecord;
  /** ¿La foto se puede guardar en este modo? No: el explícito falla (`SaveBlockedError`) y el autoguardado espera. */
  canSave: (mode: SaveMode, values: FormRecord) => boolean;
  /** Regla del guardado explícito contra lo ya guardado (p. ej. dinero); un aviso lo detiene sin escribir. */
  guard?: (values: FormRecord, persisted: PersistedOrder | null) => string | null;
  save: (input: SaveServiceInput) => Promise<SaveServiceResult>;
  getUsers: () => User[];
  /** Cuántos pasos hay en la fila (en vuelo o esperando): la página deshabilita «Guardar» mientras no sea 0. */
  onPendingChange?: (pending: number) => void;
}

export function createServiceSaveQueue(deps: ServiceSaveQueueDeps) {
  let persisted: PersistedOrder | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  let pending = 0;

  const enqueue = <T>(step: () => T | Promise<T>): Promise<T> => {
    const job = chain.catch(() => undefined).then(step);
    chain = job;
    pending += 1;
    deps.onPendingChange?.(pending);
    const settle = () => {
      pending -= 1;
      deps.onPendingChange?.(pending);
    };
    job.then(settle, settle);
    return job;
  };

  /** Paso en memoria serializado en la misma fila FIFO, sin mover el contador visual de guardados en vuelo. */
  const enqueueSilent = <T>(step: () => T | Promise<T>): Promise<T> => {
    const job = chain.catch(() => undefined).then(step);
    chain = job;
    return job;
  };

  const execute = async (mode: SaveMode): Promise<SaveOutcome> => {
    // Foto y base juntas: la foto ya trae lo que el guardado anterior puso en el formulario y la base es su ancestro.
    const snapshot = cloneFormValues(deps.getValues());
    const current = persisted;
    if (!deps.canSave(mode, snapshot)) {
      if (mode === 'explicit') {
        throw new SaveBlockedError(
          'El formulario cambió mientras se guardaba y le faltan datos. Revisa lo marcado y vuelve a guardar.',
          true
        );
      }
      return { result: null, defaults: deps.getDefaults(), skipped: 'blocked' };
    }
    if (mode === 'explicit') {
      const blocked = deps.guard?.(snapshot, current);
      if (blocked) throw new SaveBlockedError(blocked);
    }
    if (mode === 'autosave' && current) {
      const local = toServicePayload(snapshot);
      if (!hasEditorChanges(local, current.base)) {
        // Solo quedan estado, cita o recepción: esperan a «Guardar» y siguen marcados como pendientes.
        const persistedForm: FormRecord = { ...hydrateServiceRecord(current.record, deps.getUsers()) };
        const defaults: FormRecord = { ...snapshot };
        for (const field of pendingIntentFields(local, current.base)) defaults[field] = persistedForm[field];
        return { result: null, defaults, skipped: 'unchanged' };
      }
    }
    const result = await deps.save({ values: snapshot, base: current?.base ?? null, mode });
    const { setFields, defaults, base } = reconcileAfterSave({
      snapshot,
      current: deps.getValues(),
      synced: result.synced,
      plan: result.plan,
      base: result.base,
      users: deps.getUsers(),
    });
    for (const [field, value] of Object.entries(setFields)) deps.setField(field, value);
    persisted = { record: result.synced, base };
    return { result, defaults };
  };

  return {
    /** Lo que el editor cargó (null en un borrador nuevo). Solo al hidratar. */
    load(next: PersistedOrder | null) {
      persisted = next;
    },
    run: (mode: SaveMode) => enqueue(() => execute(mode)),
    /**
     * El usuario ya vio la versión del servidor de estos campos en conflicto: pasa a ser su base. Con «Conservar mis
     * cambios» el siguiente guardado escribe lo suyo encima; con «Usar la versión guardada», `apply` la pone en el
     * formulario dentro del mismo paso de la fila.
     */
    acceptRemote: (fields: PlannedField[], synced: object, apply?: () => void) =>
      enqueue(() => {
        if (persisted) {
          const remote = recordToPayload(synced);
          const base: ServicePayload = { ...persisted.base };
          for (const field of fields) base[field] = remote[field];
          persisted = { ...persisted, base };
        }
        apply?.();
      }),
    /**
     * Sincronización en vivo (H23): trae al formulario los campos de `fields` que cambiaron en Firestore y el usuario
     * local NO ha tocado (`local === base`), actualizando la base en la misma fila FIFO. Si el usuario local ya editó un
     * campo, no se toca ni se mueve su base para que el siguiente guardado abra el diálogo de conflicto normal.
     */
    syncRemote: (
      remoteRaw: object,
      fields: readonly PlannedField[],
      onApplied?: (applied: PlannedField[], defaults: FormRecord) => void,
    ): Promise<PlannedField[]> =>
      enqueueSilent(() => {
        if (!persisted) return [];
        const remote = recordToPayload(remoteRaw);
        const local = toServicePayload(deps.getValues());
        const hydrated: FormRecord = { ...hydrateServiceRecord(remoteRaw, deps.getUsers()) };
        const defaults: FormRecord = { ...deps.getDefaults() };
        const nextBase: ServicePayload = { ...persisted.base };
        const applied: PlannedField[] = [];

        for (const field of fields) {
          if (sameValue(remote[field], persisted.base[field])) continue;
          if (!sameValue(local[field], persisted.base[field])) continue;
          nextBase[field] = remote[field];
          deps.setField(field, hydrated[field]);
          defaults[field] = hydrated[field];
          if (field === 'technicianId') {
            deps.setField('technicianName', hydrated.technicianName);
            deps.setField('technicianSignatureDataUrl', hydrated.technicianSignatureDataUrl);
            defaults.technicianName = hydrated.technicianName;
            defaults.technicianSignatureDataUrl = hydrated.technicianSignatureDataUrl;
          }
          applied.push(field);
        }

        if (applied.length === 0) return [];
        const remoteObj = remoteRaw as FormRecord;
        const nextRecord: FormRecord = { ...(persisted.record as FormRecord) };
        for (const field of applied) {
          nextRecord[field] = remoteObj[field];
          if (field === 'technicianId') {
            nextRecord.technicianName = remoteObj.technicianName;
            nextRecord.technicianSignatureDataUrl = remoteObj.technicianSignatureDataUrl;
          }
        }
        persisted = { record: nextRecord, base: nextBase };
        onApplied?.(applied, defaults);
        return applied;
      }),
  };
}

export type ServiceSaveQueue = ReturnType<typeof createServiceSaveQueue>;
