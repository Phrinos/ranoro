import { describe, expect, it } from 'vitest';
import { addBusinessDaysMX, businessDaysBetweenMX, isBusinessDayMX, lftHolidays } from '@/lib/business-days';

describe('festivos de la LFT art. 74', () => {
  it('2026: fechas fijas y lunes que se recorren', () => {
    expect(lftHolidays(2026)).toEqual([
      '2026-01-01', // 1 de enero
      '2026-02-02', // primer lunes de febrero
      '2026-03-16', // tercer lunes de marzo
      '2026-05-01',
      '2026-09-16',
      '2026-11-16', // tercer lunes de noviembre
      '2026-12-25',
    ]);
  });

  it('el 1 de octubre solo cuando hay transmisión del Ejecutivo (cada seis años desde 2024)', () => {
    expect(lftHolidays(2030)).toContain('2030-10-01');
    expect(lftHolidays(2024)).toContain('2024-10-01');
    expect(lftHolidays(2026)).not.toContain('2026-10-01');
  });

  it('domingos, festivos y cierres no son hábiles; el sábado sí', () => {
    expect(isBusinessDayMX('2026-12-05')).toBe(true); // sábado
    expect(isBusinessDayMX('2026-12-06')).toBe(false); // domingo
    expect(isBusinessDayMX('2026-12-25')).toBe(false);
    expect(isBusinessDayMX('2026-12-07', { closures: ['2026-12-07'] })).toBe(false);
    expect(() => isBusinessDayMX('7/12/2026')).toThrow();
  });
});

describe('addBusinessDaysMX', () => {
  it('viernes + 7 con sábados hábiles: el sábado de la semana siguiente', () => {
    expect(addBusinessDaysMX('2026-12-04', 7)).toBe('2026-12-12');
  });

  it('salta el 16 de septiembre', () => {
    expect(addBusinessDaysMX('2026-09-15', 1)).toBe('2026-09-17');
    expect(addBusinessDaysMX('2026-09-14', 7)).toBe('2026-09-23');
  });

  it('salta el 25 de diciembre', () => {
    expect(addBusinessDaysMX('2026-12-24', 1)).toBe('2026-12-26');
    expect(addBusinessDaysMX('2026-12-21', 7)).toBe('2026-12-30');
  });

  it('salta el 1 de enero y cruza de año', () => {
    expect(addBusinessDaysMX('2026-12-31', 1)).toBe('2027-01-02');
    expect(addBusinessDaysMX('2026-12-28', 7)).toBe('2027-01-06');
  });

  it('salta el tercer lunes de noviembre (no el 20)', () => {
    expect(addBusinessDaysMX('2026-11-14', 1)).toBe('2026-11-17');
    expect(addBusinessDaysMX('2026-11-13', 7)).toBe('2026-11-23');
  });

  it('respeta los cierres configurables del taller', () => {
    expect(addBusinessDaysMX('2026-12-04', 7, { closures: ['2026-12-07'] })).toBe('2026-12-14');
  });

  it('un instante cuenta desde su día en CDMX, no desde el UTC (23:30 del jueves)', () => {
    // 2026-12-04T05:30Z es jueves 3 de diciembre, 23:30 en CDMX.
    expect(addBusinessDaysMX(new Date('2026-12-04T05:30:00Z'), 7)).toBe('2026-12-11');
    expect(addBusinessDaysMX(new Date('2026-12-04T18:00:00Z'), 7)).toBe('2026-12-12');
  });

  it('desde un domingo el primer día hábil es el lunes; 0 días es el mismo día', () => {
    expect(addBusinessDaysMX('2026-12-06', 1)).toBe('2026-12-07');
    expect(addBusinessDaysMX('2026-12-06', 0)).toBe('2026-12-06');
  });

  it('rechaza días negativos, fechas inválidas y cierres que no dejan días hábiles', () => {
    expect(() => addBusinessDaysMX('2026-12-04', -1)).toThrow();
    expect(() => addBusinessDaysMX('04/12/2026', 1)).toThrow();
    expect(() => addBusinessDaysMX(new Date('nope'), 1)).toThrow();
    const allYear = Array.from({ length: 800 }, (_, i) => new Date(Date.UTC(2026, 11, 5 + i)).toISOString().slice(0, 10));
    expect(() => addBusinessDaysMX('2026-12-04', 1, { closures: allYear })).toThrow();
  });
});

describe('businessDaysBetweenMX', () => {
  it('cuenta los que faltan y los de atraso', () => {
    expect(businessDaysBetweenMX('2026-12-04', '2026-12-12')).toBe(7);
    expect(businessDaysBetweenMX('2026-12-12', '2026-12-12')).toBe(0);
    expect(businessDaysBetweenMX('2026-12-14', '2026-12-12')).toBe(-1); // lunes, la promesa era el sábado
    expect(businessDaysBetweenMX('2026-12-13', '2026-12-12')).toBe(0); // domingo: aún no hay día hábil de atraso
    expect(businessDaysBetweenMX('2026-12-24', '2026-12-28')).toBe(2); // 25 festivo, 27 domingo
  });
});
