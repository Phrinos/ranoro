// src/app/(app)/administracion/hooks/use-finance-data.ts
"use client";

import { useEffect, useMemo, useState } from "react";
import { mxDayRange, type DateRange } from "@/lib/date-mx";
import {
  financeService,
  type DailyCut,
  type DocWithId,
  type FixedExpense,
  type LiveMeta,
  type RangeCollection,
} from "@/lib/services/finance.service";
import { LIVE_META_LOADING } from "@/lib/services/range-query";
import { payrollRows, readableHr, type PayrollRow } from "@/lib/hr";
import { useStaffHr } from "@/hooks/use-staff-hr";

// Cada hook guarda sus datos junto con la llave de la suscripción: al cambiar de día o de rango no se pintan los datos
// del rango anterior como si fueran del nuevo.
interface Keyed<T> {
  key: string;
  value: T;
  meta: LiveMeta;
}

function useKeyedSubscription<T>(
  key: string | null,
  empty: T,
  subscribe: (emit: (value: T, meta: LiveMeta) => void) => () => void,
): { value: T; meta: LiveMeta } {
  const [state, setState] = useState<Keyed<T> | null>(null);
  useEffect(() => {
    if (!key) return;
    return subscribe((value, meta) => setState({ key, value, meta }));
    // `subscribe` se reconstruye en cada render; la llave describe por completo la suscripción.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key || !state || state.key !== key) return { value: empty, meta: LIVE_META_LOADING };
  return { value: state.value, meta: state.meta };
}

const NO_DOCS: DocWithId[] = [];
const NO_CUTS: DailyCut[] = [];
const NO_EXPENSES: FixedExpense[] = [];

const rangeKey = (range: DateRange | null) => (range ? `${range.start.toISOString()}/${range.end.toISOString()}` : null);

export function useRangeDocs(collectionName: RangeCollection, range: DateRange | null) {
  const key = rangeKey(range);
  const { value, meta } = useKeyedSubscription(key ? `${collectionName}:${key}` : null, NO_DOCS, (emit) =>
    financeService.onRange(collectionName, range!, emit),
  );
  return { docs: value, meta };
}

/**
 * Órdenes de los reportes: las entregadas en el rango (por fecha de entrega) más las canceladas en el rango (por fecha
 * de cancelación), sin repetir: el anticipo retenido de una cancelación (D31) es ingreso de ese día y esas órdenes no
 * tienen fecha de entrega.
 */
export function useReportServices(range: DateRange | null) {
  const delivered = useRangeDocs("serviceRecords", range);
  const key = rangeKey(range);
  const cancelled = useKeyedSubscription(key ? `serviceRecords:cancelled:${key}` : null, NO_DOCS, (emit) =>
    financeService.onCancelledServicesInRange(range!, emit),
  );
  const docs = useMemo(() => {
    if (cancelled.value.length === 0) return delivered.docs;
    const byId = new Map(delivered.docs.map((d) => [d.id, d]));
    for (const d of cancelled.value) if (!byId.has(d.id)) byId.set(d.id, d);
    return [...byId.values()];
  }, [delivered.docs, cancelled.value]);
  return { docs, meta: combineMeta(delivered.meta, cancelled.meta) };
}

export function useCashDay(dayKey: string) {
  const range = useMemo(() => mxDayRange(dayKey), [dayKey]);
  const { docs, meta } = useRangeDocs("cashDrawerTransactions", range);
  return { txs: docs, meta };
}

export function useDailyCut(dayKey: string) {
  const { value, meta } = useKeyedSubscription<DailyCut | null>(`cut:${dayKey}`, null, (emit) => financeService.onDailyCut(dayKey, emit));
  return { cut: value, meta };
}

export function useDailyCutsInMonth(monthKey: string) {
  const { value, meta } = useKeyedSubscription(`cuts:${monthKey}`, NO_CUTS, (emit) => financeService.onDailyCutsInMonth(monthKey, emit));
  return { cuts: value, meta };
}

const HR_HIDDEN = new Error("No se pudo leer el sueldo de todo el personal (users/{uid}/private/hr).");

/**
 * Nómina: cada usuario con el sueldo de su `private/hr` (D26), nunca del doc de usuario. Si algún hr no se pudo leer,
 * el meta lleva error: la nómina no se pinta incompleta sin decirlo.
 */
export function usePayrollRows(): { users: PayrollRow[]; meta: LiveMeta } {
  const { value: docs, meta: usersMeta } = useKeyedSubscription("users", NO_DOCS, (emit) => financeService.onUsers(emit));
  const ids = useMemo(() => docs.map((d) => d.id), [docs]);
  const { hrById, loaded } = useStaffHr(ids);
  return useMemo(() => {
    const hidden = [...hrById.values()].some((e) => !e.readable);
    const hrMeta: LiveMeta = { loaded, fromCache: false, error: hidden ? HR_HIDDEN : null };
    return { users: payrollRows(docs, readableHr(hrById)), meta: combineMeta(usersMeta, hrMeta) };
  }, [docs, usersMeta, hrById, loaded]);
}

export function useInventoryDocs() {
  const { value, meta } = useKeyedSubscription("inventory", NO_DOCS, (emit) => financeService.onInventory(emit));
  return { items: value, meta };
}

export function useFixedExpenses() {
  const { value, meta } = useKeyedSubscription("fixed", NO_EXPENSES, (emit) => financeService.onFixedExpenses(emit));
  return { expenses: value, meta };
}

/** Une el estado de varias suscripciones: carga mientras falte alguna; el primer error manda. */
export function combineMeta(...metas: LiveMeta[]): LiveMeta {
  return {
    loaded: metas.every((m) => m.loaded),
    fromCache: metas.some((m) => m.fromCache),
    error: metas.find((m) => m.error)?.error ?? null,
  };
}
