// src/app/(app)/ticket/components/TicketPreviewModal.tsx
// Unified ticket preview + share dialog (replaces ShareServiceDialog).
"use client";

import React, { useRef, useCallback, useState, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Copy,
  ExternalLink,
  Phone,
  CheckCircle,
  Image as ImageIcon,
  Printer,
  Share2,
} from "lucide-react";
import { Icon } from "@iconify/react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import html2canvas from "html2canvas-pro";
import type { SaleReceipt, ServiceRecord, Vehicle } from "@/types";
import { TicketContent } from "./TicketContent";
import { WhatsAppSendModal } from "./WhatsAppSendModal";
import { formatPhoneDisplay, normalizePhone } from "@/lib/constants/business";
import { publicServiceUrl } from "@/lib/workshop/public-url";
import { depositShown } from "@/lib/bodywork-flow";

// ─── Props ───────────────────────────────────────────────────────────────────

export interface TicketPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pass either a service or a sale */
  service?: ServiceRecord | null;
  sale?: SaleReceipt | null;
  vehicle?: Vehicle | null;
  /** Hide admin-specific tools when viewed from the public portal */
  isPublicView?: boolean;
}

// ─── Component ───────────────────────────────────────────────────────────────

export function TicketPreviewModal({
  open,
  onOpenChange,
  service,
  sale,
  vehicle,
  isPublicView = false,
}: TicketPreviewModalProps) {
  const { toast } = useToast();
  const ticketRef = useRef<HTMLDivElement>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);
  const [whatsappOpen, setWhatsappOpen] = useState(false);

  // ── Derived info ──
  const customerPhone = useMemo(() => {
    if (service) {
      return (
        (service as any).customerPhone ||
        (service as any).phone ||
        (vehicle as any)?.ownerPhone ||
        null
      );
    }
    if (sale) return (sale as any).customerPhone || null;
    return null;
  }, [service, sale, vehicle]);

  const normalizedPhone = useMemo(() => normalizePhone(customerPhone), [customerPhone]);
  const displayPhone = useMemo(() => formatPhoneDisplay(customerPhone) || "Sin teléfono", [customerPhone]);

  const customerName = useMemo(() => {
    return (service?.customerName || (sale as any)?.customerName || "Cliente").trim();
  }, [service, sale]);

  const vehicleName = useMemo(() => {
    if (vehicle) return `${vehicle.make || ""} ${vehicle.model || ""} ${vehicle.year || ""}`.trim();
    return service?.vehicleIdentifier || "Vehículo";
  }, [vehicle, service]);

  const publicUrl = useMemo(
    () => (service ? publicServiceUrl(service.publicId || service.id) : ""),
    [service]
  );

  const isDelivered = service?.status === "Entregado";
  // D30: mismo criterio que TicketContent para el recibo de anticipo.
  const isDepositReceipt = !!service && !isDelivered && service.status !== "Cancelado" && depositShown(service) > 0;
  const ticketTitle = isDepositReceipt ? "Recibo de anticipo" : "Ticket de Servicio";

  const captureTicketImagePromise = useCallback(async (): Promise<Blob> => {
    if (!ticketRef.current) throw new Error("No ticket ref");
    const canvas = await html2canvas(ticketRef.current, {
      scale: 2.5,
      backgroundColor: "white",
      useCORS: true,
      logging: false,
    });
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create blob"));
      }, "image/png");
    });
  }, []);

  const captureImageFile = useCallback(async (): Promise<File> => {
    const blob = await captureTicketImagePromise();
    const name = (customerName || 'ticket').replace(/\s+/g, '-').toLowerCase();
    return new File([blob], `ticket-${name}.png`, { type: "image/png" });
  }, [captureTicketImagePromise, customerName]);

  const handleCopyTicketImage = useCallback(async () => {
    try {
      const item = new ClipboardItem({
        "image/png": captureTicketImagePromise() as any
      });
      await navigator.clipboard.write([item]);
      setCopiedImage(true);
      toast({ title: "Ticket copiado", description: "Imagen copiada al portapapeles." });
      setTimeout(() => setCopiedImage(false), 2500);
    } catch (err) {
      console.error("Error copying ticket:", err);
      toast({ title: "Error", description: "No se pudo copiar la imagen del ticket.", variant: "destructive" });
    }
  }, [captureTicketImagePromise, toast]);

  const handleBeforeWhatsApp = useCallback(async () => {
    try {
      const item = new ClipboardItem({
        "image/png": captureTicketImagePromise() as any
      });
      await navigator.clipboard.write([item]);
      toast({ title: "Imagen copiada", description: "Pégala en el chat de WhatsApp." });
    } catch {
      // Non-fatal: user may not have clipboard write support
    }
  }, [captureTicketImagePromise, toast]);

  const handleCopyLink = useCallback(async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopiedLink(true);
      toast({ title: "Enlace copiado" });
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      toast({ title: "Error al copiar", variant: "destructive" });
    }
  }, [publicUrl, toast]);

  const handleShare = useCallback(async () => {
    if (navigator.share) {
      try {
        const file = await captureImageFile();
        await navigator.share({ files: [file], title: `Ticket — ${customerName}` });
      } catch (e: any) {
        if (e?.name !== "AbortError") toast({ title: "Error al compartir", variant: "destructive" });
      }
    } else {
      await handleCopyTicketImage();
    }
  }, [captureImageFile, customerName, toast, handleCopyTicketImage]);

  const handleOpenAsClient = useCallback(() => {
    if (publicUrl) window.open(publicUrl, "_blank", "noopener,noreferrer");
  }, [publicUrl]);

  if (!service && !sale) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={cn("p-0 overflow-hidden", isPublicView ? "max-w-md" : "max-w-3xl")}>
          {isPublicView && (
            <DialogHeader className="sr-only">
              <DialogTitle>{ticketTitle}</DialogTitle>
              <DialogDescription>Vista del ticket de tu orden.</DialogDescription>
            </DialogHeader>
          )}
          <div className={cn("grid grid-cols-1", !isPublicView && "md:grid-cols-[300px_1fr]")}>

            {/* ── LEFT PANEL: Actions ───────────────────────────── */}
            {!isPublicView && (
            <div className="bg-muted/30 p-5 flex flex-col gap-4 border-r border-border/50">
              <DialogHeader className="space-y-1">
                <DialogTitle className="text-base flex items-center gap-2">
                  <Printer className="h-4 w-4 text-primary" />
                  {ticketTitle}
                </DialogTitle>
                <DialogDescription className="text-xs leading-relaxed">
                  {isDepositReceipt
                    ? "Copia o comparte el recibo del anticipo de la orden."
                    : "Imprime, copia o comparte el ticket del servicio."}
                </DialogDescription>
              </DialogHeader>

              {/* Client card */}
              <div className="bg-card rounded-xl border p-3 space-y-1.5">
                <p className="text-sm font-semibold truncate">{customerName}</p>
                <div className="flex items-center gap-1.5 text-sm">
                  <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className={cn(
                    "font-mono text-xs",
                    normalizedPhone ? "text-foreground" : "text-destructive"
                  )}>
                    {displayPhone}
                  </span>
                </div>
                {vehicleName && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span>🚗</span>
                    <span className="truncate">{vehicleName}</span>
                  </div>
                )}
                {isDelivered && (
                  <Badge variant="success" className="text-[10px] mt-1">
                    <CheckCircle className="h-3 w-3 mr-1" /> Entregado
                  </Badge>
                )}
              </div>



              {/* Copy image */}
              <Button
                variant="outline"
                onClick={handleCopyTicketImage}
                className="w-full gap-2 border-purple-300 text-purple-700 hover:bg-purple-50"
              >
                {copiedImage
                  ? <><CheckCircle className="h-4 w-4 text-green-600" /> ¡Copiado!</>
                  : <><ImageIcon className="h-4 w-4" /> Copiar como Imagen</>}
              </Button>

              <Separator />

              {/* Public link (admin only) */}
              {publicUrl && !isPublicView && (
                <div className="space-y-2">
                  <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Enlace Público
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      readOnly
                      value={publicUrl}
                      className="flex-1 px-2.5 py-2 text-xs border rounded-lg bg-card text-muted-foreground font-mono truncate"
                    />
                    <Button variant="outline" size="icon" onClick={handleCopyLink} className="h-9 w-9 shrink-0 bg-card">
                      {copiedLink
                        ? <CheckCircle className="h-3.5 w-3.5 text-green-600" />
                        : <Copy className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                  <Button variant="outline" onClick={handleOpenAsClient} className="w-full h-9 text-xs bg-card gap-2">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Ver como cliente
                  </Button>
                </div>
              )}
              {!isPublicView && <Separator />}

              {/* WhatsApp & Sharing */}
              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Compartir
                </label>
                {!isPublicView && (
                  <Button
                    onClick={() => setWhatsappOpen(true)}
                    className="w-full h-11 bg-[#25D366] hover:bg-[#1ebe57] text-white gap-2 shadow-xs"
                  >
                    <Icon icon="logos:whatsapp-icon" className="h-5 w-5" />
                    Enviar Ticket
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={handleShare}
                  className="w-full gap-2"
                >
                  <Share2 className="h-4 w-4" />
                  Compartir como Imagen
                </Button>
              </div>
            </div>
            )}

            {/* ── RIGHT PANEL: 80mm Preview ─────────────────────── */}
            <div className={cn("flex flex-col bg-neutral-100 max-h-[90vh]", !isPublicView && "hidden md:flex")}>
              {!isPublicView && (
                <div className="px-4 py-3 border-b bg-background shrink-0">
                  <p className="text-sm font-medium">Vista previa — 80mm</p>
                </div>
              )}
              <ScrollArea className="flex-1">
                <div className="flex justify-center p-6">
                  <div className="shadow-xl rounded-sm">
                    <TicketContent
                      service={service ?? undefined}
                      sale={sale ?? undefined}
                      vehicle={vehicle ?? undefined}
                    />
                  </div>
                </div>
              </ScrollArea>

              {isPublicView && (
                <div className="p-4 bg-background border-t">
                  <Button onClick={handleShare} className="w-full gap-2 bg-primary hover:bg-primary/90 text-white font-bold h-12 shadow-md" size="lg">
                    <Share2 className="h-5 w-5" />
                    Compartir Ticket
                  </Button>
                </div>
              )}
            </div>

          </div>

          {/* ── OFF-SCREEN RENDERER FOR HTML2CANVAS ─────────────────────── */}
          <div className="fixed top-0 left-[200vw]">
             <div ref={ticketRef} className="bg-white">
               <TicketContent
                 service={service ?? undefined}
                 sale={sale ?? undefined}
                 vehicle={vehicle ?? undefined}
               />
             </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* WhatsApp send sub-modal */}
      <WhatsAppSendModal
        open={whatsappOpen}
        onOpenChange={setWhatsappOpen}
        clientPhone={customerPhone}
        clientName={customerName}
        vehicleName={vehicleName}
        publicUrl={publicUrl}
        onBeforeSend={handleBeforeWhatsApp}
      />
    </>
  );
}
