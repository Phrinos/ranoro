"use client";

// «Convertir en cotización»: el asesor dice de qué pieza es cada foto (salen como «antes» de esa pieza en la orden) y el
// servidor crea la orden de carrocería con una partida por pieza. Después se abre el editor para ligar el vehículo.
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { getIdTokenOrThrow } from "@/lib/client-auth";
import { PROMO } from "@/lib/constants/business";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { formatMXN } from "@/lib/money";
import { quoteInboxAbilities } from "@/lib/quote-requests/permissions";
import { quoteOrderItems } from "@/lib/quote-requests/order";
import type { QuoteRequest } from "@/lib/quote-requests/shared";
import { convertQuoteRequestAction } from "../actions";
import { QuotePhotoThumb, useQuotePhotoUrls } from "./quote-photo-grid";

const GENERAL = "__general__";

export function ConvertQuoteDialog({
  open,
  onOpenChange,
  request,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  request: QuoteRequest;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { currentUser } = useAuthContext();
  const permissions = usePermissions();
  const abilities = quoteInboxAbilities(permissions, currentUser?.role);
  const photos = useMemo(() => request.photos ?? [], [request.photos]);
  const urls = useQuotePhotoUrls(open ? photos : []);
  const items = useMemo(() => quoteOrderItems(request), [request]);
  // Con una sola pieza, todas las fotos son suyas; con varias, el asesor las reparte (por defecto, generales).
  const [assignments, setAssignments] = useState<Array<string | null>>(() =>
    photos.map(() => (items.length === 1 ? items[0].panel : null)),
  );
  const [submitting, setSubmitting] = useState(false);

  const total = items.length * PROMO.pricePerPanelMXN;

  const submit = async () => {
    if (!abilities.convert) {
      toast({ title: "Tu rol no puede crear cotizaciones", variant: "destructive" });
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    try {
      const result = await convertQuoteRequestAction({
        idToken: await getIdTokenOrThrow(),
        requestId: request.id,
        assignments: photos.map((_, i) => assignments[i] ?? null),
      });
      if (!result.ok) {
        toast({ title: "No se pudo crear la cotización", description: result.error, variant: "destructive" });
        return;
      }
      toast({
        title: result.data.alreadyConverted ? "Esta solicitud ya tenía su cotización" : "Cotización creada",
        description: result.data.folio ? `Folio ${result.data.folio}. Liga el vehículo para terminarla.` : "Liga el vehículo para terminarla.",
      });
      onOpenChange(false);
      router.push(`/servicios/${result.data.serviceId}`);
    } catch (e) {
      toast({
        title: "No se pudo crear la cotización",
        description: e instanceof Error ? e.message : "Inténtalo de nuevo.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Convertir en cotización</DialogTitle>
          <DialogDescription>
            Se crea una cotización de enderezado y pintura con una partida por pieza, a {formatMXN(PROMO.pricePerPanelMXN)} cada una
            (promoción, IVA incluido). Después ajustas tratamientos y precios en la orden y ligas el vehículo.
          </DialogDescription>
        </DialogHeader>

        <section aria-labelledby="convert-items" className="space-y-2">
          <h3 id="convert-items" className="text-sm font-bold">
            Piezas ({items.length})
          </h3>
          <ul className="divide-y divide-border rounded-md border border-border text-sm">
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span>{item.itemName}</span>
                <span className="font-semibold tabular-nums">{formatMXN(item.sellingPrice)}</span>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 bg-secondary px-3 py-2 font-bold">
              <span>Total</span>
              <span className="tabular-nums">{formatMXN(total)}</span>
            </li>
          </ul>
        </section>

        {photos.length > 0 ? (
          <section aria-labelledby="convert-photos" className="space-y-2">
            <h3 id="convert-photos" className="text-sm font-bold">
              ¿De qué pieza es cada foto?
            </h3>
            <p className="text-sm text-muted-foreground">
              Las fotos de una pieza salen como «antes» en la pestaña «Carrocería y pintura»; las generales, en Recepción.
            </p>
            <ul className="grid gap-3 sm:grid-cols-2">
              {photos.map((photo, index) => (
                <li key={photo.path} className="flex items-center gap-3 rounded-md border border-border p-2">
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded">
                    <QuotePhotoThumb state={urls[index]} alt={`Foto ${index + 1} del cliente`} link={false} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="mb-1 block text-xs font-semibold text-muted-foreground" id={`photo-${index}-label`}>
                      Foto {index + 1}
                    </span>
                    <Select
                      value={assignments[index] ?? GENERAL}
                      onValueChange={(value) =>
                        setAssignments((prev) => photos.map((_, i) => (i === index ? (value === GENERAL ? null : value) : prev[i] ?? null)))
                      }
                      disabled={submitting}
                    >
                      <SelectTrigger aria-labelledby={`photo-${index}-label`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={GENERAL}>Foto general</SelectItem>
                        {items.map((item) => (
                          <SelectItem key={item.id} value={item.panel}>
                            {item.itemName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} disabled={submitting}>
            {submitting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
            )}
            Crear cotización
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
