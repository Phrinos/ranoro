import Link from "next/link";
import { ArrowLeft, ShieldX } from "lucide-react";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";

/**
 * Llega aquí quien entró con Google sin perfil en `users` o con el perfil archivado (useAuth ya cerró su sesión).
 * Sin redirección automática: la persona decide cuándo volver a intentar (WCAG 2.2.1).
 */
export default function AccesoDenegadoPage() {
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <main className="flex flex-1 items-center justify-center px-5 py-12">
        <div className="w-full max-w-md">
          <Link href="/" prefetch={false} className="inline-flex min-h-touch items-center" aria-label="Ranoro, ir al sitio">
            <Wordmark title="" className="h-7 text-foreground" />
          </Link>
          <span aria-hidden="true" className="mt-3 block h-[3px] w-10 bg-brand" />

          <div className="mt-8 rounded-lg border border-destructive/30 bg-card p-6 shadow-xs">
            <div className="flex items-start gap-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive-soft text-destructive">
                <ShieldX className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h1 className="text-xl font-bold tracking-tight">Acceso denegado</h1>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  Tu cuenta de Google no está dada de alta en el personal del taller, o fue dada de baja. Si eres parte
                  del equipo, pide al administrador que te dé acceso y vuelve a intentarlo.
                </p>
              </div>
            </div>
            <Button asChild size="lg" className="mt-6 w-full">
              <Link href="/login" prefetch={false}>
                Volver a ingresar
              </Link>
            </Button>
          </div>

          <Link
            href="/"
            prefetch={false}
            className="mt-8 inline-flex min-h-touch items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Ir al sitio
          </Link>
        </div>
      </main>
    </div>
  );
}
