// src/app/(app)/punto-de-venta/nueva-venta/page.tsx
"use client";

import React, { useState, useCallback, useRef, useMemo } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import html2canvas from "html2canvas-pro";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Loader2, Copy, Share2, ArrowLeft } from "lucide-react";

import { RequirePermission } from "@/components/auth/RequirePermission";
import { posFormSchema, type POSFormValues } from "@/schemas/pos-form-schema";
import { saleService } from "@/lib/services";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { formatCurrency, generateTicketId } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { usePosCatalog } from "../hooks/use-pos-data";
import type { PosFormInput } from "./components/pos-form";

import type { InventoryItem, SaleReceipt } from "@/types";
import { Button } from "@/components/ui/button";
import { UnifiedPreviewDialog } from "@/components/shared/unified-preview-dialog";
import { InventorySearchDialog } from "@/components/shared/InventorySearchDialog";
import { TicketContent } from "@/app/(app)/ticket/components";
import { waShareUrl } from "@/lib/constants/business";
import {
  Tooltip, TooltipProvider, TooltipContent, TooltipTrigger,
} from "@/components/ui/tooltip";

const PosForm = dynamic(
  () => import("@/app/(app)/punto-de-venta/nueva-venta/components/pos-form").then((m) => ({ default: m.PosForm })),
  { ssr: false }
);

const emptySale = (): PosFormInput => ({
  items: [],
  customerName: "",
  customerPhone: "",
  payments: [{ method: "Efectivo", amount: undefined, folio: "" }],
});

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

async function ticketImage(node: HTMLElement): Promise<Blob | null> {
  const canvas = await html2canvas(node, { scale: 2.5, backgroundColor: null, useCORS: true });
  return new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
}

function NuevaVentaPageInner() {
  const { toast } = useToast();
  const router = useRouter();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const { items, isLoading } = usePosCatalog({ suppliers: false });
  const ticketRef = useRef<HTMLDivElement>(null);
  // Folio de la venta en curso: un reintento tras un error de red manda el mismo y el servicio no la duplica.
  const saleIdRef = useRef<string | null>(null);
  const submittingRef = useRef(false);

  const [saleForTicket, setSaleForTicket] = useState<SaleReceipt | null>(null);
  const [addItemOpen, setAddItemOpen] = useState(false);

  const methods = useForm<PosFormInput, unknown, POSFormValues>({
    resolver: zodResolver(posFormSchema),
    defaultValues: emptySale(),
  });
  const { getValues, setValue, formState: { isSubmitted } } = methods;

  const itemsById = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const stockOf = useCallback((id: string) => {
    const item = itemsById.get(id);
    return item && !item.isService ? item.stock : null;
  }, [itemsById]);

  const handleSaleCompletion = async (values: POSFormValues) => {
    if (submittingRef.current) return;
    if (!permissions.has("pos:create_sale")) {
      toast({ title: "Sin permiso", description: "No puedes registrar ventas.", variant: "destructive" });
      return;
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      return;
    }
    submittingRef.current = true;
    const saleId = (saleIdRef.current ??= generateTicketId());
    try {
      const { sale, alreadyRegistered } = await saleService.registerSale({
        saleId,
        items: values.items.map((i) => ({
          inventoryItemId: i.inventoryItemId,
          itemName: i.itemName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
        })),
        payments: values.payments,
        customerName: values.customerName,
        customerPhone: values.customerPhone,
        actor: { id: currentUser.id, name: currentUser.name },
      });
      setSaleForTicket(sale);
      toast(
        alreadyRegistered
          ? { title: "Esta venta ya estaba registrada", description: `#${sale.id}: no se volvió a cobrar ni a descontar inventario.` }
          : { title: "Venta registrada", description: `#${sale.id}` },
      );
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      // Ese folio ya tiene movimientos de caja sin venta: uno nuevo no choca con ellos.
      if (e instanceof PosError && e.code === "NOT_ALLOWED") saleIdRef.current = null;
      toast({
        title: "No se registró la venta",
        description: posErrorMessage(e, "Revisa tu conexión e inténtalo de nuevo; la venta no se duplicará."),
        variant: "destructive",
      });
    } finally {
      submittingRef.current = false;
    }
  };

  const handleTicketClosed = () => {
    saleIdRef.current = null;
    setSaleForTicket(null);
    methods.reset(emptySale());
    router.push("/punto-de-venta?tab=ventas");
  };

  const handleSelectItem = useCallback((picked: InventoryItem) => {
    const live = itemsById.get(picked.id);
    const name = live?.name ?? picked.name;
    const isService = live?.isService ?? picked.isService === true;
    const current = getValues("items") ?? [];
    const idx = current.findIndex((r) => r.inventoryItemId === picked.id);
    const inCart = idx >= 0 ? Number(current[idx].quantity) || 0 : 0;

    if (!isService) {
      const stock = live?.stock ?? Number(picked.quantity ?? picked.stock ?? 0);
      if (inCart + 1 > stock) {
        toast({ title: `Solo hay ${Math.max(0, stock)} de “${name}” en stock`, variant: "destructive" });
        return;
      }
    }

    if (idx >= 0) {
      setValue(`items.${idx}.quantity`, inCart + 1, { shouldDirty: true, shouldValidate: isSubmitted });
      toast({ title: "Cantidad actualizada", description: `“${name}”` });
      return;
    }
    setValue(
      "items",
      [
        ...current,
        {
          inventoryItemId: picked.id,
          itemName: name,
          quantity: 1,
          unitPrice: live?.salePrice ?? Number(picked.sellingPrice ?? picked.salePrice ?? 0),
          isService,
        },
      ],
      { shouldDirty: true, shouldValidate: isSubmitted },
    );
    toast({ title: "Artículo añadido", description: `“${name}”` });
  }, [getValues, setValue, isSubmitted, itemsById, toast]);

  const handleCopyAsImage = useCallback(async () => {
    if (!ticketRef.current || !saleForTicket) return;
    try {
      const blob = await ticketImage(ticketRef.current);
      if (!blob) throw new Error("No se generó la imagen del ticket.");
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
        toast({ title: "No disponible", description: "Tu navegador no permite copiar imágenes." });
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast({ title: "Imagen copiada" });
    } catch (e) {
      console.error(e);
      toast({ title: "Error al copiar", variant: "destructive" });
    }
  }, [saleForTicket, toast]);

  const handleShare = useCallback(async () => {
    if (!ticketRef.current || !saleForTicket) return;
    try {
      const blob = await ticketImage(ticketRef.current);
      if (!blob) throw new Error("No se generó la imagen del ticket.");
      const file = new File([blob], `ticket_${saleForTicket.id}.png`, { type: "image/png" });
      if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Ticket de Venta" });
      } else {
        const msg = `Folio: ${saleForTicket.id}\nTotal: ${formatCurrency(saleForTicket.totalAmount)}\n¡Gracias!`;
        window.open(waShareUrl(msg), "_blank", "noopener");
      }
    } catch (e) {
      if (!isAbort(e)) {
        console.error(e);
        toast({ title: "Error al compartir", variant: "destructive" });
      }
    }
  }, [saleForTicket, toast]);

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <>
      {/* Header */}
      <div className="mb-6 pl-4 border-l-[3px] border-primary">
        <Link href="/punto-de-venta?tab=ventas" className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1 mb-2 transition-colors w-fit">
          <ArrowLeft className="h-4 w-4" /> Volver a Ventas
        </Link>
        <h1 className="text-2xl font-black">Nueva Venta</h1>
        <p className="text-muted-foreground text-sm mt-0.5">Añade artículos del inventario y finaliza la transacción.</p>
      </div>

      <FormProvider {...methods}>
        <PosForm
          onSaleComplete={handleSaleCompletion}
          onOpenAddItemDialog={() => setAddItemOpen(true)}
          stockOf={stockOf}
        />
      </FormProvider>

      <InventorySearchDialog
        open={addItemOpen}
        onOpenChange={setAddItemOpen}
        inventoryItems={items}
        onItemSelected={handleSelectItem}
      />

      {saleForTicket && (
        <UnifiedPreviewDialog
          open
          onOpenChange={(open) => { if (!open) handleTicketClosed(); }}
          title="Venta Completada"
          sale={saleForTicket}
          footerContent={
            <div className="flex w-full justify-end gap-2">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="icon" className="h-11 w-11 bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100" onClick={handleCopyAsImage} aria-label="Copiar imagen del ticket">
                      <Copy className="h-5 w-5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent><p>Copiar imagen</p></TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="icon" className="h-11 w-11 bg-green-50 text-green-700 border-green-200 hover:bg-green-100" onClick={handleShare} aria-label="Compartir ticket">
                      <Share2 className="h-5 w-5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent><p>Compartir / WhatsApp</p></TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          }
        >
          <TicketContent ref={ticketRef} sale={saleForTicket} />
        </UnifiedPreviewDialog>
      )}
    </>
  );
}

export default function NuevaVentaPage() {
  return (
    <RequirePermission permission="pos:create_sale">
      <NuevaVentaPageInner />
    </RequirePermission>
  );
}
