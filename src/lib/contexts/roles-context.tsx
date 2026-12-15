// src/lib/contexts/roles-context.tsx
// Un solo listener de `appRoles` para toda la app (menú, usePermissions, RequirePermission, usuarios).
// `loaded` es true desde la primera lista que sirve: la del servidor o una de caché que ya trae roles (una caché vacía
// de un equipo nuevo no cuenta). Mientras tanto nadie debe decir «Acceso restringido» (SHARED-V03, AUTH-V06).
// Firestore cancela la escucha tras un error (p. ej. un permission-denied pasajero al renovar el token): se vuelve a
// suscribir con espera creciente y se conservan los roles que ya había.

"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { adminService } from "@/lib/services";
import type { AppRole } from "@/types";

/** Esperas entre reintentos; el último se repite. */
const RETRY_DELAYS_MS = [1_000, 3_000, 10_000, 30_000] as const;
/** Fallas seguidas sin roles cargados a partir de las cuales la pantalla deja de esperar y ofrece reintentar. */
const FAILURES_BEFORE_ERROR = 3;

export interface RolesState {
  roles: AppRole[];
  /** Ya llegó una lista utilizable de roles. */
  loaded: boolean;
  /** Varias fallas seguidas sin roles: la UI ofrece reintentar en vez de girar para siempre. */
  failed: boolean;
  retry: () => void;
}

const RolesContext = createContext<RolesState>({ roles: [], loaded: false, failed: false, retry: () => {} });

export function RolesProvider({ children }: { children: React.ReactNode }) {
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failures, setFailures] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const failuresRef = useRef(0);

  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let unsub: (() => void) | null = null;

    unsub = adminService.onRolesUpdate(
      (list, { fromCache }) => {
        if (!active) return;
        if (fromCache && list.length === 0) return;
        setRoles(list);
        setLoaded(true);
        if (!fromCache) {
          failuresRef.current = 0;
          setFailures(0);
        }
      },
      () => {
        if (!active) return;
        unsub = null;
        const delay = RETRY_DELAYS_MS[Math.min(failuresRef.current, RETRY_DELAYS_MS.length - 1)];
        failuresRef.current += 1;
        setFailures(failuresRef.current);
        retryTimer = setTimeout(() => {
          if (active) setAttempt((a) => a + 1);
        }, delay);
      },
    );

    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      unsub?.();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    failuresRef.current = 0;
    setFailures(0);
    setAttempt((a) => a + 1);
  }, []);

  const value = useMemo<RolesState>(
    () => ({ roles, loaded, failed: !loaded && failures >= FAILURES_BEFORE_ERROR, retry }),
    [roles, loaded, failures, retry],
  );

  return <RolesContext.Provider value={value}>{children}</RolesContext.Provider>;
}

/** Roles de la app; el listener se abre una sola vez en RolesProvider. */
export function useRoles(): AppRole[] {
  return useContext(RolesContext).roles;
}

/** Roles con su estado de carga, para no decidir permisos antes de tenerlos. */
export function useRolesState(): RolesState {
  return useContext(RolesContext);
}
