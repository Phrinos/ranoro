// src/app/(app)/solicitudes/page.tsx
"use client";

// Buzón de «Cotiza con fotos» (D18, Corte 11): las solicitudes del sitio por estado, de la más reciente a la más vieja.
// La pestaña vive en la URL (?estado=) para volver del detalle a la misma lista.
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Camera, ChevronRight, Inbox, Loader2, RotateCw } from "lucide-react";
import { RequirePermission } from "@/components/auth/RequirePermission";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { quoteInboxAbilities } from "@/lib/quote-requests/permissions";
import {
  QUOTE_REQUEST_STATUSES,
  QUOTE_STATUS_LABELS,
  isQuoteRequestStatus,
  quotePanelLabels,
  quoteVehicleLabel,
  type QuoteRequest,
  type QuoteRequestStatus,
} from "@/lib/quote-requests/shared";
import { QUOTE_INBOX_PAGE, quoteRequestService } from "@/lib/services/quote-request.service";
import { withSuspense } from "@/lib/withSuspense";
import { QuoteStaffOnly, QuoteStatusBadge, quoteDateLabel } from "./components/quote-shared";

const EMPTY_TEXT: Record<QuoteRequestStatus, string> = {
  nueva: "No hay solicitudes nuevas. Las que lleguen del sitio aparecen aquí.",
  contactada: "No hay solicitudes en espera de respuesta del cliente.",
  convertida: "Todavía no se convierte ninguna solicitud en cotización.",
  descartada: "No hay solicitudes descartadas.",
};

function SolicitudesRoute() {
  return (
    <RequirePermission permission="services:view">
      <QuoteInbox />
    </RequirePermission>
  );
}

export default withSuspense(SolicitudesRoute, null);

function QuoteInbox() {
  const { currentUser } = useAuthContext();
  const permissions = usePermissions();
  const abilities = quoteInboxAbilities(permissions, currentUser?.role);
  if (!abilities.view) return <QuoteStaffOnly />;
  return <QuoteInboxList />;
}

function QuoteInboxList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const raw = searchParams.get("estado");
  const status: QuoteRequestStatus = isQuoteRequestStatus(raw) ? raw : "nueva";

  const [reloadKey, setReloadKey] = useState(0);
  const queryKey = `${status}:${reloadKey}`;
  const [snapshot, setSnapshot] = useState<{ key: string; requests: QuoteRequest[]; loadState: "loading" | "ready" | "error" }>({
    key: "",
    requests: [],
    loadState: "loading",
  });

  useEffect(() => {
    let cancelled = false;
    const unsub = quoteRequestService.onQuoteRequestsUpdate(
      status,
      (list) => {
        if (cancelled) return;
        setSnapshot({ key: queryKey, requests: list, loadState: "ready" });
      },
      // Un permission-denied pasajero (renovación del token) no vacía la lista ya cargada.
      () => {
        if (!cancelled) {
          setSnapshot((prev) =>
            prev.key === queryKey && prev.loadState === "ready"
              ? prev
              : { key: queryKey, requests: [], loadState: "error" },
          );
        }
      },
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [status, queryKey]);

  const active = snapshot.key === queryKey;
  const requests = active ? snapshot.requests : [];
  const loadState = active ? snapshot.loadState : "loading";

  const changeTab = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === "nueva") params.delete("estado");
    else params.set("estado", value);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Solicitudes de cotización"
        description={<p className="text-sm text-muted-foreground">Lo que mandan los clientes desde «Cotiza con fotos» del sitio.</p>}
      />

      <Tabs value={status} onValueChange={changeTab}>
        <TabsList aria-label="Estado de las solicitudes">
          {QUOTE_REQUEST_STATUSES.map((s) => (
            <TabsTrigger key={s} value={s}>
              {QUOTE_STATUS_LABELS[s]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {loadState === "loading" ? (
        <div className="flex h-40 items-center justify-center" role="status">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Cargando solicitudes…</span>
        </div>
      ) : loadState === "error" ? (
        <Card className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="font-semibold">No se pudieron cargar las solicitudes.</p>
          <Button variant="outline" onClick={() => setReloadKey((k) => k + 1)}>
            <RotateCw className="mr-2 h-4 w-4" aria-hidden="true" />
            Reintentar
          </Button>
        </Card>
      ) : requests.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 p-10 text-center text-muted-foreground">
          <Inbox className="h-8 w-8" aria-hidden="true" />
          <p>{EMPTY_TEXT[status]}</p>
        </Card>
      ) : (
        <>
          <ul className="space-y-3" aria-label={`Solicitudes: ${QUOTE_STATUS_LABELS[status].toLowerCase()}`}>
            {requests.map((r) => (
              <li key={r.id}>
                <QuoteRequestRow request={r} />
              </li>
            ))}
          </ul>
          {requests.length >= QUOTE_INBOX_PAGE ? (
            <p className="text-sm text-muted-foreground">Se muestran las {QUOTE_INBOX_PAGE} más recientes.</p>
          ) : null}
        </>
      )}
    </div>
  );
}

function QuoteRequestRow({ request }: { request: QuoteRequest }) {
  const panels = quotePanelLabels(request);
  const shown = panels.slice(0, 3).join(", ");
  const extra = panels.length > 3 ? ` y ${panels.length - 3} más` : "";
  const photos = request.photos?.length ?? 0;
  return (
    <Link
      href={`/solicitudes/${request.id}`}
      className="group flex items-center gap-4 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold">{request.customerName || "Sin nombre"}</span>
          <QuoteStatusBadge status={request.status} />
        </div>
        <p className="text-sm text-foreground">{quoteVehicleLabel(request.vehicle) || "Vehículo sin datos"}</p>
        <p className="truncate text-sm text-muted-foreground">
          {shown}
          {extra}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 text-right text-sm text-muted-foreground">
        <span>{quoteDateLabel(request.createdAt)}</span>
        <span className="inline-flex items-center gap-1">
          <Camera className="h-4 w-4" aria-hidden="true" />
          {photos === 1 ? "1 foto" : `${photos} fotos`}
        </span>
      </div>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
