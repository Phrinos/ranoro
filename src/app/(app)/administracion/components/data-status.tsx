// src/app/(app)/administracion/components/data-status.tsx
"use client";

import { AlertTriangle, Loader2 } from "lucide-react";
import type { LiveMeta } from "@/lib/services/finance.service";

/** Aviso visible cuando una fuente no cargó: los totales de dinero nunca se pintan en ceros sin decirlo (FIN-09). */
export function DataStatus({ meta, what }: { meta: LiveMeta; what: string }) {
  if (meta.error) {
    return (
      <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          No se pudieron cargar {what}. Las cifras de esta pantalla pueden estar incompletas; recarga la página o revisa tus
          permisos.
        </p>
      </div>
    );
  }
  if (!meta.loaded) {
    return (
      <div className="flex h-24 items-center justify-center text-muted-foreground" aria-live="polite">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando {what}…
      </div>
    );
  }
  return null;
}
