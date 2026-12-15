// src/app/(app)/solicitudes/[id]/page.tsx
"use client";

// Detalle de una solicitud de «Cotiza con fotos»: contacto, vehículo, piezas y fotos; el staff la marca como
// contactada o descartada, o la convierte en cotización. getDoc primero (primer pintado y 404 real) y onSnapshot después
// solo para vivo: un error del listener no tira la página.
import { useEffect, useState } from "react";
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { ArrowLeft, ExternalLink, FileText, Loader2, Mail, MessageCircle, Phone, RotateCcw, Undo2, UserCheck, XCircle } from "lucide-react";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { formatPhoneDisplay, toWaMe } from "@/lib/constants/business";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { quoteInboxAbilities } from "@/lib/quote-requests/permissions";
import {
  QUOTE_STATUS_LABELS,
  isQuoteRequestStatus,
  quotePanelLabels,
  quoteVehicleLabel,
  type ManualQuoteStatus,
  type QuoteRequest,
} from "@/lib/quote-requests/shared";
import { QuoteStatusError, quoteRequestService } from "@/lib/services/quote-request.service";
import { withSuspense } from "@/lib/withSuspense";
import { ConvertQuoteDialog } from "../components/convert-quote-dialog";
import { QuotePhotoGrid } from "../components/quote-photo-grid";
import { QuoteStaffOnly, QuoteStatusBadge, quoteDateLabel } from "../components/quote-shared";

const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

function SolicitudRoute() {
  return (
    <RequirePermission permission="services:view">
      <SolicitudGate />
    </RequirePermission>
  );
}

export default withSuspense(SolicitudRoute, null);

function SolicitudGate() {
  const params = useParams();
  const raw = params?.id;
  const id = typeof raw === "string" && SAFE_ID.test(raw) ? raw : null;
  const { currentUser } = useAuthContext();
  const permissions = usePermissions();
  const abilities = quoteInboxAbilities(permissions, currentUser?.role);
  if (!id) notFound();
  if (!abilities.view) return <QuoteStaffOnly />;
  return <SolicitudDetail key={id} id={id} />;
}

function SolicitudDetail({ id }: { id: string }) {
  const { toast } = useToast();
  const { currentUser } = useAuthContext();
  const permissions = usePermissions();
  const abilities = quoteInboxAbilities(permissions, currentUser?.role);

  const [request, setRequest] = useState<QuoteRequest | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState<ManualQuoteStatus | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [discardNote, setDiscardNote] = useState("");
  const [convertOpen, setConvertOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let unsub: (() => void) | null = null;
    setState("loading");
    quoteRequestService
      .getQuoteRequest(id)
      .then((first) => {
        if (cancelled) return;
        if (!first) {
          setState("missing");
          return;
        }
        setRequest(first);
        setState("ready");
        unsub = quoteRequestService.onQuoteRequestUpdate(
          id,
          (live) => {
            // Una lectura sin documento dentro del listener no decide el 404: se queda lo último que se vio.
            if (!cancelled && live) setRequest(live);
          },
          () => undefined,
        );
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [id, reloadKey]);

  if (state === "missing") notFound();

  if (state === "loading") {
    return (
      <div className="flex h-[50vh] items-center justify-center" role="status">
        <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" aria-hidden="true" />
        <span className="sr-only">Cargando la solicitud…</span>
      </div>
    );
  }

  if (state === "error" || !request) {
    return (
      <Card className="mx-auto mt-10 flex max-w-md flex-col items-center gap-3 p-8 text-center">
        <p className="font-semibold">No se pudo cargar la solicitud.</p>
        <Button variant="outline" onClick={() => setReloadKey((k) => k + 1)}>
          <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
          Reintentar
        </Button>
      </Card>
    );
  }

  const status = isQuoteRequestStatus(request.status) ? request.status : null;
  const converted = status === "convertida";
  const actor = currentUser ? { id: currentUser.id, name: currentUser.name ?? "Staff" } : null;

  const changeStatus = async (next: ManualQuoteStatus, note?: string): Promise<boolean> => {
    // Permiso en el handler también, no solo en el botón.
    if (!abilities.update || !actor) {
      toast({ title: "Tu rol no puede cambiar solicitudes", variant: "destructive" });
      return false;
    }
    setBusy(next);
    try {
      await quoteRequestService.setQuoteRequestStatus(request.id, next, actor, note);
      toast({ title: `Solicitud marcada como ${QUOTE_STATUS_LABELS[next].toLowerCase()}` });
      return true;
    } catch (e) {
      toast({
        title: "No se pudo cambiar la solicitud",
        description: e instanceof QuoteStatusError ? e.message : "Inténtalo de nuevo.",
        variant: "destructive",
      });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const phone = request.customerPhone ?? null;
  const waUrl = toWaMe(phone, `Hola ${request.customerName}, te escribimos de Ranoro por tu solicitud de cotización.`);
  const panels = quotePanelLabels(request);
  const log = [...(request.statusLog ?? [])].sort((a, b) => String(b.at).localeCompare(String(a.at)));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link
        href="/solicitudes"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Solicitudes
      </Link>

      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{request.customerName || "Sin nombre"}</h1>
            <QuoteStatusBadge status={request.status} />
          </div>
          <p className="text-sm text-muted-foreground">Recibida el {quoteDateLabel(request.createdAt) || "—"} desde el sitio.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {converted && request.serviceId ? (
            <Button asChild>
              <Link href={`/servicios/${request.serviceId}`}>
                <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
                Ver cotización
              </Link>
            </Button>
          ) : null}
          {!converted && abilities.convert ? (
            <Button onClick={() => setConvertOpen(true)} disabled={busy !== null}>
              <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
              Convertir en cotización
            </Button>
          ) : null}
          {!converted && abilities.update && status !== "contactada" ? (
            <Button variant="outline" onClick={() => void changeStatus("contactada")} disabled={busy !== null}>
              {busy === "contactada" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <UserCheck className="mr-2 h-4 w-4" aria-hidden="true" />
              )}
              Marcar como contactada
            </Button>
          ) : null}
          {!converted && abilities.update && status !== "nueva" ? (
            <Button variant="outline" onClick={() => void changeStatus("nueva")} disabled={busy !== null}>
              <Undo2 className="mr-2 h-4 w-4" aria-hidden="true" />
              Regresar a nueva
            </Button>
          ) : null}
          {!converted && abilities.update && status !== "descartada" ? (
            <Button variant="outline" onClick={() => setDiscardOpen(true)} disabled={busy !== null}>
              <XCircle className="mr-2 h-4 w-4" aria-hidden="true" />
              Descartar
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Contacto</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {phone ? (
                <div className="flex flex-wrap items-center gap-2">
                  <a href={`tel:+${phone}`} className="inline-flex items-center gap-2 font-semibold underline-offset-4 hover:underline">
                    <Phone className="h-4 w-4" aria-hidden="true" />
                    {formatPhoneDisplay(phone)}
                  </a>
                  {waUrl ? (
                    <Button asChild variant="outline" size="sm">
                      <a href={waUrl} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />
                        WhatsApp
                        <span className="sr-only"> (se abre en otra pestaña)</span>
                      </a>
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {request.customerEmail ? (
                <a
                  href={`mailto:${request.customerEmail}`}
                  className="inline-flex items-center gap-2 font-semibold underline-offset-4 hover:underline"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  {request.customerEmail}
                </a>
              ) : null}
              {!phone && !request.customerEmail ? <p className="text-muted-foreground">Sin datos de contacto.</p> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Vehículo y piezas</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="font-semibold">{quoteVehicleLabel(request.vehicle) || "Sin datos del vehículo"}</p>
              <ul className="list-disc space-y-1 pl-5">
                {panels.map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
              {request.description ? (
                <div className="rounded-md bg-secondary p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Lo que dice el cliente</p>
                  <p className="mt-1 whitespace-pre-line">{request.description}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Historial</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <ol className="space-y-2">
                {log.map((entry, index) => (
                  <li key={`${entry.at}-${index}`} className="border-l-2 border-border-strong pl-3">
                    <p>
                      <span className="font-semibold">
                        {isQuoteRequestStatus(entry.status) ? QUOTE_STATUS_LABELS[entry.status] : entry.status}
                      </span>{" "}
                      · {quoteDateLabel(entry.at)}
                    </p>
                    <p className="text-muted-foreground">{entry.byName}</p>
                    {entry.note ? <p className="mt-0.5">{entry.note}</p> : null}
                  </li>
                ))}
              </ol>
              <p className="text-xs text-muted-foreground">
                Aceptó el aviso de privacidad al enviar ({quoteDateLabel(request.privacyConsentAt) || "sin fecha"}).
              </p>
              {converted && request.serviceId ? (
                <Link
                  href={`/servicios/${request.serviceId}`}
                  className="inline-flex items-center gap-1 text-sm font-semibold underline underline-offset-4"
                >
                  Abrir la cotización creada
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Fotos</CardTitle>
          </CardHeader>
          <CardContent>
            <QuotePhotoGrid photos={request.photos ?? []} />
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={discardOpen}
        onOpenChange={(open) => {
          setDiscardOpen(open);
          if (!open) setDiscardNote("");
        }}
        title="¿Descartar esta solicitud?"
        description="Sale de las nuevas. Si cambias de opinión, puedes regresarla a nueva."
        confirmText="Descartar"
        variant="destructive"
        onConfirm={async () => {
          if (await changeStatus("descartada", discardNote)) setDiscardNote("");
        }}
      >
        <label htmlFor="discard-note" className="mb-1.5 block text-sm font-semibold">
          Motivo <span className="font-normal text-muted-foreground">(opcional)</span>
        </label>
        <Textarea
          id="discard-note"
          value={discardNote}
          onChange={(e) => setDiscardNote(e.target.value)}
          maxLength={300}
          rows={3}
          placeholder="Por ejemplo: el cliente ya no quiere la reparación."
        />
      </ConfirmDialog>

      {abilities.convert && !converted ? (
        <ConvertQuoteDialog open={convertOpen} onOpenChange={setConvertOpen} request={request} />
      ) : null}
    </div>
  );
}
