"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function PublicServiceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[portal /s] error al cargar la orden:", error.digest ?? error.message);
  }, [error]);

  return (
    <main className="container mx-auto flex min-h-[60vh] flex-col items-center justify-center px-6 py-12 text-center">
      <AlertTriangle className="h-14 w-14 text-destructive" aria-hidden />
      <h1 className="mt-4 text-2xl font-bold text-slate-900">No pudimos cargar tu orden</h1>
      <p className="mt-3 max-w-md text-slate-600">
        Hubo un problema al consultar tu orden de servicio. Revisa tu conexión e inténtalo de nuevo en unos momentos.
      </p>
      <Button onClick={reset} className="mt-8 h-12 rounded-full px-8">
        <RotateCcw className="mr-2 h-4 w-4" aria-hidden />
        Reintentar
      </Button>
    </main>
  );
}
