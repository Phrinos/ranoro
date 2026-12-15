import { describe, expect, it } from 'vitest';
import { deliveryDatePatch, hasDeliveryDate, inferDeliveryDate, toDeliveryDate } from '@/lib/service-delivery-date';

const NOW = new Date('2026-12-15T20:00:00.000Z');

describe('deliveryDatePatch (la regla; la aplica denormalizeService, ver grep-gate del acta 004)', () => {
  it('Entregado sin fecha (ausente, null o vacía) recibe una', () => {
    for (const deliveryDateTime of [undefined, null, '', '   ']) {
      const patch = deliveryDatePatch({ status: 'Entregado', deliveryDateTime, serviceDate: '2026-12-10T15:00:00.000Z' }, NOW);
      expect(patch).toEqual({ deliveryDateTime: '2026-12-10T15:00:00.000Z' });
    }
  });

  it('no pisa un valor presente que no sabe leer (texto raro o el Invalid Date que deja un Timestamp en el formulario)', () => {
    for (const deliveryDateTime of ['no es fecha', new Date(Number.NaN)]) {
      expect(deliveryDatePatch({ status: 'Entregado', deliveryDateTime, serviceDate: '2026-12-10T15:00:00.000Z' }, NOW)).toBeNull();
    }
  });

  it('no toca una fecha válida ni órdenes en otro estado', () => {
    expect(deliveryDatePatch({ status: 'Entregado', deliveryDateTime: '2026-12-14T18:00:00.000Z' }, NOW)).toBeNull();
    expect(deliveryDatePatch({ status: 'Entregado', deliveryDateTime: { seconds: 1_765_000_000, nanoseconds: 0 } }, NOW)).toBeNull();
    for (const status of ['Cotizacion', 'Agendado', 'En Taller', 'Cancelado']) {
      expect(deliveryDatePatch({ status, serviceDate: '2026-12-10T15:00:00.000Z' }, NOW)).toBeNull();
    }
  });

  it('sin ninguna fecha en la orden usa ahora (el centinela serializado de serverTimestamp no cuenta)', () => {
    expect(deliveryDatePatch({ status: 'Entregado', createdAt: { _methodName: 'serverTimestamp' } }, NOW)).toEqual({
      deliveryDateTime: NOW.toISOString(),
    });
  });
});

describe('inferDeliveryDate: el cierre registrado gana sobre las fechas de alta', () => {
  const base = {
    serviceDate: '2026-11-01T15:00:00.000Z',
    receptionDateTime: '2026-11-02T15:00:00.000Z',
    createdAt: { seconds: Date.parse('2026-10-31T15:00:00Z') / 1000, nanoseconds: 0 },
  };

  it('completedAt, luego closedAt, luego el ÚLTIMO pago, luego serviceDate, recepción y alta', () => {
    const payments = [{ date: '2026-11-05T17:00:00.000Z' }, { date: '2026-11-07T19:00:00.000Z' }, { date: 'basura' }];
    expect(inferDeliveryDate({ ...base, payments, closedAt: '2026-11-08T10:00:00.000Z', completedAt: '2026-11-09T10:00:00.000Z' })).toMatchObject({ source: 'completedAt' });
    expect(inferDeliveryDate({ ...base, payments, closedAt: '2026-11-08T10:00:00.000Z' })).toMatchObject({ source: 'closedAt' });
    const byPayment = inferDeliveryDate({ ...base, payments });
    expect(byPayment?.source).toBe('payments');
    expect(byPayment?.date.toISOString()).toBe('2026-11-07T19:00:00.000Z');
    expect(inferDeliveryDate({ ...base, payments: [{ method: 'Efectivo' }] })?.source).toBe('serviceDate');
    expect(inferDeliveryDate({ receptionDateTime: base.receptionDateTime, createdAt: base.createdAt })?.source).toBe('receptionDateTime');
    expect(inferDeliveryDate({ createdAt: base.createdAt })).toMatchObject({ source: 'createdAt' });
    expect(inferDeliveryDate({})).toBeNull();
  });

  it("'yyyy-MM-dd' suelto es la medianoche de CDMX", () => {
    expect(toDeliveryDate('2026-11-01')?.toISOString()).toBe('2026-11-01T06:00:00.000Z');
  });

  it('Timestamp con toDate(), {_seconds} y milisegundos', () => {
    const d = new Date('2026-11-03T12:00:00.000Z');
    expect(toDeliveryDate({ toDate: () => d })).toEqual(d);
    expect(toDeliveryDate({ _seconds: d.getTime() / 1000 })).toEqual(d);
    expect(toDeliveryDate(d.getTime())).toEqual(d);
    expect(hasDeliveryDate({ deliveryDateTime: d })).toBe(true);
    expect(hasDeliveryDate({ deliveryDateTime: null })).toBe(false);
  });
});
