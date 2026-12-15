// src/lib/service-promise.ts
// Fecha compromiso de una orden de carrocería (D8): 7 días hábiles (lunes a sábado, sin festivos de la LFT ni cierres
// del taller) contados desde que el cliente autoriza la cotización. Se fija una sola vez; volver a guardar no la mueve
// y solo se recalcula con motivo registrado (`promiseLog`). Puro: lo usan saveService (cliente), las acciones del
// portal (servidor) y las pruebas.
import { serviceLineOf } from './bodywork';
import { addBusinessDaysMX, businessDaysBetweenMX, type BusinessDayOptions } from './business-days';
import { PROMO } from './constants/business';
import { isDayKey, mxDayKey, parseAnyDate } from './date-mx';

export const PROMISE_BUSINESS_DAYS: number = PROMO.maxBusinessDays;

/** Estados a los que llega una cotización que el cliente ya autorizó (agendó la cita o dejó el vehículo). */
export const AUTHORIZED_STATUSES = ['Agendado', 'En Taller'] as const;

export const MAX_EXTRA_BUSINESS_DAYS = 60;
export const MIN_RESCHEDULE_REASON = 5;

export interface ServicePromiseFields {
  /** Instante de la autorización (ISO). */
  promiseStartedAt: string;
  /** Día comprometido en CDMX ('yyyy-MM-dd'). */
  promisedDeliveryDate: string;
  promisedBusinessDays: number;
}

export interface PromiseLogEntry {
  at: string;
  byUid: string | null;
  byName: string | null;
  reason: string;
  previousDate: string | null;
  /** null: la fecha se retiró porque la orden volvió a cotización (el cliente canceló su cita). */
  newDate: string | null;
  extraBusinessDays: number;
}

/** Registro de una fecha compromiso retirada: la orden volvió a cotización y la siguiente autorización fija otra. */
export function promiseWithdrawalEntry(args: {
  previousDate: string;
  reason: string;
  actor: PromiseActor | null;
  now: Date;
}): PromiseLogEntry {
  return {
    at: args.now.toISOString(),
    byUid: args.actor?.id ?? null,
    byName: args.actor?.name ?? null,
    reason: args.reason,
    previousDate: args.previousDate,
    newDate: null,
    extraBusinessDays: 0,
  };
}

export interface PromiseActor {
  id: string;
  name: string;
}

type PromiseRecord = {
  serviceLine?: unknown;
  promisedDeliveryDate?: unknown;
  status?: unknown;
  deliveryDateTime?: unknown;
};

export function hasPromise(record: PromiseRecord | null | undefined): boolean {
  return isDayKey(record?.promisedDeliveryDate);
}

/** La promesa que se fija al autorizar en `now`. */
export function computeServicePromise(
  now: Date,
  options: BusinessDayOptions = {},
  businessDays: number = PROMISE_BUSINESS_DAYS,
): ServicePromiseFields {
  return {
    promiseStartedAt: now.toISOString(),
    promisedDeliveryDate: addBusinessDaysMX(now, businessDays, options),
    promisedBusinessDays: businessDays,
  };
}

/** ¿Este cambio de estado fija la promesa? Solo una orden de carrocería sin promesa que pasa a un estado autorizado. */
export function shouldFixPromise(record: PromiseRecord | null | undefined, nextStatus: unknown): boolean {
  if (serviceLineOf(record) !== 'bodywork' || hasPromise(record)) return false;
  return (AUTHORIZED_STATUSES as readonly unknown[]).includes(nextStatus);
}

export class PromiseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PromiseError';
  }
}

/**
 * Recalcula la promesa con motivo (D8): la fecha actual más `extraBusinessDays` días hábiles. Devuelve la nueva fecha
 * y el registro para `promiseLog`; lanza PromiseError si falta el motivo o los días no son válidos.
 */
export function reschedulePromise(args: {
  current: string;
  extraBusinessDays: number;
  reason: string;
  actor: PromiseActor | null;
  now: Date;
  options?: BusinessDayOptions;
}): { promisedDeliveryDate: string; entry: PromiseLogEntry & { newDate: string } } {
  const reason = args.reason.trim();
  if (reason.length < MIN_RESCHEDULE_REASON) throw new PromiseError('Escribe el motivo del cambio de fecha.');
  const extra = args.extraBusinessDays;
  if (!Number.isInteger(extra) || extra < 1 || extra > MAX_EXTRA_BUSINESS_DAYS) {
    throw new PromiseError(`Los días hábiles a sumar van de 1 a ${MAX_EXTRA_BUSINESS_DAYS}.`);
  }
  if (!isDayKey(args.current)) throw new PromiseError('La orden aún no tiene fecha compromiso.');
  const promisedDeliveryDate = addBusinessDaysMX(args.current, extra, args.options);
  return {
    promisedDeliveryDate,
    entry: {
      at: args.now.toISOString(),
      byUid: args.actor?.id ?? null,
      byName: args.actor?.name ?? null,
      reason,
      previousDate: args.current,
      newDate: promisedDeliveryDate,
      extraBusinessDays: extra,
    },
  };
}

export type PromiseTone = 'on-track' | 'due-soon' | 'today' | 'late' | 'delivered-on-time' | 'delivered-late';

export interface PromiseStatus {
  tone: PromiseTone;
  label: string;
  /** Hábiles que faltan (negativo: de atraso); null en una orden entregada. */
  daysLeft: number | null;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Contador de la lista y del editor: cuánto falta para la fecha compromiso, o si se cumplió al entregar. */
export function promiseStatus(record: PromiseRecord, now: Date = new Date(), options: BusinessDayOptions = {}): PromiseStatus | null {
  if (!hasPromise(record) || record.status === 'Cancelado') return null;
  const promise = record.promisedDeliveryDate as string;

  if (record.status === 'Entregado') {
    const delivered = parseAnyDate(record.deliveryDateTime);
    if (!delivered) return null;
    const deliveredKey = mxDayKey(delivered);
    if (deliveredKey <= promise) return { tone: 'delivered-on-time', label: 'Entregada a tiempo', daysLeft: null };
    const late = -businessDaysBetweenMX(deliveredKey, promise, options);
    return {
      tone: 'delivered-late',
      label: late > 0 ? `Entregada con ${late} ${plural(late, 'día hábil', 'días hábiles')} de atraso` : 'Entregada después de la fecha',
      daysLeft: null,
    };
  }

  const today = mxDayKey(now);
  if (today === promise) return { tone: 'today', label: 'Se entrega hoy', daysLeft: 0 };
  const days = businessDaysBetweenMX(today, promise, options);
  if (today > promise) {
    const late = -days;
    return {
      tone: 'late',
      label: late > 0 ? `Atrasada ${late} ${plural(late, 'día hábil', 'días hábiles')}` : 'Fecha compromiso vencida',
      daysLeft: days,
    };
  }
  return {
    tone: days <= 1 ? 'due-soon' : 'on-track',
    label: `${plural(days, 'Falta', 'Faltan')} ${days} ${plural(days, 'día hábil', 'días hábiles')}`,
    daysLeft: days,
  };
}
