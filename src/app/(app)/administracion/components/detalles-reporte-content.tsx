// src/app/(app)/administracion/components/detalles-reporte-content.tsx
"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { StatCard, signTone } from "@/components/finance/figures";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DatePickerWithRange } from "@/components/ui/date-picker-with-range";
import { Separator } from "@/components/ui/separator";
import { formatCurrency, cn } from "@/lib/utils";
import { formatMx } from "@/lib/date-mx";
import { toNumber } from "@/lib/money";
import { purchaseAmounts, retainedDepositMetrics, saleMetrics, serviceMetrics, type CostLookup, type DocMetrics } from "@/lib/finance-metrics";
import { isDepositCashTx, isDepositRefundCashTx, movementTotals, type DepositCashSummary, type MovementRow } from "@/lib/finance-reports";
import type { LiveMeta } from "@/lib/services/finance.service";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import {
  Search, Car, ShoppingBag, ArrowDownCircle, ArrowUpCircle, Package, FileText, Wrench, CreditCard, ExternalLink, StickyNote,
  MoreHorizontal, Undo2, HandCoins,
} from "lucide-react";
import { canRunAction, linkedDocumentHref, movementActionFor, runMovementAction, type MovementAction } from "../lib/movement-actions";
import { ReasonDialog } from "./dialogs/reason-dialog";
import { DataStatus } from "./data-status";
import { displayServiceFolio } from "@/lib/service-folio";

export interface PickerRange {
  from: Date | undefined;
  to?: Date | undefined;
}

type Loose = Record<string, unknown>;
const asList = (v: unknown): Loose[] => (Array.isArray(v) ? (v as Loose[]) : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const firstPositive = (...values: unknown[]): number => {
  for (const v of values) {
    const n = toNumber(v);
    if (n > 0) return n;
  }
  return 0;
};

// ── Detalle ──────────────────────────────────────────────────────────────────

function DetailField({ label, value, valueClass }: { label: string; value: React.ReactNode; valueClass?: string }) {
  return (
    <div className="flex justify-between items-start gap-4 py-2">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide shrink-0">{label}</span>
      <span className={cn("text-sm font-semibold text-right", valueClass)}>{value}</span>
    </div>
  );
}

function NotesBlock({ notes }: { notes?: string }) {
  if (!notes) return null;
  return (
    <>
      <Separator />
      <div className="flex gap-2 bg-muted/40 rounded-lg p-3">
        <StickyNote className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
        <p className="text-sm text-muted-foreground">{notes}</p>
      </div>
    </>
  );
}

function ProfitBlock({ m, totalLabel, costLabel }: { m: DocMetrics; totalLabel: string; costLabel: string }) {
  return (
    <div className="divide-y">
      <DetailField label={totalLabel} value={formatCurrency(m.revenue)} valueClass="type-figure text-lg text-success" />
      <DetailField label="IVA trasladado (16%)" value={`-${formatCurrency(m.iva)}`} valueClass="text-muted-foreground" />
      {m.cost > 0 && <DetailField label={costLabel} value={`-${formatCurrency(m.cost)}`} valueClass="text-destructive" />}
      {m.commission > 0 && <DetailField label="Comisión de tarjeta" value={`-${formatCurrency(m.commission)}`} valueClass="text-destructive" />}
      <DetailField
        label="Utilidad (sin IVA)"
        value={formatCurrency(m.profit)}
        valueClass={cn("type-figure text-lg", m.profit >= 0 ? "text-foreground" : "text-destructive")}
      />
    </div>
  );
}

function ServicioDetail({ row, costs }: { row: MovementRow; costs: CostLookup }) {
  const s = row.raw;
  const m = serviceMetrics(s, costs);
  const supplyUnit = (su: Loose) => firstPositive(su.unitCost, su.unitPrice) || (costs.get(text(su.supplyId)) ?? 0);

  return (
    <div className="space-y-4">
      <div className="divide-y">
        <DetailField label="Folio" value={`#${displayServiceFolio({ ...s, id: row.id })}`} />
        <DetailField label="Vehículo" value={text(s.vehiclePlate) || text(s.vehicleIdentifier) || "—"} />
        {text(s.technicianName) && <DetailField label="Técnico" value={text(s.technicianName)} />}
        {text(s.serviceAdvisorName) && <DetailField label="Asesor" value={text(s.serviceAdvisorName)} />}
        <DetailField label="Entregada" value={formatMx(row.date, "dd 'de' MMMM yyyy, HH:mm")} />
      </div>

      {asList(s.serviceItems).length > 0 && (
        <>
          <Separator />
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
              <Wrench className="h-3.5 w-3.5" /> Trabajos realizados
            </p>
            <div className="space-y-2">
              {asList(s.serviceItems).map((si, i) => {
                const supplies = asList(si.suppliesUsed);
                const price = toNumber(si.sellingPrice ?? si.price);
                const cost = supplies.reduce((acc, su) => acc + supplyUnit(su) * toNumber(su.quantity), 0);
                return (
                  <div key={i} className="bg-muted/40 rounded-lg p-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="text-sm font-semibold">{text(si.itemName) || text(si.name) || `Trabajo ${i + 1}`}</p>
                        {text(si.serviceType) && <p className="text-xs text-muted-foreground">{text(si.serviceType)}</p>}
                      </div>
                      <span className="text-sm font-bold">{formatCurrency(price)}</span>
                    </div>
                    {supplies.length > 0 && (
                      <div className="mt-2 space-y-0.5">
                        {supplies.map((su, j) => (
                          <div key={j} className="flex justify-between text-xs text-muted-foreground">
                            <span>• {text(su.name) || text(su.supplyName) || "Insumo"} ×{toNumber(su.quantity)}</span>
                            <span className="tabular-nums">-{formatCurrency(supplyUnit(su) * toNumber(su.quantity))}</span>
                          </div>
                        ))}
                        <div className="flex justify-between text-xs font-medium pt-1 border-t border-dashed">
                          <span className="text-muted-foreground">Costo insumos</span>
                          <span className="tabular-nums text-destructive">-{formatCurrency(cost)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      <PaymentsBlock payments={asList(s.payments)} />
      <Separator />
      <ProfitBlock m={m} totalLabel="Total cobrado (con IVA)" costLabel="Costo de insumos" />
      <NotesBlock notes={row.notes} />

      <Link
        href={`/servicios/${row.id}`}
        className="flex min-h-control w-full items-center justify-center gap-2 rounded-md border border-border-strong text-sm font-semibold transition-colors hover:bg-muted"
      >
        <ExternalLink className="h-4 w-4" /> Abrir orden completa
      </Link>
    </div>
  );
}

/** D31: anticipo que el taller retuvo al cancelar una orden con la pintura ya pedida; la orden no se hizo. */
function RetainedDepositDetail({ row }: { row: MovementRow }) {
  const s = row.raw;
  const m = retainedDepositMetrics(s);
  return (
    <div className="space-y-4">
      <div className="divide-y">
        <DetailField label="Folio" value={`#${displayServiceFolio({ ...s, id: row.id })}`} />
        <DetailField label="Vehículo" value={text(s.vehiclePlate) || text(s.vehicleIdentifier) || "—"} />
        <DetailField label="Cancelada" value={formatMx(row.date, "dd 'de' MMMM yyyy, HH:mm")} />
        {text(s.cancelledByName) && <DetailField label="Canceló" value={text(s.cancelledByName)} />}
      </div>
      <p className="text-xs text-muted-foreground bg-muted/40 rounded-lg p-3">
        La orden se canceló con la pintura ya pedida: el anticipo no se devolvió y cuenta como ingreso del taller el día de la
        cancelación. El cobro del anticipo entró a caja el día que se pagó.
      </p>
      <Separator />
      <ProfitBlock m={m} totalLabel="Anticipo retenido (con IVA)" costLabel="Costo" />
      <NotesBlock notes={row.notes} />
      <Link
        href={`/servicios/${row.id}`}
        className="flex min-h-control w-full items-center justify-center gap-2 rounded-md border border-border-strong text-sm font-semibold transition-colors hover:bg-muted"
      >
        <ExternalLink className="h-4 w-4" /> Abrir orden completa
      </Link>
    </div>
  );
}

function PaymentsBlock({ payments }: { payments: Loose[] }) {
  if (payments.length === 0) return null;
  return (
    <>
      <Separator />
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
          <CreditCard className="h-3.5 w-3.5" /> Pagos
        </p>
        <div className="divide-y">
          {payments.map((p, i) => (
            <div key={i} className="flex justify-between py-1.5 text-sm">
              <span className="text-muted-foreground">{text(p.method) || "—"}</span>
              <span className="font-semibold">{formatCurrency(toNumber(p.amount))}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function VentaDetail({ row, costs }: { row: MovementRow; costs: CostLookup }) {
  const s = row.raw;
  const m = saleMetrics(s, costs);
  const items = asList(s.items);

  return (
    <div className="space-y-4">
      <div className="divide-y">
        <DetailField label="Folio" value={`#${row.id.slice(-8)}`} />
        <DetailField label="Cliente" value={text(s.customerName) || "Cliente Mostrador"} />
        <DetailField label="Fecha" value={formatMx(row.date, "dd 'de' MMMM yyyy, HH:mm")} />
        {text(s.registeredByName) && <DetailField label="Registrado por" value={text(s.registeredByName)} />}
      </div>

      {items.length > 0 && (
        <>
          <Separator />
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
              <ShoppingBag className="h-3.5 w-3.5" /> Artículos
            </p>
            <div className="space-y-1.5">
              {items.map((it, i) => (
                <div key={i} className="bg-muted/40 rounded-lg p-2.5 flex justify-between items-start">
                  <div>
                    <p className="text-sm font-semibold">{text(it.itemName) || "Artículo"}</p>
                    <p className="text-xs text-muted-foreground">Cant. {toNumber(it.quantity) || 1}{it.isService ? " · Servicio" : ""}</p>
                  </div>
                  <span className="text-sm font-bold">{formatCurrency(toNumber(it.total ?? it.totalPrice))}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <PaymentsBlock payments={asList(s.payments)} />
      <Separator />
      <ProfitBlock m={m} totalLabel="Total venta (con IVA)" costLabel="Costo de productos" />
      <NotesBlock notes={row.notes} />
    </div>
  );
}

function CajaDetail({ row }: { row: MovementRow }) {
  const t = row.raw;
  return (
    <div className="space-y-4">
      <div className="divide-y">
        <DetailField label="Tipo" value={depositLabel(row) ?? (row.isReversal ? `${row.kind} (reversa)` : row.kind)} />
        <DetailField label="Fecha" value={formatMx(row.date, "dd 'de' MMMM yyyy, HH:mm")} />
        <DetailField label="Concepto" value={row.description} />
        {text(t.userName) && <DetailField label="Registrado por" value={text(t.userName)} />}
        {text(t.paymentMethod) && <DetailField label="Método" value={text(t.paymentMethod)} />}
        {text(t.reason) && <DetailField label="Motivo" value={text(t.reason)} />}
        <DetailField
          label="Monto"
          value={`${row.isIncome ? "+" : "-"}${formatCurrency(row.amount)}`}
          valueClass={cn("type-figure text-xl", row.isIncome ? "text-success" : "text-destructive")}
        />
      </div>
      {!row.counts && (
        <p className="text-xs text-muted-foreground bg-muted/40 rounded-lg p-3">
          {depositLabel(row) === "Devolución de anticipo"
            ? "Devolución del anticipo al cancelar sin la pintura pedida: el anticipo nunca contó como ingreso y su devolución tampoco resta aquí."
            : depositLabel(row)
              ? "Anticipo de una orden de carrocería: entró a caja el día del cobro y cuenta como ingreso cuando la orden se entrega; aquí no suma otra vez."
              : "Este movimiento es el cobro o pago de una orden, venta o compra: el importe ya cuenta en ese documento y aquí no suma otra vez."}
        </p>
      )}
      <NotesBlock notes={row.notes} />
    </div>
  );
}

function CompraDetail({ row }: { row: MovementRow }) {
  const p = row.raw;
  const { total, taxes, net } = purchaseAmounts(p);
  return (
    <div className="space-y-4">
      <div className="divide-y">
        {text(p.supplierName) && <DetailField label="Proveedor" value={text(p.supplierName)} />}
        {text(p.invoiceId) && <DetailField label="Factura #" value={text(p.invoiceId)} />}
        <DetailField label="Fecha" value={formatMx(row.date, "dd 'de' MMMM yyyy, HH:mm")} />
        {text(p.paymentMethod) && <DetailField label="Método de pago" value={text(p.paymentMethod)} />}
        <DetailField label="Total" value={formatCurrency(total)} valueClass="type-figure text-xl text-destructive" />
        {taxes > 0 && <DetailField label="IVA acreditable" value={formatCurrency(taxes)} valueClass="text-muted-foreground" />}
        {taxes > 0 && <DetailField label="Costo sin IVA" value={formatCurrency(net)} />}
      </div>
      <NotesBlock notes={row.notes} />
    </div>
  );
}

const TYPE_ICONS: Record<MovementRow["kind"], React.ElementType> = {
  Servicio: Car,
  Venta: ShoppingBag,
  Entrada: ArrowDownCircle,
  Salida: ArrowUpCircle,
  Compra: Package,
};

const TYPE_BADGE: Record<MovementRow["kind"], BadgeProps["variant"]> = {
  Servicio: "blue",
  Venta: "lightPurple",
  Entrada: "success",
  Salida: "lightRed",
  Compra: "lightGray",
};

const TYPE_TITLE: Record<MovementRow["kind"], string> = {
  Servicio: "Detalle de servicio",
  Venta: "Detalle de venta PDV",
  Entrada: "Entrada de caja",
  Salida: "Salida de caja",
  Compra: "Detalle de compra",
};

/** Rótulo del anticipo (D30–D31) en un movimiento de caja ligado; null en los demás. */
function depositLabel(row: MovementRow): string | null {
  if (row.origin !== "service") return null;
  if (isDepositRefundCashTx(row.raw)) return "Devolución de anticipo";
  if (!row.isReversal && isDepositCashTx(row.raw)) return "Anticipo";
  return null;
}

export interface DepositsInPeriod extends DepositCashSummary {
  /** Anticipos retenidos al cancelar con la pintura pedida (D31): ya suman en Ingresos. */
  retained: number;
  retainedCount: number;
}

function DepositsStrip({ deposits }: { deposits: DepositsInPeriod }) {
  if (deposits.collectedCount + deposits.refundedCount + deposits.retainedCount === 0) return null;
  const items = [
    {
      label: "Anticipos cobrados",
      value: deposits.collected,
      count: deposits.collectedCount,
      note: "Entraron a caja el día del cobro; cuentan como ingreso al entregar la orden.",
    },
    {
      label: "Anticipos devueltos",
      value: deposits.refunded,
      count: deposits.refundedCount,
      note: "Contra-asiento al cancelar sin la pintura pedida.",
    },
    {
      label: "Anticipos retenidos",
      value: deposits.retained,
      count: deposits.retainedCount,
      note: "Cancelaciones con la pintura pedida: ya suman en Ingresos.",
    },
  ];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <HandCoins className="h-5 w-5 text-subtle-foreground" aria-hidden /> Anticipos del periodo
        </CardTitle>
        <CardDescription>El 50 % que se cobra antes del ingreso. Se muestran aparte y no suman otra vez.</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {items.map((it) => (
          <div key={it.label} className="rounded-md border bg-background p-3">
            <p className="type-eyebrow">{it.label} · {it.count}</p>
            <p className="type-figure mt-1 text-xl">{formatCurrency(it.value)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{it.note}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

// ── Tabla ────────────────────────────────────────────────────────────────────

interface Props {
  rows: MovementRow[];
  meta: LiveMeta;
  dateRange: PickerRange | undefined;
  onDateRangeChange: (range: PickerRange | undefined) => void;
  costs: CostLookup;
  deposits?: DepositsInPeriod;
}

export function DetallesReporteContent({ rows, meta, dateRange, onDateRangeChange, costs, deposits }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const { currentUser } = useAuthContext();
  const permissions = usePermissions();

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"todos" | MovementRow["kind"]>("todos");
  const [showLinked, setShowLinked] = useState(false);
  const [selectedRow, setSelectedRow] = useState<MovementRow | null>(null);
  const [pending, setPending] = useState<{ row: MovementRow; action: MovementAction } | null>(null);

  const reversedIds = useMemo(() => new Set(rows.flatMap((r) => (r.reversalOf ? [r.reversalOf] : []))), [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (!showLinked && !r.counts) return false;
      if (typeFilter !== "todos" && r.kind !== typeFilter) return false;
      if (!q) return true;
      const haystack = [r.description, r.notes, text(r.raw.concept), text(r.raw.reason), text(r.raw.paymentMethod)].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, search, typeFilter, showLinked]);

  const totals = useMemo(() => movementTotals(filtered), [filtered]);
  const hiddenLinked = useMemo(() => rows.filter((r) => !r.counts).length, [rows]);

  const handleAction = async (reason: string) => {
    if (!pending) return;
    if (!currentUser) throw new Error("No hay sesión activa.");
    await runMovementAction(pending.row, pending.action, reason, currentUser, permissions);
    toast({ title: "Listo", description: `${pending.action.label}: ${pending.row.description}` });
  };

  const ModalIcon = selectedRow ? TYPE_ICONS[selectedRow.kind] : FileText;

  return (
    <div className="space-y-6">
      <DataStatus meta={meta} what="los movimientos del periodo" />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Ingresos · con IVA" tone="success" loading={!meta.loaded} value={formatCurrency(totals.income)} caption="Órdenes entregadas, anticipos retenidos, ventas y entradas" />
        <StatCard label="Egresos" tone="destructive" loading={!meta.loaded} value={formatCurrency(totals.expense)} caption="Compras, comisiones y salidas" />
        <StatCard label="Neto" tone={signTone(totals.net)} loading={!meta.loaded} value={formatCurrency(totals.net)} caption="Ingresos menos egresos" />
        <StatCard
          label="Utilidad · sin IVA"
          tone={totals.profit < 0 ? "destructive" : "default"}
          loading={!meta.loaded}
          value={formatCurrency(totals.profit)}
          caption="Órdenes y ventas: ingreso sin IVA menos costo y comisión."
        />
      </div>

      {deposits ? <DepositsStrip deposits={deposits} /> : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg">Movimientos</CardTitle>
          <CardDescription>
            {filtered.length} registro(s) · Clic en cualquier fila para ver el detalle. Cada peso cuenta una vez: en su orden, venta o compra.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-3 items-center">
            <DatePickerWithRange date={dateRange} onDateChange={onDateRangeChange} />
            <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as typeof typeFilter)}>
              <SelectTrigger className="w-40" aria-label="Tipo de movimiento"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="Servicio">Servicios</SelectItem>
                <SelectItem value="Venta">Ventas PDV</SelectItem>
                <SelectItem value="Entrada">Entradas</SelectItem>
                <SelectItem value="Salida">Salidas</SelectItem>
                <SelectItem value="Compra">Compras</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative flex-1 min-w-[160px]">
              <Input placeholder="Buscar por concepto, notas o método…" aria-label="Buscar movimientos" leftIcon={<Search className="h-4 w-4 text-subtle-foreground" aria-hidden />} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="show-linked" checked={showLinked} onCheckedChange={(v) => setShowLinked(v === true)} />
              <Label htmlFor="show-linked" className="cursor-pointer text-xs font-normal text-muted-foreground">
                Ver cobros y pagos ligados (no suman){hiddenLinked > 0 ? ` · ${hiddenLinked}` : ""}
              </Label>
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="hidden w-[100px] sm:table-cell">Fecha</TableHead>
                  <TableHead className="hidden w-[90px] sm:table-cell">Tipo</TableHead>
                  <TableHead>Descripción</TableHead>
                  <TableHead className="hidden text-right w-[110px] md:table-cell">Costo</TableHead>
                  <TableHead className="hidden text-right w-[130px] md:table-cell">Utilidad (sin IVA)</TableHead>
                  <TableHead className="text-right w-[120px]">Monto</TableHead>
                  <TableHead className="w-[44px]"><span className="sr-only">Acciones</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                      {meta.loaded ? "Sin registros para el periodo seleccionado." : "Cargando…"}
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((row) => {
                    const action = movementActionFor(row);
                    const allowed = action && canRunAction(action, permissions) && !reversedIds.has(row.id);
                    const origin = row.kind === "Entrada" || row.kind === "Salida" ? linkedDocumentHref(row) : null;
                    return (
                      <TableRow
                        key={row.key}
                        onClick={() => setSelectedRow(row)}
                        className={cn("group cursor-pointer", !row.counts && "text-muted-foreground")}
                      >
                        <TableCell className="hidden text-xs text-muted-foreground whitespace-nowrap tabular-nums py-3 sm:table-cell">
                          {formatMx(row.date, "dd MMM")}
                          <br />
                          <span className="text-[10px]">{formatMx(row.date, "HH:mm")}</span>
                        </TableCell>
                        <TableCell className="hidden py-3 sm:table-cell">
                          <div className="flex flex-col items-start gap-1">
                            <Badge variant={TYPE_BADGE[row.kind]} className="whitespace-nowrap px-2 text-[11px]">{row.kind}</Badge>
                            {row.retainedDeposit && <Badge variant="waiting" className="whitespace-nowrap px-2 text-[11px]">Anticipo retenido</Badge>}
                            {depositLabel(row) && <Badge variant="blue" className="whitespace-nowrap px-2 text-[11px]">{depositLabel(row)}</Badge>}
                            {row.isReversal && !depositLabel(row) && <span className="text-[11px] font-semibold text-warning">Reversa</span>}
                            {reversedIds.has(row.id) && <span className="text-[11px] font-semibold text-subtle-foreground">Revertido</span>}
                            {!row.counts && <span className="text-[11px] text-subtle-foreground">No suma</span>}
                          </div>
                        </TableCell>
                        <TableCell className="py-3">
                          <p className="text-sm font-medium leading-snug text-foreground group-hover:underline">{row.description}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums sm:hidden">
                            {formatMx(row.date, "dd MMM HH:mm")} · {row.kind}
                            {row.retainedDeposit ? " · Anticipo retenido" : ""}
                            {depositLabel(row) ? ` · ${depositLabel(row)}` : ""}
                            {row.isReversal && !depositLabel(row) ? " · Reversa" : ""}
                            {reversedIds.has(row.id) ? " · Revertido" : ""}
                            {!row.counts ? " · No suma" : ""}
                          </p>
                          {row.notes && <p className="text-xs text-muted-foreground mt-0.5 leading-snug line-clamp-1">{row.notes}</p>}
                        </TableCell>
                        <TableCell className="hidden text-right py-3 md:table-cell">
                          {row.profit !== null && row.cost > 0 ? (
                            <span className="text-sm tabular-nums text-muted-foreground">{formatCurrency(row.cost)}</span>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="hidden text-right py-3 md:table-cell">
                          {row.profit !== null ? (
                            <span className={cn("text-sm font-semibold tabular-nums", row.profit >= 0 ? "text-foreground" : "text-destructive")}>
                              {formatCurrency(row.profit)}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className={cn("text-right font-semibold text-sm py-3 tabular-nums whitespace-nowrap", row.isIncome ? "text-success" : "text-destructive")}>
                          {row.isIncome ? "+" : "-"}
                          {formatCurrency(row.amount)}
                        </TableCell>
                        <TableCell className="py-3 pr-2" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Acciones del movimiento">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              <DropdownMenuItem onClick={() => setSelectedRow(row)}>
                                <FileText className="h-3.5 w-3.5 mr-2" /> Ver detalle
                              </DropdownMenuItem>
                              {row.kind === "Servicio" && (
                                <DropdownMenuItem onClick={() => router.push(`/servicios/${row.id}`)}>
                                  <ExternalLink className="h-3.5 w-3.5 mr-2" /> Abrir orden
                                </DropdownMenuItem>
                              )}
                              {row.kind === "Compra" && (
                                <DropdownMenuItem onClick={() => router.push("/punto-de-venta?tab=compras")}>
                                  <ExternalLink className="h-3.5 w-3.5 mr-2" /> Ver compras
                                </DropdownMenuItem>
                              )}
                              {origin && (
                                <DropdownMenuItem onClick={() => router.push(origin)}>
                                  <ExternalLink className="h-3.5 w-3.5 mr-2" /> Ver origen
                                </DropdownMenuItem>
                              )}
                              {allowed && action && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className="text-destructive focus:bg-destructive-soft focus:text-destructive"
                                    onClick={() => setPending({ row, action })}
                                  >
                                    <Undo2 className="h-3.5 w-3.5 mr-2" /> {action.label}
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!selectedRow} onOpenChange={(open) => { if (!open) setSelectedRow(null); }}>
        <DialogContent className="sm:max-w-md p-0 overflow-hidden max-h-[90vh] flex flex-col">
          {selectedRow && (
            <>
              <div className="flex items-center gap-4 border-b px-6 py-5">
                <div className="rounded-md bg-secondary p-2.5">
                  <ModalIcon className="h-6 w-6" aria-hidden />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold leading-tight">
                    {selectedRow.retainedDeposit ? "Anticipo retenido" : depositLabel(selectedRow) ?? TYPE_TITLE[selectedRow.kind]}
                  </DialogTitle>
                  <p className="mt-0.5 text-xs text-muted-foreground first-letter:uppercase">{formatMx(selectedRow.date, "EEEE dd 'de' MMMM, yyyy")}</p>
                </div>
              </div>
              <div className="overflow-y-auto flex-1 px-6 py-4">
                {selectedRow.kind === "Servicio" &&
                  (selectedRow.retainedDeposit ? <RetainedDepositDetail row={selectedRow} /> : <ServicioDetail row={selectedRow} costs={costs} />)}
                {selectedRow.kind === "Venta" && <VentaDetail row={selectedRow} costs={costs} />}
                {(selectedRow.kind === "Entrada" || selectedRow.kind === "Salida") && <CajaDetail row={selectedRow} />}
                {selectedRow.kind === "Compra" && <CompraDetail row={selectedRow} />}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ReasonDialog
        open={!!pending}
        onOpenChange={(open) => { if (!open) setPending(null); }}
        title={pending?.action.title ?? ""}
        description={
          pending ? (
            <>
              <p>{pending.action.description}</p>
              <p className="mt-2 font-semibold text-foreground">{pending.row.description} · {formatCurrency(pending.row.amount)}</p>
            </>
          ) : null
        }
        confirmLabel={pending?.action.confirm ?? "Confirmar"}
        onConfirm={handleAction}
      />
    </div>
  );
}
