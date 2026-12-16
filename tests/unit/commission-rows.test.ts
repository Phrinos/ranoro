// Nómina por mes de Personal › Comisiones (AUTH-19): archivados con su comisión, sin sueldo base, y centavos redondeados.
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

describe('commissionRows', () => {
  it('un archivado con órdenes en el mes conserva su comisión y no suma sueldo base', () => {
    const rows = commissionRows(
      [user('a'), user('b', { isArchived: true })],
      new Map([['a', hr(10_000, 10)], ['b', hr(8_000, 10)]]),
      [order('o1', 5_000, 'b')],
    );
    const b = rows.find((r) => r.id === 'b');
    expect(b).toMatchObject({ servicesCount: 1, baseSalary: 0, commission: 500, totalSalary: 500 });
    expect(rows.find((r) => r.id === 'a')).toMatchObject({ baseSalary: 10_000, totalSalary: 10_000 });
  });

  it('un archivado sin órdenes en el mes no aparece (su sueldo no sigue corriendo)', () => {
    const rows = commissionRows([user('b', { isArchived: true })], new Map([['b', hr(8_000, 10)]]), []);
    expect(rows).toEqual([]);
  });

  it('la comisión se redondea a centavos y la tasa float32 del seed se muestra en centésimas', () => {
    const rows = commissionRows(
      [user('a')],
      new Map([['a', hr(null, 0.10000000149011612)]]),
      [order('o1', 3_333.33, 'a')],
    );
    expect(rows[0].commissionRate).toBe(0.1);
    expect(rows[0].commission).toBe(3.33);
    const odd = commissionRows([user('a')], new Map([['a', hr(1_000, 7.5)]]), [order('o1', 1_234.57, 'a')]);
    expect(odd[0].commission).toBe(92.59);
    expect(odd[0].totalSalary).toBe(1_092.59);
  });

  it('una orden se cuenta una vez por persona aunque sea asesor y técnico', () => {
    const o = { id: 'o1', total: 1_000, technicianId: 'a', serviceAdvisorId: 'a' } as DocWithId;
    expect(commissionRows([user('a')], new Map([['a', hr(0, 10)]]), [o])[0]).toMatchObject({ servicesCount: 1, commission: 100 });
  });

  it('sin permiso para leer el hr se muestra «—» (null), no un cero', () => {
    const rows = commissionRows([user('a')], new Map([['a', { readable: false }]]), [order('o1', 1_000, 'a')]);
    expect(rows[0]).toMatchObject({ baseSalary: null, commission: null, totalSalary: null, servicesCount: 1 });
  });
});
