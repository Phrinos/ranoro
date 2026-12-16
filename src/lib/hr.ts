// Sueldo y comisión del personal (D26). Viven en `users/{uid}/private/hr`, fuera de `users/{uid}`, que lee todo el
// personal (también el Técnico). firestore.rules: lo leen el staff y el propio usuario; lo escribe solo el
// Superadministrador y acepta exactamente las llaves de HR_KEYS. Sin imports: functions/src/shared/hr.ts es copia exacta
// (tests/unit/functions-shared.test.ts) y el cron del tablero arma la nómina con estas mismas funciones.

export const HR_SUBCOLLECTION = 'private';
export const HR_DOC_ID = 'hr';

export const hrDocPath = (userId: string): string => `users/${userId}/${HR_SUBCOLLECTION}/${HR_DOC_ID}`;

/** Las únicas llaves que aceptan las reglas en el doc hr. */
export const HR_KEYS = ['monthlySalary', 'commissionRate', 'updatedAt', 'updatedByUid', 'updatedByName'] as const;

export const COMMISSION_RATE_MAX = 100;

export interface StaffHr {
  /** Sueldo mensual base en MXN (≥ 0); null si no se capturó. */
  monthlySalary: number | null;
  /** Porcentaje de comisión sobre el ingreso generado (0–100); null si no se capturó. */
  commissionRate: number | null;
}

/**
 * Lo que la interfaz sabe del hr de un usuario. `hr: null` es «sin doc» (nada capturado). `readable: false` es que las
 * reglas no lo dejan leer (el Técnico con el de otro) o que la lectura falló: se muestra «—», nunca un cero.
 */
export type HrEntry = { readable: true; hr: StaffHr | null } | { readable: false };

const finiteOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Normaliza lo leído de un doc hr; null si no hay doc. */
export function staffHrFromData(data: Record<string, unknown> | null | undefined): StaffHr | null {
  if (!data) return null;
  return { monthlySalary: finiteOrNull(data.monthlySalary), commissionRate: finiteOrNull(data.commissionRate) };
}

/** Lo que captura el formulario (vacío = sin dato): solo las dos llaves del contrato. */
export function staffHrFromInput(input: { monthlySalary?: number | null; commissionRate?: number | null }): StaffHr {
  return { monthlySalary: finiteOrNull(input.monthlySalary), commissionRate: finiteOrNull(input.commissionRate) };
}

/** El mismo límite que las reglas; null si es válido. */
export function staffHrError(hr: StaffHr): string | null {
  if (hr.monthlySalary !== null && hr.monthlySalary < 0) return 'El sueldo no puede ser negativo.';
  if (hr.commissionRate !== null && (hr.commissionRate < 0 || hr.commissionRate > COMMISSION_RATE_MAX)) {
    return `La comisión es un porcentaje de 0 a ${COMMISSION_RATE_MAX}.`;
  }
  return null;
}

export const sameStaffHr = (a: StaffHr | null, b: StaffHr | null): boolean =>
  (a?.monthlySalary ?? null) === (b?.monthlySalary ?? null) && (a?.commissionRate ?? null) === (b?.commissionRate ?? null);

/** Lo que la interfaz puede mostrar: null si no se puede leer o aún no llega; sin doc son dos null. */
export function visibleHr(entry: HrEntry | undefined): StaffHr | null {
  if (!entry?.readable) return null;
  return entry.hr ?? { monthlySalary: null, commissionRate: null };
}

/** Los hr que sí se pudieron leer, por id de usuario (para unirlos con payrollRows). */
export function readableHr(entries: ReadonlyMap<string, HrEntry>): Map<string, StaffHr | null> {
  const out = new Map<string, StaffHr | null>();
  for (const [id, entry] of entries) if (entry.readable) out.set(id, entry.hr);
  return out;
}

export interface PayrollUser {
  id: string;
  isArchived?: unknown;
  hireDate?: unknown;
}

/** Usuario + su hr: lo que necesitan la nómina del estado de resultados y el cron del tablero. */
export type PayrollRow = {
  id: string;
  isArchived: boolean;
  hireDate: unknown;
  monthlySalary: number | null;
  commissionRate: number | null;
};

/**
 * Une los usuarios con su hr. El sueldo sale SOLO del hr: un `monthlySalary` que siga en el doc de usuario no cuenta (el
 * runbook lo copia antes del ship). Un usuario sin hr queda sin sueldo.
 */
export function payrollRows(users: readonly PayrollUser[], hrById: ReadonlyMap<string, StaffHr | null>): PayrollRow[] {
  return users.map((u) => {
    const hr = hrById.get(u.id) ?? null;
    return {
      id: u.id,
      isArchived: u.isArchived === true,
      hireDate: u.hireDate ?? null,
      monthlySalary: hr?.monthlySalary ?? null,
      commissionRate: hr?.commissionRate ?? null,
    };
  });
}
