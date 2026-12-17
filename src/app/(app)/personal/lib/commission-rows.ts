// Nómina por mes de la pestaña Comisiones (AUTH-19, H29). Sin React ni Firebase, para probarla en Node.
// H29: el ingreso generado y la comisión del personal se calculan sobre el importe sin IVA (coherente con D25).
import type { User } from '@/types';
import { visibleHr, type HrEntry } from '@/lib/hr';
import { round2, splitIva, toNumber } from '@/lib/money';
import type { DocWithId } from '@/lib/services/range-query';

export interface CommissionRow {
  id: string;
  name: string;
  role: unknown;
  servicesCount: number;
  /** null: no se puede leer el sueldo (se muestra «—»). */
  baseSalary: number | null;
  /** Ingreso generado sin IVA (base de cálculo de la comisión, H29). */
  generatedRevenue: number;
  commission: number | null;
  commissionRate: number | null;
  totalSalary: number | null;
}

const asText = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

const getServiceTotal = (s: DocWithId) => toNumber(s.total ?? s.totalCost ?? s.grandTotal);

const normalizeText = (s?: string) =>
  (s ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const matchByIdOrName = (user: User, id?: string, name?: string) => {
  if (id && user.id && id === user.id) return true;
  return Boolean(name && user.name && normalizeText(name) === normalizeText(user.name));
};

/**
 * Una fila por persona con participación o sueldo en el mes. La comisión sale redondeada a centavos y la suma del total
 * parte de ese importe. Los archivados (no hay fecha de baja en `users`) cuentan solo por lo que ATENDIERON en el mes:
 * su comisión de meses pasados no desaparece, pero su sueldo base no se les sigue sumando después de la baja.
 */
export function commissionRows(
  users: readonly User[],
  hrById: ReadonlyMap<string, HrEntry>,
  services: readonly DocWithId[],
): CommissionRow[] {
  return users
    .map((user): CommissionRow => {
      let generatedRevenue = 0;
      let servicesCount = 0;
      const hr = visibleHr(hrById.get(user.id));
      const commissionRate = hr ? hr.commissionRate || 0 : null;
      const counted = new Set<string>();

      for (const service of services) {
        const sid = service.id;
        if (!sid || counted.has(sid)) continue;
        const advisor = matchByIdOrName(user, asText(service.serviceAdvisorId), asText(service.serviceAdvisorName));
        const technician = matchByIdOrName(user, asText(service.technicianId), asText(service.technicianName));
        if (advisor || technician) {
          generatedRevenue += splitIva(getServiceTotal(service)).net;
          servicesCount += 1;
          counted.add(sid);
        }
      }

      const generatedNet = round2(generatedRevenue);
      const commission = commissionRate === null ? null : round2((generatedNet * commissionRate) / 100);
      const baseSalary = user.isArchived ? (hr ? 0 : null) : hr ? hr.monthlySalary || 0 : null;
      const totalSalary = baseSalary === null || commission === null ? null : round2(baseSalary + commission);

      return {
        id: user.id,
        name: user.name,
        role: user.role,
        servicesCount,
        baseSalary,
        generatedRevenue: generatedNet,
        commission,
        commissionRate: commissionRate === null ? null : round2(commissionRate),
        totalSalary,
      };
    })
    .filter((row) => row.servicesCount > 0 || (row.baseSalary ?? 0) > 0)
    .sort((a, b) => (b.totalSalary ?? 0) - (a.totalSalary ?? 0));
}
