import Link from "next/link";
import { ArrowLeft, ShieldX } from "lucide-react";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";

/**
 * Llega aquí quien no puede entrar: sin perfil en `users`, con el perfil archivado, o con una sesión que Auth cerró (cuenta
 * deshabilitada, sesiones revocadas, almacenamiento del navegador borrado). useAuth no distingue cuál fue, así que el
 * texto no afirma ninguna causa. Sin redirección automática: la persona decide cuándo volver a intentar (WCAG 2.2.1).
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
                  No pudimos mantener tu sesión abierta con esta cuenta. Puede que se haya cerrado por seguridad o que la
                  cuenta ya no tenga acceso. Intenta entrar de nuevo; si sigue igual, pide al administrador que revise
                  tu acceso.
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
