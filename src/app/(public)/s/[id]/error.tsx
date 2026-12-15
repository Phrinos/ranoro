"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function PublicServiceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[portal /s] error al cargar la orden:", error.digest ?? error.message);
  }, [error]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto flex min-h-[60vh] w-full max-w-4xl flex-col items-center justify-center px-6 py-12 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-destructive-soft text-destructive" aria-hidden>
          <AlertTriangle className="h-7 w-7" />
        </span>
        <h1 className="type-display mt-5 text-2xl sm:text-3xl">No pudimos cargar tu orden</h1>
        <p className="mt-3 max-w-md text-muted-foreground">
          Hubo un problema al consultar tu orden de servicio. Revisa tu conexión e inténtalo de nuevo en unos momentos.
        </p>
        <Button onClick={reset} size="lg" className="mt-8 w-full sm:w-auto">
          <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
          Reintentar
        </Button>
      </main>
    </div>
  );
}
