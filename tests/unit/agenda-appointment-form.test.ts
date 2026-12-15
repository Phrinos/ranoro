import { describe, expect, it } from 'vitest';
import { buildAppointmentWrite, type AppointmentFormInput } from '@/app/(app)/agenda/lib/appointment-form';
import { buildVehicleIdentifier, parseVehicleIdentifier } from '@/app/(app)/agenda/lib/vehicle-identifier';

const base = (extra: Partial<AppointmentFormInput> = {}): AppointmentFormInput => ({
  isEdit: false,
  vehicle: null,
  plate: 'abc-123-d',
  temp: { make: 'Nissan', model: 'Versa', year: '2019', ownerName: 'Ana', ownerPhone: '6181234567' },
  dayKey: '2027-01-12',
  time: '13:00',
  status: 'Pendiente',
  serviceType: '',
  notes: '',
  quoteId: null,
  ...extra,
});

const registered = {
  id: 'veh-1',
  licensePlate: 'XYZ987A',
  make: 'Mazda',
  model: '3',
  year: 2020,
  ownerName: 'Luis',
  ownerPhone: '6180000000',
};

describe('guardar una cita (AUTH-09)', () => {
  it('guarda la hora en CDMX y el vehículo temporal con marca, modelo y año', () => {
    const w = buildAppointmentWrite(base());
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    expect(w.data).toMatchObject({
      vehicleId: 'temporal',
      licensePlate: 'ABC123D',
      vehicleIdentifier: 'Nissan Versa 2019 – ABC123D',
      vehicleMake: 'Nissan',
      vehicleModel: 'Versa',
      vehicleYear: '2019',
      ownerName: 'Ana',
      appointmentDateTime: '2027-01-12T19:00:00.000Z',
    });
    expect(w.clear).toEqual([]);
  });

  it('al crear, lo vacío no se escribe', () => {
    const w = buildAppointmentWrite(base({ temp: { make: '', model: '', year: '', ownerName: '', ownerPhone: '' } }));
    if (!w.ok) throw new Error(w.error);
    expect(w.data.vehicleIdentifier).toBe('Automóvil – ABC123D');
    for (const f of ['notes', 'serviceTypeLabels', 'relatedQuoteId', 'ownerName', 'vehicleMake']) {
      expect(w.data).not.toHaveProperty(f);
    }
  });

  it('al editar, lo que el usuario vació se borra (notas, categoría, teléfono, cotización)', () => {
    const w = buildAppointmentWrite(
      base({ isEdit: true, temp: { make: 'Nissan', model: 'Versa', year: '2019', ownerName: 'Ana', ownerPhone: '' } })
    );
    if (!w.ok) throw new Error(w.error);
    expect(w.clear.sort()).toEqual(['notes', 'ownerPhone', 'relatedQuoteId', 'serviceTypeLabels']);
    expect(w.data).not.toHaveProperty('ownerPhone');
  });

  it('«Ninguna cotización» desvincula; una elegida se guarda', () => {
    const none = buildAppointmentWrite(base({ vehicle: registered, quoteId: null }));
    if (!none.ok) throw new Error(none.error);
    expect(none.data).not.toHaveProperty('relatedQuoteId');
    const one = buildAppointmentWrite(base({ vehicle: registered, quoteId: 'cot-9', isEdit: true }));
    if (!one.ok) throw new Error(one.error);
    expect(one.data.relatedQuoteId).toBe('cot-9');
    expect(one.clear).not.toContain('relatedQuoteId');
  });

  it('con vehículo registrado usa sus datos y borra los del temporal al editar', () => {
    const w = buildAppointmentWrite(base({ vehicle: registered, isEdit: true, notes: '  Golpe en salpicadera ', serviceType: 'Pintura' }));
    if (!w.ok) throw new Error(w.error);
    expect(w.data).toMatchObject({
      vehicleId: 'veh-1',
      licensePlate: 'XYZ987A',
      vehicleIdentifier: 'Mazda 3 2020 – XYZ987A',
      ownerName: 'Luis',
      ownerPhone: '6180000000',
      notes: 'Golpe en salpicadera',
      serviceTypeLabels: ['Pintura'],
    });
    expect(w.clear.sort()).toEqual(['relatedQuoteId', 'vehicleMake', 'vehicleModel', 'vehicleYear']);
  });

  it('rechaza domingo, festivos y cierres; al editar sin mover el día se conserva', () => {
    expect(buildAppointmentWrite(base({ dayKey: '2027-01-10' })).ok).toBe(false);
    expect(buildAppointmentWrite(base({ dayKey: '2027-01-01' })).ok).toBe(false);
    expect(buildAppointmentWrite(base({ closures: ['2027-01-12'] })).ok).toBe(false);
    expect(buildAppointmentWrite(base({ isEdit: true, dayKey: '2027-01-10', originalDayKey: '2027-01-10' })).ok).toBe(true);
  });

  it('solo acepta rondas de D4, salvo la hora que ya tenía la cita al editarla', () => {
    expect(buildAppointmentWrite(base({ time: '08:30' })).ok).toBe(false);
    const kept = buildAppointmentWrite(base({ isEdit: true, time: '08:30', originalTime: '08:30' }));
    if (!kept.ok) throw new Error(kept.error);
    expect(kept.data.appointmentDateTime).toBe('2027-01-12T14:30:00.000Z');
  });

  it('exige una placa de al menos 3 caracteres', () => {
    expect(buildAppointmentWrite(base({ plate: ' a-1 ' }))).toEqual({
      ok: false,
      error: 'Ingresa la placa del vehículo (al menos 3 letras o números).',
    });
  });
});

describe('identificador de vehículo de las citas viejas', () => {
  it('saca marca, modelo, año y placa', () => {
    expect(parseVehicleIdentifier('Nissan Versa Advance 2019 – ABC-123-D')).toEqual({
      make: 'Nissan',
      model: 'Versa Advance',
      year: '2019',
      plate: 'ABC-123-D',
    });
    expect(parseVehicleIdentifier('Automóvil – ABC123')).toEqual({ make: '', model: '', year: '', plate: 'ABC123' });
    expect(parseVehicleIdentifier('Ford Lobo – XYZ')).toEqual({ make: 'Ford', model: 'Lobo', year: '', plate: 'XYZ' });
    expect(parseVehicleIdentifier(undefined)).toEqual({ make: '', model: '', year: '', plate: '' });
  });

  it('ida y vuelta', () => {
    const id = buildVehicleIdentifier({ make: 'Chevrolet', model: 'Aveo', year: 2015 }, 'DZT591');
    expect(id).toBe('Chevrolet Aveo 2015 – DZT591');
    expect(parseVehicleIdentifier(id)).toEqual({ make: 'Chevrolet', model: 'Aveo', year: '2015', plate: 'DZT591' });
  });
});
