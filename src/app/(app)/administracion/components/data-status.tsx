// src/app/(app)/administracion/components/data-status.tsx
"use client";

import { AlertTriangle, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { LiveMeta } from "@/lib/services/finance.service";

/** Aviso visible cuando una fuente no cargó: los totales de dinero nunca se pintan en ceros sin decirlo (FIN-09). */
export function DataStatus({ meta, what }: { meta: LiveMeta; what: string }) {
  if (meta.error) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" aria-hidden />
        <AlertDescription>
          No se pudieron cargar {what}. Las cifras de esta pantalla pueden estar incompletas; recarga la página o revisa tus
          permisos.
        </AlertDescription>
      </Alert>
    );
  }
  if (!meta.loaded) {
    return (
      <div className="flex h-24 items-center justify-center text-muted-foreground" aria-live="polite">
        <Loader2 className="mr-2 h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden /> Cargando {what}…
      </div>
    );
  }
  return null;
}
