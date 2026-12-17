"use client";

// Fotos de una solicitud: storage.rules solo deja al staff pedir su URL de descarga. Se muestran con <img> (no con el
// optimizador de next/image) para que una foto privada no pase por la caché del servidor.
import { useEffect, useState } from "react";
import { ImageOff, Loader2 } from "lucide-react";
import type { QuotePhoto } from "@/lib/quote-requests/shared";
import { quoteRequestService } from "@/lib/services/quote-request.service";

export type PhotoUrlState = { status: "loading" } | { status: "ready"; url: string } | { status: "error" };

/** La URL de cada foto, en el mismo orden; una foto que no carga no tumba las demás. */
export function useQuotePhotoUrls(photos: ReadonlyArray<QuotePhoto>): PhotoUrlState[] {
  const key = photos.map((p) => p.path).join("|");
  const [loaded, setLoaded] = useState<{ key: string; urls: PhotoUrlState[] }>({ key: "", urls: [] });

  useEffect(() => {
    let cancelled = false;
    const paths = key ? key.split("|") : [];
    const base = (): PhotoUrlState[] => paths.map(() => ({ status: "loading" }));
    paths.forEach((path, index) => {
      quoteRequestService
        .quotePhotoUrl(path)
        .then((url) => {
          if (cancelled) return;
          setLoaded((prev) => {
            const list = prev.key === key ? [...prev.urls] : base();
            list[index] = { status: "ready", url };
            return { key, urls: list };
          });
        })
        .catch((e: unknown) => {
          console.error("[solicitudes] foto sin URL:", e instanceof Error ? e.message : String(e));
          if (cancelled) return;
          setLoaded((prev) => {
            const list = prev.key === key ? [...prev.urls] : base();
            list[index] = { status: "error" };
            return { key, urls: list };
          });
        });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return loaded.key === key ? loaded.urls : photos.map(() => ({ status: "loading" }));
}

export function QuotePhotoThumb({ state, alt, link = true }: { state: PhotoUrlState | undefined; alt: string; link?: boolean }) {
  if (!state || state.status === "loading") {
    return (
      <div className="flex h-full w-full items-center justify-center bg-muted" role="status">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
        <span className="sr-only">Cargando foto…</span>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-muted p-2 text-center text-xs text-muted-foreground">
        <ImageOff className="h-5 w-5" aria-hidden="true" />
        No se pudo cargar
      </div>
    );
  }
  const img = <img src={state.url} alt={alt} loading="lazy" className="h-full w-full object-cover" />;
  if (!link) return img;
  return (
    <a href={state.url} target="_blank" rel="noopener noreferrer" className="block h-full w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      {img}
      <span className="sr-only"> (abre la foto completa en otra pestaña)</span>
    </a>
  );
}

export function QuotePhotoGrid({ photos }: { photos: ReadonlyArray<QuotePhoto> }) {
  const urls = useQuotePhotoUrls(photos);
  if (photos.length === 0) return <p className="text-sm text-muted-foreground">La solicitud no trae fotos.</p>;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Fotos del cliente">
      {photos.map((photo, index) => (
        <li key={photo.path} className="aspect-square overflow-hidden rounded-md border border-border">
          <QuotePhotoThumb state={urls[index]} alt={`Foto ${index + 1} del cliente`} />
        </li>
      ))}
    </ul>
  );
}
