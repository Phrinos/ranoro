// src/app/(app)/punto-de-venta/components/sales-tab.tsx
"use client";

import React, { useState, useMemo, useCallback, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, cn } from "@/lib/utils";
import {
  dayKeyFromPickerDate, formatMx, mxMonthKey, parseAnyDate, pickerDateFromDayKey, shiftDayKey, shiftMonthKey,
} from "@/lib/date-mx";
import { Search, ChevronLeft, ChevronRight, Receipt, Eye, Share2, Copy, Ban, AlertTriangle } from "lucide-react";
import { DatePickerWithRange } from "@/components/ui/date-picker-with-range";
import { saleService, isSameMxDay } from "@/lib/services";
import type { CostLookup } from "@/lib/finance-metrics";
import { saleCreditState, salesKpis } from "@/lib/pos/sale-math";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { isSuperAdminRole } from "@/lib/roles";
import { useToast } from "@/hooks/use-toast";
import html2canvas from "html2canvas-pro";
import Link from "next/link";
import type { SaleReceipt } from "@/types";
import { UnifiedPreviewDialog } from "@/components/shared/unified-preview-dialog";
import { TicketContent } from "@/app/(app)/ticket/components";
import { waShareUrl } from "@/lib/constants/business";
import { ReasonDialog } from "@/app/(app)/administracion/components/dialogs/reason-dialog";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { useSalesInRange } from "../hooks/use-pos-data";

const PAGE_SIZE = 25;

type PickerRange = { from: Date | undefined; to?: Date | undefined };
type StatusFilter = "all" | "Completado" | "Cancelado" | "credito";

const STATUS_FILTERS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "Todas" },
  { value: "Completado", label: "Completadas" },
  { value: "Cancelado", label: "Canceladas" },
  { value: "credito", label: "Con saldo a crédito" },
];

function currentMonthPickerRange(): PickerRange {
  const month = mxMonthKey();
  return {
    from: pickerDateFromDayKey(`${month}-01`),
    to: pickerDateFromDayKey(shiftDayKey(`${shiftMonthKey(month, 1)}-01`, -1)),
  };
}

const saleFolio = (id: string) => (id.startsWith("RNR-") ? id : id.slice(-6).toUpperCase());
const customerOf = (sale: SaleReceipt): string => (typeof sale.customerName === "string" && sale.customerName.trim()) || "Mostrador";
const saleDateLabel = (sale: SaleReceipt): string => {
  const d = parseAnyDate(sale.saleDate);
  return d ? formatMx(d, "dd/MM/yy HH:mm") : "—";
};
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

async function ticketImage(node: HTMLElement): Promise<Blob | null> {
  const canvas = await html2canvas(node, { scale: 2.5, backgroundColor: null, useCORS: true });
  return new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
}

function SaleBadges({ sale, className }: { sale: SaleReceipt; className?: string }) {
  if (sale.status === "Cancelado") {
    return <div className={cn("flex justify-center", className)}><Badge variant="lightRed" className="text-[11px]">Cancelada</Badge></div>;
  }
  const credit = saleCreditState(sale);
  return (
    <div className={cn("flex flex-wrap justify-center gap-1", className)}>
      <Badge variant="success" className="text-[11px]">Completada</Badge>
      {credit.pending > 0 && (
        <Badge variant="waiting" className="text-[11px]">
          Crédito · pendiente {formatCurrency(credit.pending)}
        </Badge>
      )}
      {credit.status === "Pagado" && (
        <Badge variant="blue" className="text-[11px]">Crédito pagado</Badge>
      )}
    </div>
  );
}

interface CancelActionProps {
  sale: SaleReceipt;
  canCancel: boolean;
  canCancelPastDays: boolean;
  onCancel: (sale: SaleReceipt) => void;
  className?: string;
}

/** D25: el Asesor cancela las ventas del día; las de otro día, solo quien también puede revertir movimientos de caja. */
function CancelSaleAction({ sale, canCancel, canCancelPastDays, onCancel, className }: CancelActionProps) {
  if (!canCancel || sale.status === "Cancelado") return null;
  if (!canCancelPastDays && !isSameMxDay(sale.saleDate)) {
    return (
      <Button variant="ghost" size="sm" className={cn("h-control text-xs md:h-8", className)} disabled>
        Solo las ventas de hoy
      </Button>
    );
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn("h-control gap-1 text-xs text-destructive md:h-8 hover:bg-destructive-soft hover:text-destructive", className)}
      onClick={() => onCancel(sale)}
    >
      <Ban className="h-3.5 w-3.5" /> Cancelar venta
    </Button>
  );
}

interface SalesTabProps {
  /** Costo actual por artículo (archivados incluidos) para la utilidad de las ventas sin costo congelado. */
  costs: CostLookup;
}

export function SalesTab({ costs }: SalesTabProps) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const ticketRef = useRef<HTMLDivElement>(null);

  const canView = permissions.has("pos:view_sales");
  const canCreate = permissions.has("pos:create_sale");
  const canCancel = permissions.has("pos:delete_sale");
  const canCancelPastDays = canCancel && permissions.has("finances:delete_entries");
  const canViewCosts = permissions.has("inventory:view_costs");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [dateRange, setDateRange] = useState<PickerRange | undefined>(currentMonthPickerRange);
  const [page, setPage] = useState(1);
  const [ticketSale, setTicketSale] = useState<SaleReceipt | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SaleReceipt | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  const range = useMemo(() => {
    if (!dateRange?.from) return null;
    const fromKey = dayKeyFromPickerDate(dateRange.from);
    return { fromKey, toKey: dateRange.to ? dayKeyFromPickerDate(dateRange.to) : fromKey };
  }, [dateRange]);

  const { sales, meta } = useSalesInRange(range, canView);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (q && !`${s.id} ${customerOf(s)}`.toLowerCase().includes(q)) return false;
      if (statusFilter === "Cancelado") return s.status === "Cancelado";
      if (statusFilter === "Completado") return s.status !== "Cancelado";
      if (statusFilter === "credito") return saleCreditState(s).pending > 0;
      return true;
    });
  }, [sales, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const kpis = useMemo(() => {
    const k = salesKpis(filtered, costs);
    return canViewCosts ? k : { ...k, profit: 0 };
  }, [filtered, costs, canViewCosts]);

  const openCancel = useCallback((sale: SaleReceipt) => {
    setCancelTarget(sale);
    setCancelOpen(true);
  }, []);

  const handleCancel = async (reason: string) => {
    const sale = cancelTarget;
    if (!sale) return;
    if (!permissions.has("pos:delete_sale")) {
      toast({ title: "Sin permiso", description: "No puedes cancelar ventas.", variant: "destructive" });
      return;
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      return;
    }
    // D25: el Asesor cancela solo las de hoy; una de otro día, el Superadministrador (también lo exige firestore.rules).
    const allowPastDays = permissions.has("pos:delete_sale") && permissions.has("finances:delete_entries") && isSuperAdminRole(currentUser.role);
    if (!allowPastDays && !isSameMxDay(sale.saleDate)) {
      toast({ title: "Sin permiso", description: "Solo puedes cancelar las ventas de hoy.", variant: "destructive" });
      return;
    }
    let result: Awaited<ReturnType<typeof saleService.cancelSale>>;
    try {
      result = await saleService.cancelSale(sale.id, { reason, actor: { id: currentUser.id, name: currentUser.name }, allowPastDays });
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      throw new Error(posErrorMessage(e, "No se pudo cancelar la venta. Revisa tu conexión e inténtalo de nuevo."), { cause: e });
    }
    if (result.alreadyCancelled) {
      toast({ title: "La venta ya estaba cancelada", description: `#${saleFolio(sale.id)}` });
      return;
    }
    const reversals = result.reversals === 0
      ? "Sin movimientos de caja que revertir."
      : `${result.reversals} contra-asiento${result.reversals === 1 ? "" : "s"} de caja con fecha de hoy.`;
    toast({ title: "Venta cancelada", description: `#${saleFolio(sale.id)}: ${reversals}` });
    const missing = result.stockNotRestored.length;
    if (missing) {
      toast({
        title: "Revisa el inventario",
        description: missing === 1
          ? "Un artículo de la venta ya no existe en el inventario y no recibió su stock de regreso."
          : `${missing} artículos de la venta ya no existen en el inventario y no recibieron su stock de regreso.`,
        variant: "destructive",
      });
    }
  };

  const handleCopy = useCallback(async () => {
    if (!ticketRef.current || !ticketSale || ticketSale.status === "Cancelado") return;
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
  }, [ticketSale, toast]);

  const handleShare = useCallback(async () => {
    if (!ticketRef.current || !ticketSale || ticketSale.status === "Cancelado") return;
    try {
      const blob = await ticketImage(ticketRef.current);
      if (!blob) throw new Error("No se generó la imagen del ticket.");
      const file = new File([blob], `ticket_${ticketSale.id}.png`, { type: "image/png" });
      if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Ticket de Venta" });
      } else {
        const text = `Hola ${customerOf(ticketSale)}, aquí tu ticket de compra.\nFolio: ${ticketSale.id}\nTotal: ${formatCurrency(ticketSale.totalAmount)}\n¡Gracias!`;
        window.open(waShareUrl(text), "_blank", "noopener");
      }
    } catch (e) {
      if (!isAbort(e)) {
        console.error(e);
        toast({ title: "Error al compartir", variant: "destructive" });
      }
    }
  }, [ticketSale, toast]);

  const kpiCards = [
    { label: "Ventas (sin canceladas)", value: kpis.count.toString() },
    { label: "Total del período", value: formatCurrency(kpis.total), color: "text-success" },
    { label: "Ticket promedio", value: formatCurrency(kpis.avg) },
    ...(canViewCosts ? [{ label: "Utilidad (sin IVA)", value: formatCurrency(kpis.profit), color: kpis.profit < 0 ? "text-destructive" : "text-foreground" }] : []),
  ];

  const loading = !meta.loaded;
  const cancelFolio = cancelTarget ? saleFolio(cancelTarget.id) : "";

  return (
    <>
      <div className="space-y-4">
        {/* KPIs */}
        <div className={cn("grid grid-cols-2 gap-3", canViewCosts ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
          {kpiCards.map(({ label, value, color }) => (
            <Card key={label} className="shadow-xs">
              <CardContent className="p-4">
                <p className="type-eyebrow">{label}</p>
                {loading ? <Skeleton className="mt-2 h-7 w-24" /> : <p className={cn("type-figure mt-2 text-2xl text-foreground", color)}>{value}</p>}
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3 flex-wrap items-start sm:items-center justify-between">
          <div className="relative w-full flex-1 sm:w-auto sm:min-w-[200px]">
            <Input
              placeholder="Buscar folio, cliente…"
              aria-label="Buscar por folio o cliente"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              leftIcon={<Search className="h-4 w-4 text-subtle-foreground" aria-hidden />}
            />
          </div>
          <div className="flex gap-2 flex-wrap items-center">
            {STATUS_FILTERS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={statusFilter === value}
                onClick={() => { setStatusFilter(value); setPage(1); }}
                className={cn(
                  "min-h-control px-3 py-1 rounded-full text-xs font-semibold border transition-all md:min-h-0",
                  statusFilter === value ? "bg-foreground text-background border-foreground" : "bg-card text-muted-foreground border-border hover:border-foreground"
                )}
              >
                {label}
              </button>
            ))}
            <DatePickerWithRange date={dateRange} onDateChange={(d) => { setDateRange(d); setPage(1); }} />
          </div>
          {canCreate && (
            <Button asChild className="w-full sm:w-auto">
              <Link href="/punto-de-venta/nueva-venta">Nueva venta</Link>
            </Button>
          )}
        </div>

        {meta.error && (
          <p role="alert" className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            No se pudieron leer todas las ventas del período; la lista puede estar incompleta. Recarga la página para reintentar.
          </p>
        )}

        {/* Table */}
        <div className="hidden md:block">
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Folio</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Ítems</TableHead>
                      <TableHead className="text-center">Estado</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead><span className="sr-only">Acciones</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      Array.from({ length: 5 }, (_, i) => (
                        <TableRow key={`skeleton-${i}`}>
                          <TableCell colSpan={7}><Skeleton className="h-6 w-full" /></TableCell>
                        </TableRow>
                      ))
                    ) : paged.length > 0 ? paged.map((sale) => (
                      <TableRow key={sale.id} className={cn("hover:bg-muted/40", sale.status === "Cancelado" && "opacity-70")}>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{saleDateLabel(sale)}</TableCell>
                        <TableCell className="tabular-nums text-xs">{saleFolio(sale.id)}</TableCell>
                        <TableCell className="text-sm">{customerOf(sale)}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{sale.items?.length ?? 0} ítems</TableCell>
                        <TableCell className="text-center"><SaleBadges sale={sale} /></TableCell>
                        <TableCell className={cn("text-right font-bold", sale.status === "Cancelado" && "line-through")}>
                          {formatCurrency(sale.totalAmount)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            <CancelSaleAction sale={sale} canCancel={canCancel} canCancelPastDays={canCancelPastDays} onCancel={openCancel} />
                            <Button variant="ghost" size="icon" className="size-control md:size-8" onClick={() => setTicketSale(sale)} aria-label={`Ver ticket de la venta ${saleFolio(sale.id)}`}>
                              <Eye className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )) : (
                      <TableRow>
                        <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                          <Receipt className="mx-auto h-8 w-8 mb-2 opacity-20" />
                          No hay ventas en este período.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Cards — mobile */}
        <div className="grid gap-3 md:hidden">
          {loading && Array.from({ length: 3 }, (_, i) => <Skeleton key={`skeleton-m-${i}`} className="h-24 w-full rounded-xl" />)}
          {!loading && paged.map((sale) => (
            <Card key={sale.id} className={cn(sale.status === "Cancelado" && "opacity-70")}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm">#{saleFolio(sale.id)}</p>
                    <p className="truncate text-xs text-muted-foreground">{customerOf(sale)}</p>
                    <p className="text-[11px] text-muted-foreground">{saleDateLabel(sale)}</p>
                  </div>
                  <p className={cn("shrink-0 text-right font-black text-base tabular-nums", sale.status === "Cancelado" && "line-through")}>{formatCurrency(sale.totalAmount)}</p>
                </div>
                <SaleBadges sale={sale} className="justify-start" />
                <div className="flex items-center justify-end gap-2">
                  <CancelSaleAction sale={sale} canCancel={canCancel} canCancelPastDays={canCancelPastDays} onCancel={openCancel} />
                  <Button variant="outline" size="sm" className="h-control gap-1 text-xs md:h-8" onClick={() => setTicketSale(sale)}>
                    <Eye className="h-3.5 w-3.5" /> Ver ticket
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
          {!loading && paged.length === 0 && (
            <div className="text-center text-muted-foreground py-12">Sin ventas en este período.</div>
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2">
            <Button variant="outline" size="icon" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} aria-label="Página anterior"><ChevronLeft className="h-4 w-4" /></Button>
            <span className="text-sm text-muted-foreground">Página {currentPage} de {totalPages}</span>
            <Button variant="outline" size="icon" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)} aria-label="Página siguiente"><ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
      </div>

      <ReasonDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={`Cancelar la venta #${cancelFolio}`}
        description={
          <>
            <p>Los productos regresan al inventario.</p>
            <p>Los cobros y abonos no se borran: se registra hoy un contra-asiento por cada uno.</p>
            <p>Si la venta tiene un CFDI vigente no se puede cancelar: primero cancélalo en Facturación.</p>
          </>
        }
        confirmLabel="Cancelar venta"
        onConfirm={handleCancel}
      />

      {/* Ticket preview */}
      {ticketSale && (
        <UnifiedPreviewDialog
          open
          onOpenChange={(v) => { if (!v) setTicketSale(null); }}
          title={`Ticket Venta #${saleFolio(ticketSale.id)}`}
          sale={ticketSale}
          footerContent={ticketSale.status === "Cancelado" ? (
            <p className="w-full text-right text-sm text-muted-foreground">Venta cancelada: el ticket no se copia ni se comparte.</p>
          ) : (
            <div className="flex w-full justify-end gap-2">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="icon" className="h-11 w-11" onClick={handleCopy} aria-label="Copiar imagen del ticket">
                      <Copy className="h-5 w-5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent><p>Copiar imagen</p></TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="icon" className="h-11 w-11" onClick={handleShare} aria-label="Compartir ticket">
                      <Share2 className="h-5 w-5 text-success" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent><p>Compartir / WhatsApp</p></TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          )}
        >
          <TicketContent ref={ticketRef} sale={ticketSale} />
        </UnifiedPreviewDialog>
      )}
    </>
  );
}
