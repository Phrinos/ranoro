import { describe, it, expect } from 'vitest';
import {
  HR_KEYS,
  hrDocPath,
  payrollRows,
  readableHr,
  sameStaffHr,
  staffHrError,
  staffHrFromData,
  staffHrFromInput,
  visibleHr,
  type HrEntry,
  type StaffHr,
} from '@/lib/hr';
import { monthlyPayroll } from '@/lib/finance-metrics';
import { summarizeMonth } from '@/lib/finance-reports';
import { mxMonthRange } from '@/lib/date-mx';

const hr = (monthlySalary: number | null, commissionRate: number | null): StaffHr => ({ monthlySalary, commissionRate });

describe('hr: ruta y llaves del contrato (D26)', () => {
  it('vive en users/{uid}/private/hr con las cinco llaves que aceptan las reglas', () => {
    expect(hrDocPath('u1')).toBe('users/u1/private/hr');
    expect([...HR_KEYS]).toEqual(['monthlySalary', 'commissionRate', 'updatedAt', 'updatedByUid', 'updatedByName']);
  });
});

describe('hr: normalización y validación', () => {
  it('lee números finitos y deja null lo demás; sin doc es null', () => {
    expect(staffHrFromData(null)).toBeNull();
    expect(staffHrFromData(undefined)).toBeNull();
    expect(staffHrFromData({ monthlySalary: 9000, commissionRate: 5, updatedByUid: 'x' })).toEqual(hr(9000, 5));
    expect(staffHrFromData({ monthlySalary: '9000', commissionRate: Number.NaN })).toEqual(hr(null, null));
  });

  it('el formulario vacío guarda null y solo las dos llaves', () => {
    expect(staffHrFromInput({})).toEqual(hr(null, null));
    const extra = { monthlySalary: 100, commissionRate: 2.5, role: 'Asesor' };
    expect(Object.keys(staffHrFromInput(extra))).toEqual(['monthlySalary', 'commissionRate']);
  });

  it('el mismo límite que las reglas: sueldo ≥ 0 y comisión de 0 a 100', () => {
    expect(staffHrError(hr(0, 0))).toBeNull();
    expect(staffHrError(hr(null, 100))).toBeNull();
    expect(staffHrError(hr(-1, null))).toMatch(/negativo/);
    expect(staffHrError(hr(null, 100.5))).toMatch(/0 a 100/);
    expect(staffHrError(hr(null, -0.1))).toMatch(/0 a 100/);
  });

  it('compara sin distinguir «sin doc» de «dos null»', () => {
    expect(sameStaffHr(null, hr(null, null))).toBe(true);
    expect(sameStaffHr(hr(9000, 5), hr(9000, 5))).toBe(true);
    expect(sameStaffHr(hr(9000, 5), hr(9000, null))).toBe(false);
  });
});

describe('hr: lo que ve la interfaz', () => {
  it('sin permiso o aún sin respuesta es null («—»); sin doc son dos null', () => {
    expect(visibleHr(undefined)).toBeNull();
    expect(visibleHr({ readable: false })).toBeNull();
    expect(visibleHr({ readable: true, hr: null })).toEqual(hr(null, null));
    expect(visibleHr({ readable: true, hr: hr(8000, 10) })).toEqual(hr(8000, 10));
  });

  it('readableHr deja fuera los que no se pudieron leer', () => {
    const entries = new Map<string, HrEntry>([
      ['a', { readable: true, hr: hr(9000, 5) }],
      ['b', { readable: false }],
      ['c', { readable: true, hr: null }],
    ]);
    expect([...readableHr(entries)]).toEqual([['a', hr(9000, 5)], ['c', null]]);
  });
});

describe('payrollRows: la nómina sale solo del hr', () => {
  const users = [
    { id: 'a', isArchived: false, hireDate: '2025-01-01', monthlySalary: 99999 },
    { id: 'b', isArchived: true, monthlySalary: 7000 },
    { id: 'c' },
    { id: 'd', hireDate: '2027-02-01' },
  ];
  const hrById = new Map<string, StaffHr | null>([
    ['a', hr(9000, 5)],
    ['b', hr(7000, null)],
    ['d', hr(4000, null)],
  ]);

  it('ignora el sueldo viejo del doc de usuario y une archivado y fecha de ingreso', () => {
    expect(payrollRows(users, hrById)).toEqual([
      { id: 'a', isArchived: false, hireDate: '2025-01-01', monthlySalary: 9000, commissionRate: 5 },
      { id: 'b', isArchived: true, hireDate: null, monthlySalary: 7000, commissionRate: null },
      { id: 'c', isArchived: false, hireDate: null, monthlySalary: null, commissionRate: null },
      { id: 'd', isArchived: false, hireDate: '2027-02-01', monthlySalary: 4000, commissionRate: null },
    ]);
  });

  it('monthlyPayroll y el Resumen del mes cuentan solo activos con hr y ya contratados', () => {
    const rows = payrollRows(users, hrById);
    const dec = mxMonthRange('2026-12');
    expect(monthlyPayroll(rows, dec.end)).toBe(9000);
    const m = summarizeMonth({ services: [], sales: [], purchases: [], cash: [], fixedExpenses: [], users: rows }, dec);
    expect(m.payroll).toBe(9000);
    expect(m.staffCount).toBe(1);
  });
});
