import { describe, expect, it, vi } from 'vitest';
import type { ServiceRecord } from '@/types';

vi.mock('firebase/firestore', () => ({}));
vi.mock('@/lib/firebaseClient', () => ({ db: {} }));

const { dayQueryBounds, historyPresetRange, historyQueryBounds, isActiveOnDay, isOnMxDay, isoBounds } = await import(
  '@/lib/services/service-search.service'
);
const { dayKeyFromPickerDate, mxDayRange } = await import('@/lib/date-mx');

const keysOf = (r: { from: Date; to: Date }) => [dayKeyFromPickerDate(r.from), dayKeyFromPickerDate(r.to)];
const svc = (over: Partial<ServiceRecord>): ServiceRecord => ({ id: 'x', serviceItems: [], ...over }) as ServiceRecord;

describe('límites de consulta en días de CDMX (SRV-30)', () => {
  it('la suite corre en UTC: un cálculo con la zona del navegador fallaría aquí', () => {
    expect(new Date('2026-12-16T05:30:00Z').getTimezoneOffset()).toBe(0);
  });

  it('el día de CDMX va de 06:00Z a 05:59:59.999Z del día siguiente', () => {
    expect(dayQueryBounds('2026-12-15')).toEqual({
      startIso: '2026-12-15T06:00:00.000Z',
      endIso: '2026-12-16T05:59:59.999Z',
    });
  });

  it('la medianoche del día siguiente cae en un solo día al comparar strings con >= y <=', () => {
    const midnight = '2026-12-16T06:00:00.000Z';
    const today = dayQueryBounds('2026-12-15');
    const tomorrow = dayQueryBounds('2026-12-16');
    const inside = (iso: string, b: { startIso: string; endIso: string }) => iso >= b.startIso && iso <= b.endIso;
    expect(inside(midnight, today)).toBe(false);
    expect(inside(midnight, tomorrow)).toBe(true);
    expect(inside('2026-12-16T05:59:59.999Z', today)).toBe(true);
    // Un ISO viejo sin milisegundos al inicio del día también entra.
    expect(inside('2026-12-15T06:00:00Z', today)).toBe(true);
  });

  it('isoBounds resta 1 ms al final exclusivo', () => {
    expect(isoBounds(mxDayRange('2026-12-31')).endIso).toBe('2027-01-01T05:59:59.999Z');
  });

  it('el rango del selector (fechas locales de inicio y fin de día) se toma como días de CDMX', () => {
    const from = new Date(2026, 11, 14, 0, 0, 0, 0);
    const to = new Date(2026, 11, 19, 23, 59, 59, 999);
    // Con la zona del navegador (aquí UTC) el final quedaba en 23:59:59.999Z y se perdían las 6 horas de la noche.
    expect(historyQueryBounds({ from, to })).toEqual({
      startIso: '2026-12-14T06:00:00.000Z',
      endIso: '2026-12-20T05:59:59.999Z',
    });
  });

  it('sin final es un solo día; invertido se ordena; sin inicio no hay consulta', () => {
    expect(historyQueryBounds({ from: new Date(2026, 11, 15, 12) })).toEqual(dayQueryBounds('2026-12-15'));
    expect(historyQueryBounds({ from: new Date(2026, 11, 19, 12), to: new Date(2026, 11, 14, 12) })).toEqual(
      historyQueryBounds({ from: new Date(2026, 11, 14, 12), to: new Date(2026, 11, 19, 12) })
    );
    expect(historyQueryBounds(undefined)).toBeNull();
    expect(historyQueryBounds({})).toBeNull();
  });
});

describe('atajos del historial (SRV-30)', () => {
  const lateTuesday = new Date('2026-12-16T05:30:00Z'); // martes 15 a las 23:30 en CDMX; en UTC ya es miércoles 16

  it('«Hoy» es el día de CDMX, no el UTC', () => {
    expect(keysOf(historyPresetRange('today', lateTuesday))).toEqual(['2026-12-15', '2026-12-15']);
  });

  it.each([
    ['lunes', '2026-12-14T18:00:00Z'],
    ['martes noche', '2026-12-16T05:30:00Z'],
    ['sábado', '2026-12-19T18:00:00Z'],
    ['domingo', '2026-12-20T18:00:00Z'],
  ])('«Esta semana» va de lunes a sábado (%s)', (_label, iso) => {
    expect(keysOf(historyPresetRange('week', new Date(iso)))).toEqual(['2026-12-14', '2026-12-19']);
  });

  it('«Este mes» y «Mes pasado» en meses de CDMX', () => {
    expect(keysOf(historyPresetRange('month', lateTuesday))).toEqual(['2026-12-01', '2026-12-31']);
    expect(keysOf(historyPresetRange('lastMonth', lateTuesday))).toEqual(['2026-11-01', '2026-11-30']);
    // 31-dic 23:30 CDMX: en UTC ya es enero, pero el mes del taller sigue siendo diciembre.
    expect(keysOf(historyPresetRange('month', new Date('2027-01-01T05:30:00Z')))).toEqual(['2026-12-01', '2026-12-31']);
    expect(keysOf(historyPresetRange('lastMonth', new Date('2027-01-01T06:30:00Z')))).toEqual(['2026-12-01', '2026-12-31']);
    expect(keysOf(historyPresetRange('lastMonth', new Date('2028-03-10T18:00:00Z')))).toEqual(['2028-02-01', '2028-02-29']);
  });

  it('el atajo pinta en el selector el mismo día que consulta', () => {
    const r = historyPresetRange('today', lateTuesday);
    expect(historyQueryBounds(r)).toEqual(dayQueryBounds('2026-12-15'));
  });
});

describe('lista del día (SRV-30)', () => {
  it('isOnMxDay compara llaves de día de CDMX', () => {
    expect(isOnMxDay('2026-12-16T05:30:00.000Z', '2026-12-15')).toBe(true);
    expect(isOnMxDay('2026-12-16T05:30:00.000Z', '2026-12-16')).toBe(false);
    expect(isOnMxDay({ seconds: Date.parse('2026-12-15T06:00:00Z') / 1000 }, '2026-12-15')).toBe(true);
    expect(isOnMxDay(null, '2026-12-15')).toBe(false);
    expect(isOnMxDay('no es fecha', '2026-12-15')).toBe(false);
  });

  it('en taller siempre; agendada y entregada solo si son de ese día; cotización nunca', () => {
    const day = '2026-12-15';
    expect(isActiveOnDay(svc({ status: 'En Taller' }), day)).toBe(true);
    // Autorizada (anticipo pagado, Corte 21): abierta sin fecha, esperando pintura y piezas.
    expect(isActiveOnDay(svc({ status: 'Autorizado' }), day)).toBe(true);
    expect(isActiveOnDay(svc({ status: 'Agendado', appointmentDateTime: '2026-12-16T05:30:00.000Z' }), day)).toBe(true);
    expect(isActiveOnDay(svc({ status: 'Agendado', appointmentDateTime: '2026-12-16T06:00:00.000Z' }), day)).toBe(false);
    expect(isActiveOnDay(svc({ status: 'Agendado' }), day)).toBe(false);
    expect(isActiveOnDay(svc({ status: 'Entregado', deliveryDateTime: '2026-12-15T06:00:00.000Z' }), day)).toBe(true);
    expect(isActiveOnDay(svc({ status: 'Entregado', deliveryDateTime: '2026-12-15T05:59:59.000Z' }), day)).toBe(false);
    expect(isActiveOnDay(svc({ status: 'Cotizacion', serviceDate: '2026-12-15T18:00:00.000Z' }), day)).toBe(false);
    expect(isActiveOnDay(svc({ status: 'Cancelado', deliveryDateTime: '2026-12-15T18:00:00.000Z' }), day)).toBe(false);
  });
});
