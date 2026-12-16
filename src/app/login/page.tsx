"use client";

import { Suspense, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signInWithPopup } from "firebase/auth";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { Wordmark } from "@/components/brand/wordmark";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { emulatorSettings } from "@/lib/emulators";
import { auth, googleProvider } from "@/lib/firebaseClient";
import { getSafeRedirectPath, signInErrorDestination } from "@/lib/auth/login-redirect";
import { markSessionStart } from "@/lib/auth/session-day";
import { EmulatorLoginForm } from "./EmulatorLoginForm";

// Cerrar o bloquear la ventana de Google no es un error que haya que mostrar: la persona decidió no seguir.
const SILENT_POPUP_CODES = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request"]);

function firebaseErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") return error.code;
  return null;
}

function GoogleButton({ isLoading, onClick }: { isLoading: boolean; onClick?: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      onClick={onClick}
      disabled={isLoading || !onClick}
      aria-busy={isLoading}
      className="w-full gap-3 text-base"
    >
      {isLoading ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
      ) : (
        <Image src="/brand/google-g.svg" alt="" width={20} height={20} unoptimized />
      )}
      {isLoading ? "Validando acceso…" : "Continuar con Google"}
    </Button>
  );
}

/** Lo único que depende de `?next=`: va dentro de Suspense para que el resto de la página salga en el HTML. */
function LoginActions() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const goNext = () => {
    markSessionStart();
    router.push(getSafeRedirectPath(searchParams.get("next")));
  };

  const handleGoogleLogin = async () => {
    if (isLoading) return;
    setIsLoading(true);
    setError(null);
    try {
      if (!auth || !googleProvider) throw new Error("Firebase Auth no está inicializado.");
      await signInWithPopup(auth, googleProvider);
      goNext();
    } catch (err) {
      // Cuenta archivada (deshabilitada en Auth): a la pantalla de acceso denegado, no a un error genérico (AUTH-01).
      const denied = signInErrorDestination(err);
      if (denied) {
        router.replace(denied);
        return;
      }
      const code = firebaseErrorCode(err);
      if (!code || !SILENT_POPUP_CODES.has(code)) {
        console.error("[login] Error al entrar con Google", err);
        setError(
          code === "auth/popup-blocked"
            ? "Tu navegador bloqueó la ventana de Google. Permite las ventanas emergentes de este sitio e inténtalo de nuevo."
            : "No pudimos entrar con Google. Inténtalo de nuevo.",
        );
      }
      setIsLoading(false);
    }
  };

  return (
    <>
      <GoogleButton isLoading={isLoading} onClick={handleGoogleLogin} />

      {error ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertDescription>
            <p className="font-semibold">No se pudo entrar.</p>
            <p>{error}</p>
          </AlertDescription>
        </Alert>
      ) : null}

      {emulatorSettings ? <EmulatorLoginForm onSignedIn={goNext} /> : null}
    </>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <main className="flex flex-1 items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <Link href="/" prefetch={false} className="inline-flex min-h-touch items-center" aria-label="Ranoro, ir al sitio">
            <Wordmark title="" className="h-7 text-foreground" />
          </Link>
          <span aria-hidden="true" className="mt-3 block h-[3px] w-10 bg-brand" />

          <h1 className="mt-8 text-2xl font-bold tracking-tight">Ingresar</h1>
          <p className="mt-2 text-muted-foreground">Acceso para el personal del taller.</p>

          <div className="mt-8 space-y-5 rounded-lg border border-border bg-card p-6 shadow-xs">
            <Suspense fallback={<GoogleButton isLoading={false} />}>
              <LoginActions />
            </Suspense>

            <p className="text-sm leading-relaxed text-muted-foreground">
              Solo el personal con una cuenta dada de alta en el taller puede entrar. Si eres parte del equipo y no
              tienes acceso, pídeselo al administrador.
            </p>
          </div>

          <Link
            href="/"
            prefetch={false}
            className="mt-8 inline-flex min-h-touch items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Volver al sitio
          </Link>
        </div>
      </main>
    </div>
  );
}
