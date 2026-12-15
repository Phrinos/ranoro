import { describe, expect, it } from 'vitest';
import type { Appointment, ServiceRecord } from '@/types';
import { appointmentInstant } from '@/lib/appointment-slots';
import {
  agendaWindow,
  buildAgendaEntries,
  countUnconfirmed,
  countVehicles,
  entryMatches,
  groupDay,
  slotOfTime,
  vehicleKeyOf,
  vehiclesByDay,
} from '@/app/(app)/agenda/lib/agenda-entries';

const DAY = '2027-01-12'; // martes
const at = (time: string, day = DAY) => appointmentInstant(day, time).toISOString();

const apt = (id: string, extra: Partial<Appointment> = {}): Appointment => ({
  id,
  vehicleId: `veh-${id}`,
  licensePlate: `PL-${id}`,
  appointmentDateTime: at('12:00'),
  status: 'Pendiente',
  ...extra,
});

const svc = (id: string, extra: Partial<ServiceRecord> = {}): ServiceRecord => ({
  id,
  status: 'Agendado',
  serviceItems: [],
  vehicleId: `veh-${id}`,
  appointmentDateTime: at('13:00'),
  appointmentStatus: 'Sin Confirmar',
  ...extra,
});

describe('fusión de citas y órdenes Agendadas (D27, AUTH-V01)', () => {
  it('una orden Agendada del portal aparece en su día y ronda de CDMX', () => {
    const { entries, undatedServices } = buildAgendaEntries([], [svc('o1', { appointmentDateTime: at('13:30'), folio: 'RNR-00007' })]);
    expect(undatedServices).toEqual([]);
    expect(entries).toHaveLength(1);
    const [e] = entries;
    expect(e.kind).toBe('service');
    expect(e.dayKey).toBe(DAY);
    expect(e.time).toBe('13:30');
    expect(e.slot).toBe('13:00');
    expect(e.kind === 'service' && e.folio).toBe('RNR-00007');
  });

  it('una orden sin vehículo embebido toma la placa de su vehicleIdentifier', () => {
    const { entries } = buildAgendaEntries([], [svc('o2', { vehicleIdentifier: 'Nissan Versa 2018 - EMU001' })]);
    expect(entries[0].plate).toBe('EMU001');
    expect(entries[0].vehicleLabel).toBe('Nissan Versa 2018');
  });

  it('una orden sin appointmentDateTime válido no se pinta en ningún día: se cuenta aparte', () => {
    const { entries, undatedServices } = buildAgendaEntries(
      [],
      [svc('sin-fecha', { appointmentDateTime: undefined }), svc('basura', { appointmentDateTime: 'no es fecha' })]
    );
    expect(entries).toEqual([]);
    expect(undatedServices.map((s) => s.id)).toEqual(['sin-fecha', 'basura']);
  });

  it('acepta un Timestamp de Firestore en la orden', () => {
    const seconds = Date.parse(at('15:00')) / 1000;
    const { entries } = buildAgendaEntries([], [svc('ts', { appointmentDateTime: { seconds, nanoseconds: 0 } })]);
    expect(entries[0]?.slot).toBe('15:00');
  });

  it('una cita que apunta a la orden (relatedServiceId) evita duplicarla, como emu-apt-1 → emu-svc-agendado', () => {
    const { entries } = buildAgendaEntries(
      [apt('emu-apt-1', { relatedServiceId: 'emu-svc-agendado', status: 'Confirmada' })],
      [svc('emu-svc-agendado'), svc('otra')]
    );
    expect(entries.map((e) => e.key)).toEqual(['apt:emu-apt-1', 'svc:otra']);
  });

  it('también por relatedQuoteId', () => {
    const { entries } = buildAgendaEntries([apt('a', { relatedQuoteId: 'cot-1' })], [svc('cot-1')]);
    expect(entries.map((e) => e.key)).toEqual(['apt:a']);
  });

  it('una cita cancelada no oculta la orden a la que apunta', () => {
    const { entries } = buildAgendaEntries([apt('a', { relatedServiceId: 'o1', status: 'Cancelada' })], [svc('o1')]);
    expect(entries.map((e) => e.key).sort()).toEqual(['apt:a', 'svc:o1']);
  });

  it('la cita de valoración ya atendida no tapa la cita que el cliente agendó después desde el portal', () => {
    const { entries } = buildAgendaEntries(
      [
        apt('valoracion', { relatedServiceId: 'o1', status: 'Completada', appointmentDateTime: at('12:00', '2026-12-10') }),
        apt('falta', { relatedQuoteId: 'o2', status: 'No se presentó' }),
      ],
      [svc('o1', { appointmentDateTime: at('15:00', '2026-12-21') }), svc('o2')]
    );
    expect(entries.map((e) => e.key)).toEqual(['apt:valoracion', 'svc:o1', 'apt:falta', 'svc:o2']);
  });

  it('una cita abierta de otro día tampoco tapa la orden', () => {
    const { entries } = buildAgendaEntries(
      [apt('vieja', { relatedServiceId: 'o1', status: 'Confirmada', appointmentDateTime: at('12:00', '2027-01-05') })],
      [svc('o1')]
    );
    expect(entries.map((e) => e.key)).toEqual(['apt:vieja', 'svc:o1']);
  });

  it('ignora órdenes que ya no están en Agendado y citas repetidas', () => {
    const { entries } = buildAgendaEntries([apt('a'), apt('a')], [svc('o1', { status: 'En Taller' })]);
    expect(entries.map((e) => e.key)).toEqual(['apt:a']);
  });
});

describe('cupo en vehículos (D27, PIVOT-29)', () => {
  it('cuenta vehículos distintos, sin canceladas ni «No se presentó»', () => {
    const { entries } = buildAgendaEntries(
      [
        apt('a', { vehicleId: 'v1' }),
        apt('b', { vehicleId: 'v1', appointmentDateTime: at('14:00') }),
        apt('c', { vehicleId: 'v2', status: 'Cancelada' }),
        apt('d', { vehicleId: 'v3', status: 'No se presentó' }),
        apt('e', { vehicleId: 'temporal', licensePlate: 'abc-123' }),
        apt('f', { vehicleId: 'temporal', licensePlate: 'ABC123' }),
      ],
      [svc('o1', { vehicleId: 'v4' }), svc('o2', { vehicleId: 'v5', appointmentStatus: 'Cancelada' })]
    );
    expect(countVehicles(entries)).toBe(3);
    expect(vehiclesByDay(entries).get(DAY)).toBe(3);
  });

  it('sin vehículo ni placa, cada entrada cuenta como un vehículo', () => {
    expect(vehicleKeyOf('temporal', '', 'apt:x')).toBe('x:apt:x');
    expect(vehicleKeyOf('', '  ', 'svc:y')).toBe('x:svc:y');
    expect(vehicleKeyOf('v1', 'ABC', 'z')).toBe('v:v1');
  });

  it('agrupa por día de CDMX: las 19:30 en Durango siguen siendo ese día aunque en UTC ya sea mañana', () => {
    const { entries } = buildAgendaEntries([apt('noche', { appointmentDateTime: at('19:30') })], []);
    expect(entries[0].dayKey).toBe(DAY);
    expect(new Date(entries[0].instant).toISOString().slice(0, 10)).toBe('2027-01-13');
    expect(vehiclesByDay(entries).get('2027-01-13')).toBeUndefined();
  });
});

describe('rondas del día (D4, AUTH-07)', () => {
  it('cada ronda lleva todas sus citas, sin tope de 5', () => {
    const many = Array.from({ length: 7 }, (_, i) => apt(`m${i}`, { vehicleId: `v${i}` }));
    const day = groupDay(buildAgendaEntries(many, []).entries, DAY);
    expect(day.slots.map((s) => s.slot)).toEqual(['12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
    expect(day.slots[0].active).toHaveLength(7);
    expect(day.slots[0].vehicles).toBe(7);
    expect(day.slots[1].active).toEqual([]);
  });

  it('las canceladas van aparte (al final) y no cuentan', () => {
    const day = groupDay(
      buildAgendaEntries([apt('ok'), apt('x', { status: 'Cancelada', vehicleId: 'otro' })], []).entries,
      DAY
    );
    expect(day.slots[0].active.map((e) => e.key)).toEqual(['apt:ok']);
    expect(day.slots[0].inactive.map((e) => e.key)).toEqual(['apt:x']);
    expect(day.slots[0].vehicles).toBe(1);
  });

  it('las citas viejas fuera de las rondas (8:30, 20:00) van a «Otros horarios»', () => {
    const day = groupDay(
      buildAgendaEntries([apt('temprano', { appointmentDateTime: at('08:30') }), apt('tarde', { appointmentDateTime: at('20:00') })], []).entries,
      DAY
    );
    expect(day.others.active.map((e) => e.key)).toEqual(['apt:temprano', 'apt:tarde']);
    expect(day.slots.every((s) => s.active.length === 0)).toBe(true);
    expect(day.total).toBe(2);
  });

  it('la ronda contiene de su hora a la siguiente', () => {
    expect(slotOfTime('12:00')).toBe('12:00');
    expect(slotOfTime('12:59')).toBe('12:00');
    expect(slotOfTime('19:59')).toBe('19:00');
    expect(slotOfTime('20:00')).toBeNull();
    expect(slotOfTime('11:59')).toBeNull();
  });
});

describe('«Sin confirmar»', () => {
  it('suma citas Pendientes y órdenes «Sin Confirmar» desde el inicio de hoy', () => {
    const { entries } = buildAgendaEntries(
      [
        apt('p', { status: 'Pendiente' }),
        apt('ayer', { status: 'Pendiente', appointmentDateTime: at('12:00', '2027-01-11') }),
        apt('c', { status: 'Confirmada' }),
      ],
      [svc('o1'), svc('o2', { appointmentStatus: 'Confirmada' }), svc('o3', { appointmentStatus: 'Cancelada' })]
    );
    expect(countUnconfirmed(entries, appointmentInstant(DAY, '00:00'))).toBe(2);
  });
});

describe('búsqueda en el día', () => {
  it('encuentra por placa sin importar guiones, por cliente y por folio', () => {
    const { entries } = buildAgendaEntries(
      [apt('a', { licensePlate: 'DZT-591', ownerName: 'María López' })],
      [svc('o1', { folio: 'RNR-00042', customerName: 'Pedro' })]
    );
    const [a, o] = entries;
    expect(entryMatches(a, 'dzt59')).toBe(true);
    expect(entryMatches(a, 'lópez')).toBe(true);
    expect(entryMatches(a, 'rnr')).toBe(false);
    expect(entryMatches(o, 'RNR-00042')).toBe(true);
  });
});

describe('ventana del calendario (AUTH-10)', () => {
  it('el mes visible ± 7 días, en instantes de CDMX con final exclusivo', () => {
    expect(agendaWindow('2027-01')).toEqual({
      startISO: '2026-12-25T06:00:00.000Z',
      endISO: '2027-02-08T06:00:00.000Z',
    });
  });
});
