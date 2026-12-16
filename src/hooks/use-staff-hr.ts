"use client";

import { useEffect, useMemo, useState } from "react";
import { adminService } from "@/lib/services";
import type { HrEntry } from "@/lib/hr";

const NO_ENTRIES: ReadonlyMap<string, HrEntry> = new Map();

interface StaffHrState {
  /** Un id sin entrada todavía está cargando. */
  hrById: ReadonlyMap<string, HrEntry>;
  /** Ya llegó respuesta (dato, sin doc o sin permiso) de cada id. */
  loaded: boolean;
}

/** Sueldo y comisión en vivo (`users/{uid}/private/hr`) de los usuarios pedidos. */
export function useStaffHr(userIds: readonly string[]): StaffHrState {
  const key = useMemo(() => [...new Set(userIds)].sort().join("\n"), [userIds]);
  const [state, setState] = useState<{ key: string; entries: ReadonlyMap<string, HrEntry> } | null>(null);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const unsub = adminService.onStaffHrUpdate(key.split("\n"), (entries) => {
      if (!cancelled) setState({ key, entries });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [key]);

  const hrById = state && state.key === key ? state.entries : NO_ENTRIES;
  const expected = key ? key.split("\n").length : 0;
  return { hrById, loaded: hrById.size >= expected };
}
