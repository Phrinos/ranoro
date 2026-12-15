import { describe, expect, it } from 'vitest';
import {
  dayKeyFromPickerDate,
  isInRange,
  monthOptions,
  mxDayKey,
  mxDayRange,
  mxDayKeysRange,
  mxMonthKey,
  mxMonthRange,
  mxYesterdayKey,
  parseAnyDate,
  pickerDateFromDayKey,
  shiftDayKey,
  shiftMonthKey,
} from '@/lib/date-mx';

describe('mxDayKey (CDMX es UTC-6 todo el año)', () => {
  it('la suite corre fuera de la zona de México (vitest.config.ts fija TZ=UTC)', () => {
    // Si la suite corriera en UTC-6, una llave calculada con la hora local pasaría estos casos por casualidad.
    expect(new Date('2026-12-16T05:30:00Z').getTimezoneOffset()).toBe(0);
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).not.toMatch(/Mexico|Monterrey|Merida|Matamoros|Chihuahua/);
  });

  it.each([
    ['2026-12-16T05:30:00Z', '2026-12-15'], // 23:30 CDMX: sigue siendo el día 15 aunque en UTC ya sea el 16
    ['2026-12-16T05:59:59Z', '2026-12-15'],
    ['2026-12-16T06:00:00Z', '2026-12-16'], // 00:00 CDMX
    ['2026-12-16T06:30:00Z', '2026-12-16'], // 00:30 CDMX
    ['2027-01-01T05:59:00Z', '2026-12-31'], // fin de año
    ['2026-07-01T05:30:00Z', '2026-06-30'], // verano: CDMX ya no usa horario de verano
  ])('%s -> %s', (iso, key) => {
    expect(mxDayKey(new Date(iso))).toBe(key);
  });

  it('mxMonthKey cruza el mes por la hora de CDMX, no la UTC', () => {
    expect(mxMonthKey(new Date('2027-01-01T05:30:00Z'))).toBe('2026-12');
    expect(mxMonthKey(new Date('2027-01-01T06:00:00Z'))).toBe('2027-01');
  });
});

describe('rangos con final exclusivo', () => {
  it('mxDayRange cubre de 00:00 a 00:00 de CDMX', () => {
    const r = mxDayRange('2026-12-15');
    expect(r.start.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-12-16T06:00:00.000Z');
    expect(isInRange(new Date('2026-12-16T05:30:00Z'), r)).toBe(true); // 23:30 CDMX
    expect(isInRange(r.end, r)).toBe(false); // el final es exclusivo
    expect(isInRange(r.start, r)).toBe(true);
    expect(isInRange(new Date('2026-12-15T05:59:59Z'), r)).toBe(false);
  });

  it('mxMonthRange cruza el año', () => {
    const r = mxMonthRange('2026-12');
    expect(r.start.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(r.end.toISOString()).toBe('2027-01-01T06:00:00.000Z');
    expect(isInRange(new Date('2027-01-01T05:59:59Z'), r)).toBe(true);
  });

  it('mxDayKeysRange incluye ambos extremos y acepta el orden invertido', () => {
    const a = mxDayKeysRange('2026-12-10', '2026-12-12');
    const b = mxDayKeysRange('2026-12-12', '2026-12-10');
    expect(a.start.toISOString()).toBe('2026-12-10T06:00:00.000Z');
    expect(a.end.toISOString()).toBe('2026-12-13T06:00:00.000Z');
    expect(b).toEqual(a);
  });

  it('isInRange rechaza nulo y fecha inválida', () => {
    const r = mxDayRange('2026-12-15');
    expect(isInRange(null, r)).toBe(false);
    expect(isInRange(undefined, r)).toBe(false);
    expect(isInRange(new Date('x'), r)).toBe(false);
  });

  it('llaves mal formadas lanzan en vez de calcular basura', () => {
    expect(() => mxDayRange('2026-12-5')).toThrow();
    expect(() => mxMonthRange('2026-1')).toThrow();
    expect(() => shiftDayKey('hoy', 1)).toThrow();
  });
});

describe('shiftDayKey / shiftMonthKey / mxYesterdayKey', () => {
  it.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2028-02-28', 1, '2028-02-29'], // bisiesto
    ['2027-02-28', 1, '2027-03-01'],
    ['2026-12-15', 0, '2026-12-15'],
    ['2026-12-15', -380, '2025-11-30'],
  ])('shiftDayKey(%s, %i) = %s', (k, d, out) => {
    expect(shiftDayKey(k, d)).toBe(out);
  });

  it.each([
    ['2026-12', 1, '2027-01'],
    ['2027-01', -1, '2026-12'],
    ['2026-12', -12, '2025-12'],
    ['2026-01', 25, '2028-02'],
  ])('shiftMonthKey(%s, %i) = %s', (k, d, out) => {
    expect(shiftMonthKey(k, d)).toBe(out);
  });

  it('ayer se calcula sobre el día de CDMX', () => {
    expect(mxYesterdayKey(new Date('2027-01-01T05:00:00Z'))).toBe('2026-12-30'); // 23:00 CDMX del 31
    expect(mxYesterdayKey(new Date('2027-01-01T07:00:00Z'))).toBe('2026-12-31');
  });
});

describe('parseAnyDate', () => {
  it('ISO con zona', () => {
    expect(parseAnyDate('2026-12-15T12:00:00.000Z')?.toISOString()).toBe('2026-12-15T12:00:00.000Z');
  });
  it("'yyyy-MM-dd' suelto es la medianoche de CDMX, no la UTC", () => {
    expect(parseAnyDate('2026-12-15')?.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    expect(parseAnyDate(' 2026-12-15 ')?.toISOString()).toBe('2026-12-15T06:00:00.000Z');
  });
  it('Date, milisegundos, {seconds}, {_seconds} y toDate()', () => {
    const d = new Date('2026-12-15T12:00:00Z');
    expect(parseAnyDate(d)?.getTime()).toBe(d.getTime());
    expect(parseAnyDate(d.getTime())?.getTime()).toBe(d.getTime());
    expect(parseAnyDate({ seconds: 1_800_000_000 })?.getTime()).toBe(1_800_000_000_000);
    expect(parseAnyDate({ _seconds: 1_800_000_000 })?.getTime()).toBe(1_800_000_000_000);
    expect(parseAnyDate({ seconds: 10, nanoseconds: 500_000_000 })?.getTime()).toBe(10_500);
    expect(parseAnyDate({ toDate: () => d })?.getTime()).toBe(d.getTime());
  });
  it.each([['basura'], [''], [null], [undefined], [{}], [new Date('x')], [NaN], [{ seconds: 'x' }]])('%j -> null', (v) => {
    expect(parseAnyDate(v)).toBeNull();
  });
});

describe('monthOptions', () => {
  it('lista el mes de CDMX actual hacia atrás, con etiqueta capitalizada en español', () => {
    const opts = monthOptions(3, new Date('2027-01-01T05:30:00Z')); // en CDMX todavía es diciembre
    expect(opts.map((o) => o.value)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(opts[0].label).toBe('Diciembre 2026');
  });
  it('cruza el año hacia atrás', () => {
    const opts = monthOptions(3, new Date('2027-01-15T18:00:00Z'));
    expect(opts.map((o) => o.value)).toEqual(['2027-01', '2026-12', '2026-11']);
  });
});

describe('selector de fechas', () => {
  it('dayKeyFromPickerDate toma el Y-M-D local del selector', () => {
    expect(dayKeyFromPickerDate(new Date(2026, 11, 5, 23, 59))).toBe('2026-12-05');
    expect(dayKeyFromPickerDate(new Date(2027, 0, 1, 0, 1))).toBe('2027-01-01');
  });
  it('pickerDateFromDayKey es mediodía local y hace viaje redondo', () => {
    const d = pickerDateFromDayKey('2026-12-05');
    expect(d.getHours()).toBe(12);
    expect(dayKeyFromPickerDate(d)).toBe('2026-12-05');
  });
});
