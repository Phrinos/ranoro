// Lógica pura de scripts/cancelar-citas-vencidas.ts y scripts/sincronizar-ultimo-servicio.ts (Corte 18, CAT-07 y CAT-09).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  camposDeCancelacion,
  clasificarCitaVencida,
  planearUltimoServicio,
  ultimaEntregaPorVehiculo,
  vehiculosConEntregaSinFecha,
} from '../../scripts/lib/mantenimiento';

const ahora = new Date('2026-12-15T18:00:00.000Z');
const cita = (extra: Record<string, unknown> = {}) => ({ status: 'Agendado', appointmentDateTime: '2026-10-01T16:00:00.000Z', ...extra });

describe('clasificarCitaVencida', () => {
  it('cancela una cita vieja sin dinero', () => {
    expect(clasificarCitaVencida(cita(), ahora)).toEqual({ cancelable: true });
  });
  it('respeta el plazo', () => {
    expect(clasificarCitaVencida(cita({ appointmentDateTime: '2026-12-01T16:00:00.000Z' }), ahora)).toEqual({ cancelable: false, motivo: 'reciente' });
    expect(clasificarCitaVencida(cita({ appointmentDateTime: '2026-12-01T16:00:00.000Z' }), ahora, { dias: 10 })).toEqual({ cancelable: true });
  });
  it.each([
    ['no_agendado', { status: 'En Taller' }],
    ['sin_fecha', { appointmentDateTime: 'basura' }],
    ['con_pagos', { payments: [{ amount: 100 }] }],
    ['con_anticipo', { depositAmount: 500 }],
    ['con_factura', { invoiceId: 'inv_1' }],
    ['con_factura', { invoicingAttemptKey: 'k' }],
  ])('no toca: %s', (motivo, extra) => {
    expect(clasificarCitaVencida(cita(extra), ahora)).toEqual({ cancelable: false, motivo });
  });
  it('un CFDI cancelado no impide cancelar; con caja ligada sí', () => {
    expect(clasificarCitaVencida(cita({ invoiceId: 'i', invoiceStatus: 'canceled' }), ahora).cancelable).toBe(true);
    expect(clasificarCitaVencida(cita(), ahora, { movimientosDeCaja: 1 })).toEqual({ cancelable: false, motivo: 'con_caja' });
  });
  it('deja la firma y el estado previo al cancelar', () => {
    expect(camposDeCancelacion(cita(), 'm', '2026-12-15T00:00:00.000Z', { uid: 'claudio', name: 'Cambios de Claudio' })).toEqual({
      status: 'Cancelado', cancellationReason: 'm', cancellationTimestamp: '2026-12-15T00:00:00.000Z', cancelledByUid: 'claudio', cancelledByName: 'Cambios de Claudio', previousStatus: 'Agendado',
    });
  });
});

describe('último servicio de un vehículo', () => {
  const ordenes = [
    { vehicleId: 'v1', status: 'Entregado', deliveryDateTime: '2026-11-01T10:00:00.000Z' },
    { vehicleId: 'v1', status: 'Entregado', deliveryDateTime: '2026-12-01T10:00:00.000Z' },
    { vehicleId: 'v1', status: 'Agendado', appointmentDateTime: '2027-01-01T10:00:00.000Z', deliveryDateTime: '2027-01-01T10:00:00.000Z' },
    { vehicleId: 'v1', status: 'Cancelado', deliveryDateTime: '2026-12-10T10:00:00.000Z' },
    { vehicleId: 'v2', status: 'Entregado' },
    { vehicleId: 'v3', status: 'Cotizacion', deliveryDateTime: '2026-12-02T10:00:00.000Z' },
  ];
  it('solo cuenta Entregado con deliveryDateTime', () => {
    const m = ultimaEntregaPorVehiculo(ordenes);
    expect([...m.keys()]).toEqual(['v1']);
    expect(m.get('v1')?.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });
  it('planea cambios, salta lo correcto y no toca fechas sin entregas', () => {
    const ult = ultimaEntregaPorVehiculo(ordenes);
    const plan = planearUltimoServicio([
      { id: 'v1', lastServiceDate: '2027-01-01T10:00:00.000Z' },
      { id: 'v3', lastServiceDate: '2026-12-02T10:00:00.000Z' },
      { id: 'v4', lastServiceDate: undefined },
    ], ult);
    expect(plan.cambios).toEqual([{ id: 'v1', antes: '2027-01-01T10:00:00.000Z', despues: '2026-12-01T10:00:00.000Z' }]);
    expect(plan.sinEntregas).toEqual(['v3']);
    const otra = planearUltimoServicio([{ id: 'v1', lastServiceDate: '2026-12-01T10:00:00.000Z' }], ult);
    expect(otra).toEqual({ cambios: [], sinEntregas: [], entregaSinFecha: [], formatoNoTexto: [], correctos: 1 });
  });
  it('un vehículo con una entrega sin fecha no retrocede a la entrega fechada anterior', () => {
    const conHueco = [
      { vehicleId: 'v1', status: 'Entregado', deliveryDateTime: '2025-03-01T18:00:00.000Z' },
      { vehicleId: 'v1', status: 'Entregado', serviceDate: '2026-11-20T16:00:00.000Z' },
    ];
    const sinFecha = vehiculosConEntregaSinFecha(conHueco);
    expect([...sinFecha]).toEqual(['v1']);
    const plan = planearUltimoServicio(
      [{ id: 'v1', lastServiceDate: '2026-11-20T16:00:00.000Z' }],
      ultimaEntregaPorVehiculo(conHueco),
      sinFecha,
    );
    expect(plan.cambios).toEqual([]);
    expect(plan.entregaSinFecha).toEqual(['v1']);
  });
  it('una fecha actual que no es texto no se cambia: la reversa no podría restaurarla', () => {
    const ult = ultimaEntregaPorVehiculo([{ vehicleId: 'v2', status: 'Entregado', deliveryDateTime: '2026-12-01T10:00:00.000Z' }]);
    const timestamp = { seconds: 1_763_000_000, nanoseconds: 0, toDate: () => new Date(1_763_000_000_000) };
    const plan = planearUltimoServicio([{ id: 'v2', lastServiceDate: timestamp }], ult);
    expect(plan.cambios).toEqual([]);
    expect(plan.formatoNoTexto).toEqual(['v2']);
  });
});

describe('guarda de carril en scripts/*.ts', () => {
  it('todo script ejecutable de scripts/ protege contra correr en producción desde un carril', () => {
    const dir = join(process.cwd(), 'scripts');
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts')).sort();
    expect(files.length).toBeGreaterThan(10);
    const sinGuarda = files.filter((f) => {
      const src = readFileSync(join(dir, f), 'utf8');
      return !/\b(iniciarFirestore|guardaDeCarril)\s*\(/.test(src) && !src.includes('RANORO_CARRIL_A_PRODUCCION');
    });
    expect(sinGuarda).toEqual([]);
  });
});
