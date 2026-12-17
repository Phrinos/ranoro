// src/app/(app)/personal/hooks/use-commission-services.ts
"use client";

import { useState, useEffect, useCallback } from "react";
import { mxMonthRange } from "@/lib/date-mx";
import { subscribeDateRange, type DocWithId } from "@/lib/services/range-query";

interface CommissionServices {
  services: DocWithId[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
}

/** Órdenes entregadas en el mes (CDMX, por `deliveryDateTime`): lo único que necesita el cálculo de comisiones. */
export function useCommissionServices(monthKey: string): CommissionServices {
  const [attempt, setAttempt] = useState(0);
  const queryKey = `${monthKey}:${attempt}`;
  const [snapshot, setSnapshot] = useState<{ key: string; services: DocWithId[]; loaded: boolean; error: Error | null }>({
    key: "",
    services: [],
    loaded: false,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    const unsub = subscribeDateRange("serviceRecords", "deliveryDateTime", mxMonthRange(monthKey), (docs, meta) => {
      if (cancelled) return;
      setSnapshot({
        key: queryKey,
        services: docs.filter((d) => d.status === "Entregado"),
        loaded: meta.loaded,
        error: meta.error,
      });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [monthKey, queryKey]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  const active = snapshot.key === queryKey;
  return {
    services: active ? snapshot.services : [],
    isLoading: !active || (!snapshot.loaded && !snapshot.error),
    error: active ? snapshot.error : null,
    retry,
  };
}
