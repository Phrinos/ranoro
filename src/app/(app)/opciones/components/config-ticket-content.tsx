// src/app/(app)/opciones/components/config-ticket-content.tsx
"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useForm, useWatch, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useReactToPrint } from "react-to-print";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Save, Printer, Loader2, AlertTriangle } from "lucide-react";
import type { SaleReceipt } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { IVA_RATE } from "@/lib/money";
import { printReceiptIframe } from "@/lib/print/receipt";
import { defaultTicketSettings } from "@/lib/constants/app";
import { toTicketSettings } from "@/lib/workshop/config";
import { fetchWorkshopConfig, saveTicketLayout } from "@/lib/workshop/client";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import {
  ticketLayoutFormSchema,
  ticketLayoutFormValues,
  ticketLayoutFromForm,
  type TicketLayoutFormInput,
  type TicketLayoutFormValues,
} from "@/lib/workshop/forms";

import { HeaderLogoCard } from "./config-ticket/header-logo-card";
import { InformacionNegocioCard } from "./config-ticket/informacion-negocio-card";
import { EstiloTextoTicketCard } from "./config-ticket/estilo-texto-ticket-card";
import { MensajesPiePaginaCard } from "./config-ticket/mensajes-pie-pagina-card";
import { PieTicketEspaciadoCard } from "./config-ticket/pie-ticket-espaciado-card";
import { TicketContent } from "@/app/(app)/ticket/components";

const sampleSale: SaleReceipt = {
  id: "PREVIEW-001",
  saleDate: new Date().toISOString(),
  items: [
    {
      itemId: "X1",
      itemName: "Artículo demo 1",
      quantity: 2,
      unitPrice: 116,
      total: 232,
    },
    {
      itemId: "X2",
      itemName: "Artículo demo 2",
      quantity: 1,
      unitPrice: 58,
      total: 58,
    },
  ],
  subTotal: (232 + 58) / (1 + IVA_RATE),
  tax: 232 + 58 - (232 + 58) / (1 + IVA_RATE),
  totalAmount: 232 + 58,
  customerName: "Cliente Demo",
};

export function ConfiguracionTicketPageContent() {
  const { toast } = useToast();
  const { currentUser } = useAuthContext();
  const canSave = currentUser?.role === "Superadministrador";
  const { config } = useWorkshopConfig();
  const [hydrated, setHydrated] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);

  const methods = useForm<TicketLayoutFormInput, unknown, TicketLayoutFormValues>({
    resolver: zodResolver(ticketLayoutFormSchema),
    defaultValues: ticketLayoutFormValues(config),
  });

  // Se llena una sola vez con una lectura fresca (no la caché de la sesión), para no guardar sobre datos viejos y
  // para que un refresco de la configuración no pise lo que se edita.
  useEffect(() => {
    let cancelled = false;
    fetchWorkshopConfig()
      .then((freshConfig) => {
        if (cancelled) return;
        methods.reset(ticketLayoutFormValues(freshConfig));
        setHydrated(true);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [methods]);

  const watchedValues = useWatch({ control: methods.control });
  const parsedPreview = ticketLayoutFormSchema.safeParse(watchedValues);
  const previewSettings = {
    ...toTicketSettings(config),
    ...(parsedPreview.success ? ticketLayoutFromForm(parsedPreview.data) : {}),
  };

  const handlePrint = useReactToPrint({
    contentRef: previewRef,
    documentTitle: "Ticket de prueba",
    print: printReceiptIframe,
    onPrintError: (_where, error) => {
      console.error("Error al imprimir el ticket de prueba:", error.message);
      toast({ title: "No se pudo imprimir", description: "Intenta de nuevo.", variant: "destructive" });
    },
  });

  const onSubmit = useCallback(
    async (values: TicketLayoutFormValues) => {
      if (!canSave || !currentUser || !hydrated) {
        toast({ title: "Sin permiso", description: "Solo el Superadministrador puede cambiar el ticket.", variant: "destructive" });
        return;
      }
      try {
        const saved = await saveTicketLayout(ticketLayoutFromForm(values), { id: currentUser.id, name: currentUser.name });
        methods.reset(ticketLayoutFormValues(saved));
        toast({ title: "Ticket guardado", description: "Todos los equipos imprimirán con este formato." });
      } catch (error) {
        console.error("Error al guardar el formato del ticket:", error instanceof Error ? error.message : String(error));
        toast({ title: "Error al guardar", description: "No se guardó ningún cambio. Intenta de nuevo.", variant: "destructive" });
      }
    },
    [canSave, currentUser, hydrated, methods, toast]
  );

  if (loadFailed) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm max-w-3xl">
        <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
        <p>No se pudo cargar la configuración del ticket. Revisa tu conexión y recarga la página; no guardes hasta que cargue.</p>
      </div>
    );
  }

  if (!hydrated) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const { isDirty, isSubmitting } = methods.formState;

  return (
    <div className="max-w-6xl mx-auto">
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_450px] gap-6">
        <div className="flex-1">
          <FormProvider {...methods}>
            <Form {...methods}>
              <form onSubmit={methods.handleSubmit(onSubmit)} className="space-y-6">
                {!canSave && (
                  <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
                    Solo el Superadministrador puede cambiar el formato del ticket.
                  </p>
                )}
                <fieldset disabled={!canSave} className="space-y-6">
                  <HeaderLogoCard defaultLogoWidth={defaultTicketSettings.logoWidth} />
                  <InformacionNegocioCard
                    identity={config}
                    defaultHeaderFontSize={defaultTicketSettings.headerFontSize}
                  />
                  <EstiloTextoTicketCard
                    defaultBodyFontSize={defaultTicketSettings.bodyFontSize}
                    defaultItemsFontSize={defaultTicketSettings.itemsFontSize}
                    defaultTotalsFontSize={defaultTicketSettings.totalsFontSize}
                  />
                  <MensajesPiePaginaCard defaultFooterFontSize={defaultTicketSettings.footerFontSize} />
                  <PieTicketEspaciadoCard />
                </fieldset>
                <div className="flex items-center justify-end gap-3">
                  {isDirty && <span className="text-xs text-muted-foreground">Hay cambios sin guardar</span>}
                  <Button type="submit" disabled={!canSave || !isDirty || isSubmitting}>
                    <Save className="mr-2 h-4 w-4" />
                    {isSubmitting ? "Guardando…" : "Guardar cambios"}
                  </Button>
                </div>
              </form>
            </Form>
          </FormProvider>
        </div>
        <div className="w-full">
          <Card className="shadow-lg sticky top-24">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Vista Previa del Ticket</CardTitle>
                <CardDescription>Así se verá tu ticket impreso.</CardDescription>
              </div>
              <Button
                type="button"
                onClick={() => handlePrint()}
                variant="outline"
                aria-label="Imprimir ticket de vista previa"
              >
                <Printer className="mr-2 h-4 w-4" />
                Imprimir
              </Button>
            </CardHeader>
            <CardContent className="bg-gray-200 p-4 sm:p-8 flex justify-center overflow-auto">
              <div className="ticket-preview-content">
                <TicketContent ref={previewRef} sale={sampleSale} previewWorkshopInfo={previewSettings} />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
