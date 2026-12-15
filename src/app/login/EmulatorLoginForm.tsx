"use client";

import { useState, type FormEvent } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { Loader2 } from "lucide-react";
import { auth } from "@/lib/firebaseClient";
import { signInErrorDestination } from "@/lib/auth/login-redirect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type EmulatorLoginFormProps = {
  onSignedIn: () => void;
};

// Solo se monta con NEXT_PUBLIC_USE_EMULATORS=1: entra con los usuarios de scripts/dev/seed-emulador.ts sin el popup
// de Google, para que las pruebas automatizadas puedan iniciar sesión.
export function EmulatorLoginForm({ onSignedIn }: EmulatorLoginFormProps) {
  const [email, setEmail] = useState("superadmin@ranoro.test");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!auth || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      onSignedIn();
    } catch (err) {
      console.error("[Emulador] Error al iniciar sesión", err);
      const denied = signInErrorDestination(err);
      if (denied) {
        window.location.assign(denied);
        return;
      }
      setError("Correo o contraseña incorrectos en el emulador.");
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-lg border border-dashed border-warning/40 bg-warning-soft p-4"
      aria-label="Acceso al emulador"
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-warning">Emulador local</p>
      <div className="space-y-1">
        <Label htmlFor="emu-email">Correo</Label>
        <Input
          id="emu-email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="emu-password">Contraseña</Label>
        <Input
          id="emu-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Entrar al emulador"}
      </Button>
    </form>
  );
}
