"use client";

// Piezas comunes del buzón de «Cotiza con fotos»: estado, fecha y el aviso para quien no es staff.
import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMx, parseAnyDate } from "@/lib/date-mx";
import { QUOTE_STATUS_LABELS, isQuoteRequestStatus, type QuoteRequestStatus } from "@/lib/quote-requests/shared";

const STATUS_VARIANT: Record<QuoteRequestStatus, "blue" | "waiting" | "success" | "lightGray"> = {
  nueva: "blue",
  contactada: "waiting",
  convertida: "success",
  descartada: "lightGray",
};

export function QuoteStatusBadge({ status }: { status: unknown }) {
  if (!isQuoteRequestStatus(status)) return <Badge variant="outline">Sin estado</Badge>;
  return <Badge variant={STATUS_VARIANT[status]}>{QUOTE_STATUS_LABELS[status]}</Badge>;
}

/** «15 dic 2026, 14:05» en hora de CDMX; '' sin fecha. */
export function quoteDateLabel(value: unknown): string {
  const date = parseAnyDate(value);
  return date ? formatMx(date, "d MMM yyyy, HH:mm") : "";
}

/** Un Técnico puede tener services:view, pero las reglas no le dejan leer solicitudes (datos de contacto del cliente). */
export function QuoteStaffOnly() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
      <div className="mb-4 rounded-full bg-secondary p-4 text-foreground">
        <ShieldAlert className="h-10 w-10" aria-hidden="true" />
      </div>
      <h1 className="text-xl font-bold tracking-tight">Solo para el Asesor y el Superadministrador</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Las solicitudes de cotización traen los datos de contacto del cliente y solo las atiende el staff.
      </p>
      <Button asChild variant="outline" className="mt-6">
        <Link href="/servicios">
          <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
          Volver a Órdenes
        </Link>
      </Button>
    </div>
  );
}
