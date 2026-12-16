// src/app/(app)/punto-de-venta/components/purchases-tab.tsx
"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle, Ban, ChevronLeft, ChevronRight, Eye, HandCoins, MoreHorizontal, Pencil, PlusCircle, Search, ShoppingCart,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DatePickerWithRange } from "@/components/ui/date-picker-with-range";
import { ReasonDialog } from "@/app/(app)/administracion/components/dialogs/reason-dialog";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { purchaseService, type RegisterPurchaseInput } from "@/lib/services";
import { isCountedPurchase, purchaseAmounts } from "@/lib/finance-metrics";
import {
  PURCHASE_PAYMENT_METHODS, dueDayKey, isCreditPurchaseMethod, payableState, totalPayablePending, type PayableState,
} from "@/lib/pos/purchase-math";
import { PosError, posErrorMessage } from "@/lib/pos/errors";
import { dayKeyFromPickerDate, formatDayKey, formatMx, mxDayKey, mxMonthKey, parseAnyDate, pickerDateFromDayKey } from "@/lib/date-mx";
import { round2 } from "@/lib/money";
import { cn, formatCurrency } from "@/lib/utils";
import type { Supplier } from "@/types";
import {
  useOpenPayables, usePurchasesInRange,
  type PosCategory, type PosInventoryItem, type PosPayableAccount, type PosPurchase,
} from "../hooks/use-pos-data";
import { RegisterPurchaseDialog } from "./register-purchase-dialog";
import { PayablePaymentDialog } from "./dialogs/payable-payment-dialog";
import { PurchaseDetailDialog } from "./dialogs/purchase-detail-dialog";
import { PurchaseMetaDialog } from "./dialogs/purchase-meta-dialog";

const PAGE_SIZE = 25;

type PickerRange = { from: Date | undefined; to?: Date | undefined };

const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Las compras viejas guardaban la tarjeta con meses («Tarjeta 3 MSI»): cuentan como «Tarjeta».
const matchesMethod = (method: string | undefined, filter: string) =>
  method === filter || (filter === "Tarjeta" && (method ?? "").startsWith("Tarjeta"));

const formatDay = (key: string | null) => (key ? formatDayKey(key, "dd/MM/yyyy") : "—");

// ── Piezas de la tabla ───────────────────────────────────────────────────────
function MethodBadge({ method }: { method: string | undefined }) {
  const m = method ?? "";
  const card = m.startsWith("Tarjeta");
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
        m === "Efectivo" && "bg-emerald-100 text-emerald-800",
        card && "bg-purple-100 text-purple-800",
        m === "Transferencia" && "bg-blue-100 text-blue-800",
        isCreditPurchaseMethod(m) && "bg-amber-100 text-amber-800",
        !["Efectivo", "Transferencia"].includes(m) && !card && !isCreditPurchaseMethod(m) && "bg-slate-100 text-slate-700",
      )}
    >
      {m || "—"}
    </span>
  );
}

function PurchaseStatusBadge({
  purchase,
  openState,
  payablesLoaded,
}: {
  purchase: PosPurchase;
  openState: PayableState | null;
  payablesLoaded: boolean;
}) {
  if (purchase.status === "Cancelado") return <Badge variant="lightRed" className="text-[10px]">Anulada</Badge>;
  if (!isCreditPurchaseMethod(purchase.paymentMethod)) return <Badge variant="success" className="text-[10px]">Pagada</Badge>;
  if (!payablesLoaded) return <Skeleton className="mx-auto h-5 w-16" />;
  if (!openState) return <Badge variant="success" className="text-[10px]">Pagada</Badge>;
  return (
    <Badge variant="waiting" className="text-[10px]">
      {openState.status === "Pagado Parcialmente" ? "Pago parcial" : "Por pagar"}
    </Badge>
  );
}

function Pager({ page, totalPages, onChange, label }: { page: number; totalPages: number; onChange: (p: number) => void; label: string }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={label} className="flex items-center justify-center gap-2">
      <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Página anterior">
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="text-sm text-muted-foreground">Página {page} de {totalPages}</span>
      <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => onChange(page + 1)} aria-label="Página siguiente">
        <ChevronRight className="h-4 w-4" />
      </Button>
    </nav>
  );
}

function SkeletonRows({ columns, rows = 5 }: { columns: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <TableRow key={r}>
          {Array.from({ length: columns }, (_, c) => (
            <TableCell key={c}>
              <Skeleton className="h-4 w-full" />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

// ── Pestaña ──────────────────────────────────────────────────────────────────
interface Props {
  suppliers: Supplier[];
  items: PosInventoryItem[];
  categories: PosCategory[];
}

export function PurchasesTab({ suppliers, items, categories }: Props) {
  const { toast } = useToast();
  const permissions = usePermissions();
  const { currentUser } = useAuthContext();
  const canView = permissions.has("purchases:view");
  const canCreate = permissions.has("purchases:create");
  const canVoid = permissions.has("purchases:delete");

  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [dateRange, setDateRange] = useState<PickerRange | undefined>(() => ({
    from: pickerDateFromDayKey(`${mxMonthKey()}-01`),
    to: pickerDateFromDayKey(mxDayKey()),
  }));
  const [page, setPage] = useState(1);
  const [payablesPage, setPayablesPage] = useState(1);

  const [registerOpen, setRegisterOpen] = useState(false);
  const [detail, setDetail] = useState<PosPurchase | null>(null);
  const [metaTarget, setMetaTarget] = useState<PosPurchase | null>(null);
  const [voidTarget, setVoidTarget] = useState<PosPurchase | null>(null);
  const [payTarget, setPayTarget] = useState<PosPayableAccount | null>(null);

  const fromKey = dateRange?.from ? dayKeyFromPickerDate(dateRange.from) : "";
  const toKey = dateRange?.from ? dayKeyFromPickerDate(dateRange.to ?? dateRange.from) : "";
  const range = useMemo(() => (fromKey && toKey ? { fromKey, toKey } : null), [fromKey, toKey]);

  const { purchases, meta } = usePurchasesInRange(range, canView);
  const { payables, loaded: payablesLoaded, error: payablesError } = useOpenPayables(canView);

  const openPayables = useMemo(() => {
    const now = new Date();
    return payables
      .map((account) => ({ account, state: payableState(account, now) }))
      .filter((p) => p.state.pending > 0)
      .sort((a, b) => (a.state.dueKey ?? "9999-12-31").localeCompare(b.state.dueKey ?? "9999-12-31"));
  }, [payables]);

  const openByPayableId = useMemo(() => new Map(openPayables.map((p) => [p.account.id, p])), [openPayables]);
  const openPayableOf = (p: PosPurchase) =>
    typeof p.payableAccountId === "string" ? openByPayableId.get(p.payableAccountId) ?? null : null;

  const filtered = useMemo(() => {
    const q = normalize(search.trim());
    return purchases.filter((p) => {
      if (supplierFilter !== "all" && p.supplierId !== supplierFilter) return false;
      if (methodFilter !== "all" && !matchesMethod(p.paymentMethod, methodFilter)) return false;
      if (q) {
        const haystack = normalize([p.invoiceId, p.supplierName, ...(p.items ?? []).map((i) => i.itemName ?? "")].join(" "));
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [purchases, search, supplierFilter, methodFilter]);

  const kpis = useMemo(() => {
    const counted = filtered.filter(isCountedPurchase);
    return {
      count: counted.length,
      total: round2(counted.reduce((s, p) => s + purchaseAmounts(p).total, 0)),
      pending: totalPayablePending(openPayables.map((p) => p.account)),
      overdue: openPayables.filter((p) => p.state.overdue).length,
    };
  }, [filtered, openPayables]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const payablesPages = Math.max(1, Math.ceil(openPayables.length / PAGE_SIZE));
  const safePayablesPage = Math.min(payablesPage, payablesPages);
  const pagedPayables = openPayables.slice((safePayablesPage - 1) * PAGE_SIZE, safePayablesPage * PAGE_SIZE);

  const liveDetail = detail ? purchases.find((p) => p.id === detail.id) ?? detail : null;

  const resetPage = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  // ── Acciones ──
  const handleRegister = async (input: RegisterPurchaseInput) => {
    if (!permissions.has("purchases:create")) {
      toast({ title: "Sin permiso", description: "No puedes registrar compras.", variant: "destructive" });
      throw new PosError("NOT_ALLOWED", "Sin permiso para registrar compras.");
    }
    if (!currentUser) {
      toast({ title: "Sesión no disponible", description: "Vuelve a iniciar sesión.", variant: "destructive" });
      throw new PosError("NO_ACTOR", "No hay sesión activa.");
    }
    try {
      const { alreadyRegistered } = await purchaseService.registerPurchase(input, { id: currentUser.id, name: currentUser.name });
      const n = input.items.length;
      toast(
        alreadyRegistered
          ? { title: "La compra ya estaba registrada", description: "No se duplicó." }
          : { title: "Compra registrada", description: `${n} artículo${n === 1 ? "" : "s"} sumado${n === 1 ? "" : "s"} al inventario.` },
      );
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      toast({ title: "No se registró la compra", description: posErrorMessage(e, "Revisa tu conexión e intenta de nuevo."), variant: "destructive" });
      throw e;
    }
  };

  const handleVoid = async (reason: string) => {
    const target = voidTarget;
    if (!target) return;
    if (!permissions.has("purchases:delete")) throw new Error("No tienes permiso para anular compras.");
    if (!currentUser) throw new Error("No hay sesión activa. Vuelve a iniciar sesión.");
    try {
      const result = await purchaseService.voidPurchase(target.id, { reason, actor: { id: currentUser.id, name: currentUser.name } });
      if (result.alreadyVoided) {
        toast({ title: "La compra ya estaba anulada" });
        return;
      }
      const parts = ["Se restó del inventario"];
      if (result.reversals > 0) parts.push(`${result.reversals} contra-asiento${result.reversals === 1 ? "" : "s"} de caja`);
      if (result.stockNotReverted.length > 0) {
        const n = result.stockNotReverted.length;
        parts.push(`${n} artículo${n === 1 ? " ya no existe" : "s ya no existen"} y su stock no se restó`);
      }
      toast({ title: "Compra anulada", description: `${parts.join("; ")}.` });
    } catch (e) {
      if (!(e instanceof PosError)) console.error(e);
      throw new Error(posErrorMessage(e, "No se pudo anular la compra. Intenta de nuevo."), { cause: e });
    }
  };

  const voidAmounts = voidTarget ? purchaseAmounts(voidTarget) : null;

  return (
    <>
      <div className="space-y-4">
        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "Compras en el periodo", value: kpis.count.toString(), color: "text-foreground", ready: meta.loaded },
            { label: "Total comprado", value: formatCurrency(kpis.total), color: "text-red-600", ready: meta.loaded },
            {
              label: "Crédito pendiente",
              value: formatCurrency(kpis.pending),
              color: kpis.pending > 0 ? "text-amber-600" : "text-emerald-600",
              ready: payablesLoaded,
            },
            {
              label: "Cuentas vencidas",
              value: kpis.overdue.toString(),
              color: kpis.overdue > 0 ? "text-red-600" : "text-emerald-600",
              ready: payablesLoaded,
            },
          ].map(({ label, value, color, ready }) => (
            <Card key={label} className="shadow-xs">
              <CardContent className="p-4">
                {ready ? <p className={cn("text-xl font-black", color)}>{value}</p> : <Skeleton className="h-7 w-24" />}
                <p className="mt-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Filtros */}
        <div className="flex flex-col flex-wrap items-start gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
            <Input
              aria-label="Buscar compras"
              placeholder="Buscar folio, proveedor o artículo…"
              value={search}
              onChange={(e) => resetPage(setSearch)(e.target.value)}
              containerClassName="pl-8"
            />
          </div>
          <Select value={supplierFilter} onValueChange={resetPage(setSupplierFilter)}>
            <SelectTrigger className="w-full border-slate-200 bg-white sm:w-[180px]" aria-label="Filtrar por proveedor">
              <SelectValue placeholder="Proveedor" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los proveedores</SelectItem>
              {suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={methodFilter} onValueChange={resetPage(setMethodFilter)}>
            <SelectTrigger className="w-full border-slate-200 bg-white sm:w-[160px]" aria-label="Filtrar por método de pago">
              <SelectValue placeholder="Método de pago" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los métodos</SelectItem>
              {PURCHASE_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
            </SelectContent>
          </Select>
          <DatePickerWithRange date={dateRange} onDateChange={resetPage(setDateRange)} />
          {canCreate && (
            <Button onClick={() => setRegisterOpen(true)} className="w-full sm:w-auto">
              <PlusCircle className="mr-2 h-4 w-4" /> Registrar compra
            </Button>
          )}
        </div>

        {meta.error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            No se pudieron leer todas las compras del periodo. Recarga la página para reintentar.
          </div>
        )}
        {payablesError && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {payablesError}
          </div>
        )}

        {/* Compras */}
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Folio</TableHead>
                    <TableHead>Proveedor</TableHead>
                    <TableHead>Artículos</TableHead>
                    <TableHead>Método</TableHead>
                    <TableHead>Vence</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-center">Estado</TableHead>
                    <TableHead className="w-[44px]"><span className="sr-only">Acciones</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!meta.loaded ? (
                    <SkeletonRows columns={9} />
                  ) : paged.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                        <ShoppingCart className="mx-auto mb-2 h-8 w-8 opacity-20" />
                        {purchases.length === 0 ? "No hay compras en este periodo." : "Ninguna compra coincide con los filtros."}
                      </TableCell>
                    </TableRow>
                  ) : (
                    paged.map((p) => {
                      const voided = p.status === "Cancelado";
                      const credit = isCreditPurchaseMethod(p.paymentMethod);
                      const open = openPayableOf(p);
                      const date = parseAnyDate(p.invoiceDate);
                      const folio = p.invoiceId || p.id.slice(-6).toUpperCase();
                      return (
                        <TableRow
                          key={p.id}
                          className={cn("cursor-pointer hover:bg-muted/40", voided && "opacity-60")}
                          onClick={() => setDetail(p)}
                        >
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {date ? formatMx(date, "dd/MM/yyyy") : "—"}
                          </TableCell>
                          <TableCell>
                            <button
                              type="button"
                              className="font-mono text-xs underline-offset-2 hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetail(p);
                              }}
                            >
                              {folio}
                            </button>
                          </TableCell>
                          <TableCell className="text-sm font-medium">{p.supplierName || "—"}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {p.items?.length ?? 0} artículo{(p.items?.length ?? 0) === 1 ? "" : "s"}
                          </TableCell>
                          <TableCell><MethodBadge method={p.paymentMethod} /></TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            {credit ? (
                              <span className="inline-flex items-center gap-1.5">
                                {formatDay(dueDayKey(p.dueDate))}
                                {!voided && open?.state.overdue && <Badge variant="lightRed" className="text-[10px]">Vencida</Badge>}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className={cn("text-right font-bold tabular-nums", voided && "line-through")}>
                            {formatCurrency(purchaseAmounts(p).total)}
                          </TableCell>
                          <TableCell className="text-center">
                            <PurchaseStatusBadge purchase={p} openState={open?.state ?? null} payablesLoaded={payablesLoaded} />
                          </TableCell>
                          <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Acciones de la compra ${folio}`}>
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-44">
                                <DropdownMenuItem onClick={() => setDetail(p)}>
                                  <Eye className="mr-2 h-3.5 w-3.5" /> Ver detalle
                                </DropdownMenuItem>
                                {canCreate && !voided && (
                                  <DropdownMenuItem onClick={() => setMetaTarget(p)}>
                                    <Pencil className="mr-2 h-3.5 w-3.5" /> Editar datos
                                  </DropdownMenuItem>
                                )}
                                {canCreate && !voided && open && (
                                  <DropdownMenuItem onClick={() => setPayTarget(open.account)}>
                                    <HandCoins className="mr-2 h-3.5 w-3.5" /> Pagar
                                  </DropdownMenuItem>
                                )}
                                {canVoid && !voided && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:bg-red-50 focus:text-destructive"
                                      onClick={() => setVoidTarget(p)}
                                    >
                                      <Ban className="mr-2 h-3.5 w-3.5" /> Anular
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

        <Pager page={safePage} totalPages={totalPages} onChange={setPage} label="Páginas de compras" />

        {/* Cuentas por pagar */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Cuentas por pagar</CardTitle>
            <CardDescription>
              Todas las compras a crédito con saldo, sin importar el periodo. Las más próximas a vencer van primero.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>Proveedor</TableHead>
                    <TableHead>Factura</TableHead>
                    <TableHead>Vence</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Pagado</TableHead>
                    <TableHead className="text-right">Pendiente</TableHead>
                    <TableHead className="w-[96px]"><span className="sr-only">Acciones</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!payablesLoaded ? (
                    <SkeletonRows columns={7} rows={3} />
                  ) : pagedPayables.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-20 text-center text-muted-foreground">
                        No hay cuentas por pagar abiertas.
                      </TableCell>
                    </TableRow>
                  ) : (
                    pagedPayables.map(({ account, state }) => (
                      <TableRow key={account.id}>
                        <TableCell className="text-sm font-medium">{account.supplierName || "—"}</TableCell>
                        <TableCell className="font-mono text-xs">{account.invoiceId || "—"}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs">
                          <span className="inline-flex items-center gap-1.5">
                            {formatDay(state.dueKey)}
                            {state.overdue && <Badge variant="lightRed" className="text-[10px]">Vencida</Badge>}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(state.total)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(state.paid)}</TableCell>
                        <TableCell className="text-right font-bold tabular-nums text-amber-700">{formatCurrency(state.pending)}</TableCell>
                        <TableCell className="text-right">
                          {canCreate && (
                            <Button size="sm" variant="outline" onClick={() => setPayTarget(account)}>
                              <HandCoins className="mr-1.5 h-3.5 w-3.5" /> Pagar
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        <Pager page={safePayablesPage} totalPages={payablesPages} onChange={setPayablesPage} label="Páginas de cuentas por pagar" />
      </div>

      {registerOpen && (
        <RegisterPurchaseDialog
          open={registerOpen}
          onOpenChange={setRegisterOpen}
          suppliers={suppliers}
          items={items}
          categories={categories}
          onSave={handleRegister}
        />
      )}

      <PurchaseDetailDialog
        open={liveDetail !== null}
        onOpenChange={(v) => {
          if (!v) setDetail(null);
        }}
        purchase={liveDetail}
      />

      <PurchaseMetaDialog
        open={metaTarget !== null}
        onOpenChange={(v) => {
          if (!v) setMetaTarget(null);
        }}
        purchase={metaTarget}
      />

      <PayablePaymentDialog
        open={payTarget !== null}
        onOpenChange={(v) => {
          if (!v) setPayTarget(null);
        }}
        account={payTarget}
      />

      <ReasonDialog
        open={voidTarget !== null}
        onOpenChange={(v) => {
          if (!v) setVoidTarget(null);
        }}
        title="Anular compra"
        confirmLabel="Anular compra"
        onConfirm={handleVoid}
        description={
          voidTarget && voidAmounts ? (
            <>
              <p>
                Compra <strong>{voidTarget.invoiceId || voidTarget.id.slice(-6).toUpperCase()}</strong> de{" "}
                <strong>{voidTarget.supplierName || "proveedor"}</strong> por <strong>{formatCurrency(voidAmounts.total)}</strong>.
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>Lo que entró con ella se resta del inventario.</li>
                <li>Si fue a crédito, se cancela su cuenta por pagar y baja la deuda con el proveedor.</li>
                <li>Sus salidas de caja (la compra en efectivo y los pagos al proveedor) reciben contra-asiento; nada se borra.</li>
                <li>El costo y el precio de venta de los artículos no se regresan.</li>
              </ul>
            </>
          ) : null
        }
      />
    </>
  );
}
