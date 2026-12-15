"use client";

import React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="es">
      <body className="flex min-h-screen items-center justify-center bg-slate-50 p-6 font-sans text-slate-900">
        <div className="max-w-md rounded-2xl border bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold">Ocurrió un error inesperado</h1>
          <p className="mt-2 text-sm text-slate-600">
            {error?.message ? "Hubo un problema al cargar la aplicación." : "Intenta de nuevo en unos momentos."}
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-6 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Reintentar
          </button>
        </div>
      </body>
    </html>
  );
}
