// Nómina por mes de Personal › Comisiones (AUTH-19, H29): archivados con su comisión, sin sueldo base, ingreso y
// comisión calculados sobre el importe sin IVA (coherente con D25) y centavos redondeados.
import { describe, expect, it } from 'vitest';
import { commissionRows } from '@/app/(app)/personal/lib/commission-rows';
import type { HrEntry } from '@/lib/hr';
import type { DocWithId } from '@/lib/services/range-query';
import type { User } from '@/types';

const user = (id: string, extra: Partial<User> = {}) => ({ id, name: `Persona ${id}`, role: 'Técnico', ...extra }) as User;
const hr = (monthlySalary: number | null, commissionRate: number | null): HrEntry => ({
  readable: true,
  hr: { monthlySalary, commissionRate },
});
const order = (id: string, total: number, technicianId: string) => ({ id, total, technicianId }) as DocWithId;

describe('commissionRows (H29: comisiones sobre ingreso sin IVA)', () => {
  it('calcula el ingreso generado y la comisión sobre el importe sin IVA (16 %)', () => {
    // $1,160 con IVA = $1,000.00 sin IVA → 10 % = $100.00
    const rows = commissionRows([user('a')], new Map([['a', hr(10_000, 10)]]), [order('o1', 1_160, 'a')]);
    expect(rows[0]).toMatchObject({
      servicesCount: 1,
      generatedRevenue: 1_000,
      commission: 100,
      baseSalary: 10_000,
      totalSalary: 10_100,
    });
  });

  it('un archivado con órdenes en el mes conserva su comisión (sin IVA) y no suma sueldo base', () => {
    // $5,000 con IVA = $4,310.34 sin IVA → 10 % = $431.03
    const rows = commissionRows(
      [user('a'), user('b', { isArchived: true })],
      new Map([['a', hr(10_000, 10)], ['b', hr(8_000, 10)]]),
      [order('o1', 5_000, 'b')],
    );
    const b = rows.find((r) => r.id === 'b');
    expect(b).toMatchObject({ servicesCount: 1, generatedRevenue: 4_310.34, baseSalary: 0, commission: 431.03, totalSalary: 431.03 });
    expect(rows.find((r) => r.id === 'a')).toMatchObject({ baseSalary: 10_000, totalSalary: 10_000 });
  });

  it('un archivado sin órdenes en el mes no aparece (su sueldo no sigue corriendo)', () => {
    const rows = commissionRows([user('b', { isArchived: true })], new Map([['b', hr(8_000, 10)]]), []);
    expect(rows).toEqual([]);
  });

  it('la comisión se redondea a centavos y la tasa float32 del seed se muestra en centésimas', () => {
    // $3,333.33 con IVA = $2,873.56 sin IVA → 0.1 % = $2.87
    const rows = commissionRows(
      [user('a')],
      new Map([['a', hr(null, 0.10000000149011612)]]),
      [order('o1', 3_333.33, 'a')],
    );
    expect(rows[0].commissionRate).toBe(0.1);
    expect(rows[0].commission).toBe(2.87);
    // $1,234.57 con IVA = $1,064.28 sin IVA → 7.5 % = $79.82
    const odd = commissionRows([user('a')], new Map([['a', hr(1_000, 7.5)]]), [order('o1', 1_234.57, 'a')]);
    expect(odd[0].commission).toBe(79.82);
    expect(odd[0].totalSalary).toBe(1_079.82);
  });

  it('una orden se cuenta una vez por persona aunque sea asesor y técnico', () => {
    // $1,000 con IVA = $862.07 sin IVA → 10 % = $86.21
    const o = { id: 'o1', total: 1_000, technicianId: 'a', serviceAdvisorId: 'a' } as DocWithId;
    expect(commissionRows([user('a')], new Map([['a', hr(0, 10)]]), [o])[0]).toMatchObject({
      servicesCount: 1,
      generatedRevenue: 862.07,
      commission: 86.21,
    });
  });

  it('sin permiso para leer el hr se muestra «—» (null), no un cero', () => {
    const rows = commissionRows([user('a')], new Map([['a', { readable: false }]]), [order('o1', 1_000, 'a')]);
    expect(rows[0]).toMatchObject({ baseSalary: null, commission: null, totalSalary: null, servicesCount: 1 });
  });
});
