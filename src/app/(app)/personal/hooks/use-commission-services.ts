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
  const [services, setServices] = useState<DocWithId[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    const unsub = subscribeDateRange("serviceRecords", "deliveryDateTime", mxMonthRange(monthKey), (docs, meta) => {
      if (cancelled) return;
      setServices(docs.filter((d) => d.status === "Entregado"));
      setError(meta.error);
      setLoaded(meta.loaded);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [monthKey, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  return { services, isLoading: !loaded && !error, error, retry };
}
