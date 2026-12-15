import { describe, expect, it } from 'vitest';
import {
  APPOINTMENT_SLOTS,
  appointmentInstant,
  appointmentParts,
  availableSlots,
  buildAppointmentSlots,
  checkAppointmentInstant,
  firstAvailableDay,
  isAppointmentDay,
  slotForInstant,
} from '@/lib/appointment-slots';

describe('rondas de cita (D4)', () => {
  it('van de la apertura a la última hora que termina antes del cierre', () => {
    expect(APPOINTMENT_SLOTS).toEqual(['12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
    expect(buildAppointmentSlots('08:30', '10:00')).toEqual(['08:30']);
    expect(buildAppointmentSlots('12:00', '12:30')).toEqual([]);
  });

  it('el instante se arma en hora de CDMX aunque la máquina corra en UTC', () => {
    expect(appointmentInstant('2027-01-12', '12:00').toISOString()).toBe('2027-01-12T18:00:00.000Z');
    expect(appointmentParts(new Date('2027-01-13T01:00:00.000Z'))).toEqual({ dayKey: '2027-01-12', time: '19:00' });
  });

  it('agrupa por ronda: la última que empezó a esa hora o antes; antes de abrir no hay ronda', () => {
    expect(slotForInstant(appointmentInstant('2027-01-12', '13:45'))).toBe('13:00');
    expect(slotForInstant(appointmentInstant('2027-01-12', '19:59'))).toBe('19:00');
    expect(slotForInstant(appointmentInstant('2027-01-12', '08:30'))).toBeNull();
  });

  it('no hay citas en domingo, festivo de la LFT ni cierre del taller', () => {
    expect(isAppointmentDay('2027-01-10')).toBe(false); // domingo
    expect(isAppointmentDay('2026-12-25')).toBe(false); // Navidad
    expect(isAppointmentDay('2027-01-12', { closures: ['2027-01-12'] })).toBe(false);
    expect(isAppointmentDay('2027-01-16')).toBe(true); // sábado
    expect(isAppointmentDay('no-es-dia')).toBe(false);
  });

  it('hoy solo ofrece las rondas que no han empezado; un día sin servicio no ofrece ninguna', () => {
    const now = appointmentInstant('2027-01-12', '15:30');
    expect(availableSlots('2027-01-12', { now })).toEqual(['16:00', '17:00', '18:00', '19:00']);
    expect(availableSlots('2027-01-13', { now })).toHaveLength(8);
    expect(availableSlots('2027-01-10', { now })).toEqual([]);
    expect(availableSlots('2027-01-11', { now })).toEqual([]); // ayer
  });

  it('el primer día libre salta lo que ya pasó, los domingos y los cierres', () => {
    const sabadoNoche = appointmentInstant('2027-01-16', '19:30');
    expect(firstAvailableDay({ now: sabadoNoche })).toBe('2027-01-18');
    expect(firstAvailableDay({ now: sabadoNoche, closures: ['2027-01-18'] })).toBe('2027-01-19');
  });
});

describe('checkAppointmentInstant (lo que valida la Server Action del portal)', () => {
  const now = appointmentInstant('2027-01-12', '15:30');

  it('acepta una ronda futura de un día hábil', () => {
    expect(checkAppointmentInstant(appointmentInstant('2027-01-13', '12:00').toISOString(), { now })).toEqual({
      ok: true,
      dayKey: '2027-01-13',
      time: '12:00',
    });
  });

  it('rechaza basura, el pasado, fuera de horario, a media ronda, domingos, festivos y cierres', () => {
    const reject = (v: unknown, closures: string[] = []) => checkAppointmentInstant(v, { now, closures }).ok;
    expect(reject('no-es-fecha')).toBe(false);
    expect(reject('')).toBe(false);
    expect(reject(42)).toBe(false);
    expect(reject(appointmentInstant('2027-01-12', '15:00').toISOString())).toBe(false);
    expect(reject(appointmentInstant('2027-01-13', '08:30').toISOString())).toBe(false);
    expect(reject(appointmentInstant('2027-01-13', '20:00').toISOString())).toBe(false);
    expect(reject(appointmentInstant('2027-01-13', '12:30').toISOString())).toBe(false);
    expect(reject(appointmentInstant('2027-01-17', '12:00').toISOString())).toBe(false);
    expect(reject(appointmentInstant('2027-02-01', '12:00').toISOString())).toBe(false); // primer lunes de febrero
    expect(reject(appointmentInstant('2027-01-13', '12:00').toISOString(), ['2027-01-13'])).toBe(false);
    expect(reject(new Date(appointmentInstant('2027-01-13', '12:00').getTime() + 1500).toISOString())).toBe(false);
  });

  it('no acepta citas a más de 180 días', () => {
    expect(checkAppointmentInstant(appointmentInstant('2027-07-12', '12:00').toISOString(), { now }).ok).toBe(false);
    expect(checkAppointmentInstant(appointmentInstant('2027-07-10', '12:00').toISOString(), { now }).ok).toBe(true);
  });
});
