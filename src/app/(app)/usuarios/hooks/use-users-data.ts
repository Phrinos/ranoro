"use client";

import { useState, useEffect, useCallback } from "react";
import type { User as AppUser, AppRole } from "@/types";
import { adminService } from "@/lib/services";
import { useRolesState } from "@/lib/contexts/roles-context";

interface UsersData {
  users: AppUser[];
  roles: AppRole[];
  rolesLoaded: boolean;
  isLoading: boolean;
  /** Solo mientras no hay datos: un error pasajero con la lista ya cargada se registra y se conserva la lista. */
  error: Error | null;
  retry: () => void;
}

export function useUsersData(): UsersData {
  const { roles, loaded: rolesLoaded, retry: retryRoles } = useRolesState();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const unsub = adminService.onUsersUpdate(
      (list) => {
        if (cancelled) return;
        setUsers(list);
        setUsersLoaded(true);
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
    retryRoles();
  }, [retryRoles]);

  return {
    users,
    roles,
    rolesLoaded,
    isLoading: !usersLoaded && !error,
    error: usersLoaded ? null : error,
    retry,
  };
}
