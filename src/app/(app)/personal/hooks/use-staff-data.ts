// src/app/(app)/personal/hooks/use-staff-data.ts
"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import type { User } from "@/types";
import type { HrEntry } from "@/lib/hr";
import { adminService } from "@/lib/services";
import { useStaffHr } from "@/hooks/use-staff-hr";

interface StaffData {
  staff: User[];
  archivedStaff: User[];
  /** Sueldo y comisión por id (`private/hr`); `readable: false` se muestra como «—». */
  hrById: ReadonlyMap<string, HrEntry>;
  isLoading: boolean;
  /** Solo mientras no hay datos: un error pasajero con la lista ya cargada se registra y se conserva la lista. */
  error: Error | null;
  retry: () => void;
}

export function useStaffData(): StaffData {
  const [users, setUsers] = useState<User[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const unsub = adminService.onUsersUpdate(
      (list) => {
        if (cancelled) return;
        setUsers(list);
        setLoaded(true);
        setError(null);
      },
      (err) => {
        if (!cancelled) setError(err);
      },
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((a) => a + 1);
  }, []);

  const staff = useMemo(() => users.filter((u) => !u.isArchived), [users]);
  const archivedStaff = useMemo(() => users.filter((u) => u.isArchived), [users]);
  const userIds = useMemo(() => users.map((u) => u.id), [users]);
  const { hrById, loaded: hrLoaded } = useStaffHr(userIds);

  return { staff, archivedStaff, hrById, isLoading: (!loaded || !hrLoaded) && !error, error: loaded ? null : error, retry };
}
