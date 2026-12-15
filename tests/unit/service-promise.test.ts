import { describe, expect, it } from 'vitest';
import {
  PROMISE_BUSINESS_DAYS,
  PromiseError,
  computeServicePromise,
  promiseStatus,
  reschedulePromise,
  shouldFixPromise,
} from '@/lib/service-promise';

// Viernes 4 de diciembre de 2026, 12:00 en CDMX.
const FRIDAY_NOON = new Date('2026-12-04T18:00:00Z');

describe('computeServicePromise', () => {
  it('7 días hábiles (D8) desde el ingreso, con el instante en ISO', () => {
    expect(PROMISE_BUSINESS_DAYS).toBe(7);
    expect(computeServicePromise(FRIDAY_NOON)).toEqual({
      promiseStartedAt: '2026-12-04T18:00:00.000Z',
      promisedDeliveryDate: '2026-12-12',
      promisedBusinessDays: 7,
    });
  });

  it('respeta los cierres del taller', () => {
    expect(computeServicePromise(FRIDAY_NOON, { closures: ['2026-12-12'] }).promisedDeliveryDate).toBe('2026-12-14');
  });

  it('ingreso en viernes antes de un festivo: se brincan el domingo y el lunes de ley (16-nov-2026)', () => {
    // Viernes 13-nov 17:30 CDMX; 16-nov es el tercer lunes de noviembre (LFT art. 74).
    const friday = new Date('2026-11-13T23:30:00Z');
    expect(computeServicePromise(friday).promisedDeliveryDate).toBe('2026-11-23');
    // Viernes 18-dic: el 25 de diciembre (viernes) no cuenta.
    expect(computeServicePromise(new Date('2026-12-18T18:00:00Z')).promisedDeliveryDate).toBe('2026-12-28');
  });
});

describe('shouldFixPromise', () => {
  const bodywork = { serviceLine: 'bodywork', status: 'Cotizacion' };

  it('se fija solo al ingresar: carrocería sin promesa que pasa a En Taller', () => {
    expect(shouldFixPromise(bodywork, 'En Taller')).toBe(true);
    expect(shouldFixPromise({ ...bodywork, status: 'Autorizado' }, 'En Taller')).toBe(true);
    expect(shouldFixPromise({ ...bodywork, status: 'Agendado' }, 'En Taller')).toBe(true);
  });

  it('agendar (valoración o ingreso), reagendar o autorizar con anticipo no la fijan (D8 reescrita)', () => {
    expect(shouldFixPromise(bodywork, 'Agendado')).toBe(false);
    expect(shouldFixPromise({ ...bodywork, status: 'Agendado' }, 'Agendado')).toBe(false);
    expect(shouldFixPromise(bodywork, 'Autorizado')).toBe(false);
    expect(shouldFixPromise({ ...bodywork, status: 'Autorizado' }, 'Agendado')).toBe(false);
  });

  it('no se fija en cotización, en estados finales, en mecánica ni si ya existe', () => {
    expect(shouldFixPromise(bodywork, 'Cotizacion')).toBe(false);
    expect(shouldFixPromise(bodywork, 'Entregado')).toBe(false);
    expect(shouldFixPromise(bodywork, undefined)).toBe(false);
    expect(shouldFixPromise({ status: 'Cotizacion' }, 'En Taller')).toBe(false);
    expect(shouldFixPromise({ serviceLine: 'mechanical' }, 'En Taller')).toBe(false);
    expect(shouldFixPromise({ ...bodywork, promisedDeliveryDate: '2026-12-12' }, 'En Taller')).toBe(false);
  });
});

describe('reschedulePromise', () => {
  const actor = { id: 'u1', name: 'Asesor' };

  it('suma días hábiles a la fecha vigente y deja el registro con motivo', () => {
    const out = reschedulePromise({
      current: '2026-12-12',
      extraBusinessDays: 2,
      reason: '  Refacción de importación  ',
      actor,
      now: FRIDAY_NOON,
    });
    expect(out.promisedDeliveryDate).toBe('2026-12-15');
    expect(out.entry).toEqual({
      at: '2026-12-04T18:00:00.000Z',
      byUid: 'u1',
      byName: 'Asesor',
      reason: 'Refacción de importación',
      previousDate: '2026-12-12',
      newDate: '2026-12-15',
      extraBusinessDays: 2,
    });
  });

  it('sin motivo, con días fuera de rango o sin promesa no recalcula', () => {
    const base = { current: '2026-12-12', extraBusinessDays: 1, reason: 'Motivo válido', actor, now: FRIDAY_NOON };
    expect(() => reschedulePromise({ ...base, reason: '  ' })).toThrow(PromiseError);
    expect(() => reschedulePromise({ ...base, extraBusinessDays: 0 })).toThrow(PromiseError);
    expect(() => reschedulePromise({ ...base, extraBusinessDays: 1.5 })).toThrow(PromiseError);
    expect(() => reschedulePromise({ ...base, extraBusinessDays: 61 })).toThrow(PromiseError);
    expect(() => reschedulePromise({ ...base, current: '' })).toThrow(PromiseError);
  });
});

describe('promiseStatus', () => {
  const open = { serviceLine: 'bodywork', status: 'En Taller', promisedDeliveryDate: '2026-12-12' };

  it('cuenta los días hábiles que faltan', () => {
    expect(promiseStatus(open, FRIDAY_NOON)).toEqual({ tone: 'on-track', label: 'Faltan 7 días hábiles', daysLeft: 7 });
    // Viernes 11: falta el sábado 12.
    expect(promiseStatus(open, new Date('2026-12-11T18:00:00Z'))).toEqual({ tone: 'due-soon', label: 'Falta 1 día hábil', daysLeft: 1 });
    expect(promiseStatus(open, new Date('2026-12-12T18:00:00Z'))?.tone).toBe('today');
  });

  it('marca el atraso en días hábiles (el domingo aún no suma)', () => {
    expect(promiseStatus(open, new Date('2026-12-13T18:00:00Z'))).toEqual({
      tone: 'late',
      label: 'Fecha compromiso vencida',
      daysLeft: 0,
    });
    expect(promiseStatus(open, new Date('2026-12-15T18:00:00Z'))).toEqual({
      tone: 'late',
      label: 'Atrasada 2 días hábiles',
      daysLeft: -2,
    });
  });

  it('al entregar dice si se cumplió (por el día de CDMX de la entrega)', () => {
    const delivered = { ...open, status: 'Entregado' };
    // 13 de diciembre 03:00 UTC = 12 de diciembre 21:00 en CDMX: a tiempo.
    expect(promiseStatus({ ...delivered, deliveryDateTime: '2026-12-13T03:00:00Z' })?.tone).toBe('delivered-on-time');
    expect(promiseStatus({ ...delivered, deliveryDateTime: '2026-12-14T18:00:00Z' })).toEqual({
      tone: 'delivered-late',
      label: 'Entregada con 1 día hábil de atraso',
      daysLeft: null,
    });
  });

  it('sin promesa o cancelada no muestra contador', () => {
    expect(promiseStatus({ status: 'En Taller' }, FRIDAY_NOON)).toBeNull();
    expect(promiseStatus({ ...open, status: 'Cancelado' }, FRIDAY_NOON)).toBeNull();
  });
});
