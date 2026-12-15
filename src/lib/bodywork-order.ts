// src/lib/bodywork-order.ts
// Lo que una orden de carrocería escribe además de lo que cambió en el editor (Corte 9): la bitácora de etapas
// (`stageLog`, quién y cuándo), la fecha compromiso al ingresar al taller (D8) y el tipo de cita (Corte 21). Puro: lo
// usan saveService (cliente), el guardado del Técnico y el cobro, y las pruebas.
import { BODYWORK_STAGES, serviceLineOf, type BodyworkStageId } from './bodywork';
import { hasDeposit } from './bodywork-flow';
import type { BusinessDayOptions } from './business-days';
import { computeServicePromise, shouldFixPromise } from './service-promise';

export interface StageActor {
  id: string;
  name: string;
}

export interface StageLogEntry {
  stage: BodyworkStageId;
  at: string;
  byUid: string | null;
  byName: string | null;
}

/** Un documento no crece sin límite: se guardan los últimos cambios de etapa. */
export const MAX_STAGE_LOG = 100;

export function isStageId(value: unknown): value is BodyworkStageId {
  return BODYWORK_STAGES.some((stage) => stage.id === value);
}

function existingLog(raw: unknown): StageLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is StageLogEntry => !!e && typeof e === 'object' && isStageId((e as { stage?: unknown }).stage));
}

export function appendStageLog(raw: unknown, stage: BodyworkStageId, actor: StageActor | null, now: Date): StageLogEntry[] {
  const entry: StageLogEntry = { stage, at: now.toISOString(), byUid: actor?.id ?? null, byName: actor?.name ?? null };
  return [...existingLog(raw), entry].slice(-MAX_STAGE_LOG);
}

/**
 * Campos extra del guardado de una orden de carrocería, decididos contra lo que hay en Firestore (`remote`, leído en la
 * transacción) y lo que este guardado escribe (`writes`):
 * - al pasar a «En Taller» sin etapa, la etapa arranca en Recepción;
 * - cada cambio de etapa agrega su entrada a `stageLog`;
 * - si el guardado lleva la orden a «En Taller» (el vehículo ingresa) y aún no tiene promesa, se fija la fecha
 *   compromiso (D8): 7 días hábiles desde hoy;
 * - si el guardado la agenda sin anticipo, la cita es de valoración (la de ingreso solo sale de «Proponer ingreso»).
 * Una orden de mecánica (o de antes del pivote) no recibe nada.
 */
export function bodyworkWriteExtras(args: {
  remote: Record<string, unknown> | null;
  writes: Record<string, unknown>;
  actor: StageActor | null;
  now: Date;
  options?: BusinessDayOptions;
}): Record<string, unknown> {
  const { remote, writes, actor, now } = args;
  const merged: Record<string, unknown> = { ...(remote ?? {}), ...writes };
  if (serviceLineOf(merged) !== 'bodywork') return {};

  const extras: Record<string, unknown> = {};
  let stage: unknown = writes.bodyworkStage;
  if (stage === undefined && writes.status === 'En Taller' && !isStageId(merged.bodyworkStage)) {
    stage = 'reception';
    extras.bodyworkStage = stage;
  }
  if (isStageId(stage) && stage !== remote?.bodyworkStage) {
    extras.stageLog = appendStageLog(remote?.stageLog, stage, actor, now);
  }

  if (writes.status !== undefined && shouldFixPromise(merged, writes.status)) {
    Object.assign(extras, computeServicePromise(now, args.options));
  }
  if (writes.status === 'Agendado' && writes.status !== remote?.status && !hasDeposit(merged)) {
    extras.appointmentKind = 'valuation';
  }
  return extras;
}

/** Al entregar una orden de carrocería, su etapa queda en Entrega (con su entrada en la bitácora). */
export function deliveryStageExtras(record: Record<string, unknown>, actor: StageActor | null, now: Date): Record<string, unknown> {
  if (serviceLineOf(record) !== 'bodywork' || record.bodyworkStage === 'delivery') return {};
  return { bodyworkStage: 'delivery', stageLog: appendStageLog(record.stageLog, 'delivery', actor, now) };
}
