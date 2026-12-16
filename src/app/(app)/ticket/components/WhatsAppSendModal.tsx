// src/app/(app)/ticket/components/WhatsAppSendModal.tsx
// Modal for sending a ticket via WhatsApp — shows client number + manual override field.
"use client";

import React, { useState, useCallback } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { WhatsAppIcon } from "@/components/shared/social-icons";
import { Phone, Send, User } from "lucide-react";
import { formatPhoneDisplay, normalizePhone, toWaMe } from "@/lib/constants/business";

// ─── Mensaje ────────────────────────────────────────────────────────────────

interface TicketMessageInput {
  clientName: string;
  vehicleName: string;
  publicUrl: string;
  stageLabel?: string | null;
  promisedDateLabel?: string | null;
}

function buildTicketMessage({ clientName, vehicleName, publicUrl, stageLabel, promisedDateLabel }: TicketMessageInput): string {
  return [
    `Hola ${clientName} 👋`,
    ``,
    `Aquí te envío el ticket de tu servicio para tu *${vehicleName}*.`,
    `(La imagen del ticket está copiada, pégala en este chat)`,
    stageLabel ? `Tu vehículo está en la etapa: *${stageLabel}*.` : null,
    promisedDateLabel ? `Fecha compromiso de entrega: *${promisedDateLabel}*.` : null,
    ``,
    publicUrl ? `También puedes ver todos los detalles aquí:\n${publicUrl}` : null,
    ``,
    `¡Gracias por tu preferencia! 🚗`,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

// ─── Props ───────────────────────────────────────────────────────────────────

export interface WhatsAppSendModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-filled from the client record */
  clientPhone?: string | number | null;
  clientName?: string;
  vehicleName?: string;
  publicUrl?: string;
  /** Etapa de carrocería y fecha compromiso ya formateadas; se omiten si no hay. */
  stageLabel?: string | null;
  promisedDateLabel?: string | null;
  /** Called before opening WhatsApp so the parent can copy the ticket image */
  onBeforeSend?: () => Promise<void>;
}

// ─── Component ───────────────────────────────────────────────────────────────

export function WhatsAppSendModal({
  open,
  onOpenChange,
  clientPhone,
  clientName = "Cliente",
  vehicleName = "su vehículo",
  publicUrl = "",
  stageLabel,
  promisedDateLabel,
  onBeforeSend,
}: WhatsAppSendModalProps) {
  const [manualPhone, setManualPhone] = useState("");
  const [isSending, setIsSending] = useState(false);

  const clientPhoneNormalized = normalizePhone(clientPhone);

  const buildMessage = useCallback(
    () => buildTicketMessage({ clientName, vehicleName, publicUrl, stageLabel, promisedDateLabel }),
    [clientName, vehicleName, publicUrl, stageLabel, promisedDateLabel]
  );

  const handleSend = useCallback(
    async (phoneToSend: string) => {
      const url = toWaMe(phoneToSend, buildMessage());
      if (!url) return;

      setIsSending(true);
      try {
        if (onBeforeSend) await onBeforeSend();
        setTimeout(() => window.open(url, "_blank", "noopener,noreferrer"), 300);
        onOpenChange(false);
      } finally {
        setIsSending(false);
      }
    },
    [onBeforeSend, buildMessage, onOpenChange]
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <WhatsAppIcon className="h-5 w-5" />
            Enviar por WhatsApp
          </DialogTitle>
          <DialogDescription>
            Se copiará la imagen del ticket y se abrirá WhatsApp.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {/* Client number */}
          {clientPhoneNormalized ? (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">
                Número del cliente
              </Label>
              <div className="flex items-center gap-2 p-3 rounded-lg border bg-muted/30">
                <User className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{clientName}</p>
                  <p className="text-xs text-muted-foreground font-mono">
                    {formatPhoneDisplay(clientPhone)}
                  </p>
                </div>
                <Button
                  size="sm"
                  disabled={isSending}
                  className="bg-[#25D366] hover:bg-[#1ebe57] text-white gap-1.5 shrink-0"
                  onClick={() => handleSend(String(clientPhone))}
                >
                  <Send className="h-3.5 w-3.5" />
                  Enviar
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-2">
              ⚠ Este cliente no tiene número de teléfono registrado.
            </p>
          )}

          <Separator />

          {/* Manual phone */}
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">
              Enviar a otro número
            </Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  type="tel"
                  placeholder="10 dígitos sin espacios"
                  containerClassName="pl-9 text-sm"
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value.replace(/\D/g, ""))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && manualPhone.length >= 10) {
                      handleSend(manualPhone);
                    }
                  }}
                />
              </div>
              <Button
                size="sm"
                disabled={isSending || manualPhone.length < 10}
                className="bg-[#25D366] hover:bg-[#1ebe57] text-white gap-1.5 shrink-0"
                onClick={() => handleSend(manualPhone)}
              >
                <Send className="h-3.5 w-3.5" />
                Enviar
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Introduce los 10 dígitos del número de destino (MX).
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
