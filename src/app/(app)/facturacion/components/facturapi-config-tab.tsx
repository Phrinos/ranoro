"use client";

import { useEffect, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { getIdTokenOrThrow } from "@/lib/client-auth";
import { getBillingConfigAction, saveBillingConfigAction } from "../actions";

interface KeyState {
  keyMode: "live" | "test" | null;
  testKeysAllowed: boolean;
}

const MODE_LABEL: Record<"live" | "test" | "none", string> = {
  live: "Llave de producción configurada",
  test: "Llave de pruebas (solo desarrollo)",
  none: "Sin configurar",
};

export function FacturapiConfigTab() {
  const { toast } = useToast();
  const [state, setState] = useState<KeyState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [secretKey, setSecretKey] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getBillingConfigAction(await getIdTokenOrThrow());
        if (cancelled) return;
        if (res.success) {
          setState({ keyMode: res.keyMode, testKeysAllowed: res.testKeysAllowed });
          setLoadFailed(false);
        } else {
          setLoadFailed(true);
          toast({ title: "Error", description: res.error, variant: "destructive" });
        }
      } catch (e) {
        if (cancelled) return;
        setLoadFailed(true);
        toast({
          title: "Error",
          description: e instanceof Error ? e.message : "No se pudo cargar la configuración.",
          variant: "destructive",
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, toast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = secretKey.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const res = await saveBillingConfigAction(await getIdTokenOrThrow(), { secretKey: trimmed });
      if (res.success) {
        setState({ keyMode: res.keyMode, testKeysAllowed: res.testKeysAllowed });
        setSecretKey("");
        toast({ title: "Llave guardada", description: "La llave de Facturapi quedó guardada en el servidor." });
      } else {
        toast({ title: "No se pudo guardar", description: res.error, variant: "destructive" });
      }
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "No se pudo guardar la llave.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="border-b border-border pb-4">
        <CardTitle className="flex items-center gap-2 text-xl">
          <KeyRound className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          Llave de Facturapi
        </CardTitle>
        <CardDescription>
          Con esta llave secreta el servidor timbra y cancela las facturas del taller.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 pt-6">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">Estado actual</span>
          {state ? (
            <Badge variant={state.keyMode === "live" ? "success" : state.keyMode === "test" ? "waiting" : "secondary"}>
              {MODE_LABEL[state.keyMode ?? "none"]}
            </Badge>
          ) : loadFailed ? (
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">No se pudo consultar.</span>
              <Button type="button" variant="outline" size="sm" onClick={() => { setLoadFailed(false); setAttempt((n) => n + 1); }}>
                Reintentar
              </Button>
            </div>
          ) : (
            <Skeleton className="h-6 w-56" />
          )}
        </div>

        <form onSubmit={handleSave} className="max-w-xl space-y-2">
          <Label htmlFor="facturapi-secret-key">Llave secreta</Label>
          <Input
            id="facturapi-secret-key"
            type="password"
            autoComplete="off"
            placeholder="sk_live_…"
            value={secretKey}
            onChange={(e) => setSecretKey(e.target.value)}
            disabled={saving}
          />
          <p className="text-xs text-muted-foreground">
            Se guarda en el servidor y nunca se vuelve a mostrar.
            {state && !state.testKeysAllowed && " Las llaves sk_test_ no se aceptan en producción."}
          </p>
          <Button type="submit" disabled={saving || secretKey.trim() === ""}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            Guardar llave
          </Button>
        </form>

        <Alert variant="info">
          <AlertDescription>
            El domicilio fiscal y el código postal del emisor se actualizan en el panel de Facturapi, no aquí.
          </AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  );
}
