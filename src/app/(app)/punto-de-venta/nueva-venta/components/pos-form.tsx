// src/app/(app)/punto-de-venta/nueva-venta/components/pos-form.tsx
"use client";

import React from 'react';
import { useFormContext, useFieldArray, type FieldErrors } from 'react-hook-form';
import type * as z from 'zod';
import type { POSFormValues, posFormSchema } from '@/schemas/pos-form-schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Trash2, PlusCircle, ShoppingCart, Plus, Minus,
  User, CreditCard, Receipt, CheckCircle2,
} from 'lucide-react';
import { formatCurrency, cn } from '@/lib/utils';
import { PAYMENT_METHODS } from '@/types';
import { round2, toNumber } from '@/lib/money';
import {
  WALK_IN_CUSTOMER, needsPaymentFolio, saleLineTotal, saleTotals,
} from '@/lib/pos/sale-math';
import { useToast } from '@/hooks/use-toast';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';

export type PosFormInput = z.input<typeof posFormSchema>;

// ── Pastel palette (same system across the app) ──────────────────────────────
const ITEM_PALETTES = [
  { card: "bg-amber-50 border-amber-200",   dot: "bg-amber-400",   price: "text-amber-700"   },
  { card: "bg-sky-50 border-sky-200",       dot: "bg-sky-400",     price: "text-sky-700"     },
  { card: "bg-emerald-50 border-emerald-200", dot: "bg-emerald-400", price: "text-emerald-700" },
  { card: "bg-violet-50 border-violet-200", dot: "bg-violet-400",  price: "text-violet-700"  },
  { card: "bg-rose-50 border-rose-200",     dot: "bg-rose-400",    price: "text-rose-700"    },
  { card: "bg-orange-50 border-orange-200", dot: "bg-orange-400",  price: "text-orange-700"  },
  { card: "bg-teal-50 border-teal-200",     dot: "bg-teal-400",    price: "text-teal-700"    },
  { card: "bg-fuchsia-50 border-fuchsia-200", dot: "bg-fuchsia-400", price: "text-fuchsia-700" },
];

interface PosFormProps {
  onSaleComplete: (values: POSFormValues) => Promise<void>;
  onOpenAddItemDialog: () => void;
  /** Existencias de un artículo del carrito; null si es servicio o ya no está en el catálogo. */
  stockOf: (inventoryItemId: string) => number | null;
}

type Balance =
  | { kind: 'short'; amount: number }
  | { kind: 'change'; amount: number }
  | { kind: 'overpaid'; amount: number }
  | { kind: 'even' };

/** El mismo criterio que `settleSalePayments`: el excedente solo es cambio si cabe en lo pagado en efectivo. */
function paymentBalance(payments: ReadonlyArray<{ method?: unknown; amount?: unknown }>, total: number): Balance {
  const paid = round2(payments.reduce((s, p) => s + toNumber(p.amount), 0));
  const cashIn = round2(payments.filter((p) => p.method === 'Efectivo').reduce((s, p) => s + toNumber(p.amount), 0));
  const diff = round2(paid - total);
  if (diff < -0.005) return { kind: 'short', amount: -diff };
  if (diff > 0.005) return diff > cashIn + 0.005 ? { kind: 'overpaid', amount: diff } : { kind: 'change', amount: diff };
  return { kind: 'even' };
}

/** Primer mensaje de error del formulario, en el orden en que llegó del esquema. */
function firstErrorMessage(node: unknown): string | null {
  if (!node || typeof node !== 'object') return null;
  const message = (node as { message?: unknown }).message;
  if (typeof message === 'string' && message) return message;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'ref') continue;
    const found = firstErrorMessage(value);
    if (found) return found;
  }
  return null;
}

const amountFromInput = (v: unknown): number | undefined => (v === '' || v === null || v === undefined ? undefined : Number(v));

export function PosForm({ onSaleComplete, onOpenAddItemDialog, stockOf }: PosFormProps) {
  const { toast } = useToast();
  const {
    register, control, watch, setValue, handleSubmit,
    formState: { errors, isSubmitting, isSubmitted },
  } = useFormContext<PosFormInput, unknown, POSFormValues>();

  const { fields: itemFields, remove: removeItem } = useFieldArray({ control, name: 'items' });
  const { fields: paymentFields, append: appendPayment, remove: removePayment } = useFieldArray({ control, name: 'payments' });

  const watchedItems = watch('items') ?? [];
  const watchedPayments = watch('payments') ?? [];

  const { total: saleTotal } = saleTotals(watchedItems);
  const balance = paymentBalance(watchedPayments, saleTotal);
  const hasCreditPayment = watchedPayments.some((p) => p?.method === 'Crédito');

  const itemsError = errors.items?.message ?? errors.items?.root?.message;
  const paymentsError = errors.payments?.root?.message ?? errors.payments?.message;

  const setQty = (index: number, qty: number) => {
    const safe = Math.max(1, Math.round(qty));
    setValue(`items.${index}.quantity`, safe, { shouldDirty: true, shouldValidate: isSubmitted });
  };

  const setMethod = (index: number, value: string) => {
    const method = PAYMENT_METHODS.find((m) => m === value);
    if (!method) return;
    setValue(`payments.${index}.method`, method, { shouldDirty: true, shouldValidate: isSubmitted });
    if (!needsPaymentFolio(method)) setValue(`payments.${index}.folio`, '', { shouldValidate: isSubmitted });
  };

  const onInvalid = (formErrors: FieldErrors<PosFormInput>) => {
    toast({
      title: 'Revisa la venta',
      description: firstErrorMessage(formErrors) ?? 'Faltan datos para registrar la venta.',
      variant: 'destructive',
    });
  };

  return (
    <form
      onSubmit={handleSubmit(onSaleComplete, onInvalid)}
      noValidate
      className="flex flex-col gap-5 lg:h-[calc(100vh-220px)] lg:min-h-[520px] lg:flex-row"
    >

      {/* ══════════════════════════════════════════════════════════════
          LEFT COLUMN — Products / Cart
      ══════════════════════════════════════════════════════════════ */}
      <div className="flex-1 flex flex-col min-w-0 min-h-[320px] rounded-2xl border bg-white shadow-sm overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b bg-muted/20 shrink-0">
          <div>
            <h2 className="font-black text-base flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-muted-foreground" />
              Artículos
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {itemFields.length === 0 ? 'Sin artículos' : `${itemFields.length} artículo${itemFields.length > 1 ? 's' : ''}`}
            </p>
          </div>
          <Button
            type="button"
            onClick={onOpenAddItemDialog}
            className="gap-1.5 shadow-sm"
          >
            <PlusCircle className="h-4 w-4" /> Agregar
          </Button>
        </div>

        {/* Items list */}
        <ScrollArea className="flex-1">
          {itemFields.length === 0 ? (
            <button
              type="button"
              className="flex flex-col items-center justify-center h-56 gap-3 text-muted-foreground hover:bg-muted/10 transition-colors mx-5 my-6 w-[calc(100%-2.5rem)] rounded-xl border-2 border-dashed"
              onClick={onOpenAddItemDialog}
            >
              <ShoppingCart className="h-10 w-10 opacity-20" />
              <span className="text-sm font-medium">Haz clic en Agregar para buscar</span>
              <span className="text-xs opacity-60">El inventario está listo</span>
            </button>
          ) : (
            <div className="p-4 space-y-2.5">
              {/* Column headers */}
              <div
                className="hidden px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground sm:grid sm:grid-cols-[1fr_130px_88px_84px_32px]"
              >
                <div>Artículo</div>
                <div className="text-center">Cantidad</div>
                <div className="text-right">Precio Unit.</div>
                <div className="text-right">Total</div>
                <div />
              </div>

              {itemFields.map((field, index) => {
                const item = watchedItems[index];
                const palette = ITEM_PALETTES[index % ITEM_PALETTES.length];
                const qty = toNumber(item?.quantity, 1);
                const unit = toNumber(item?.unitPrice);
                const stock = item?.inventoryItemId ? stockOf(item.inventoryItemId) : null;
                const overStock = stock !== null && qty > stock;
                const rowErrors = errors.items?.[index];
                const rowError = rowErrors?.quantity?.message ?? rowErrors?.unitPrice?.message ?? rowErrors?.inventoryItemId?.message;
                const itemName = item?.itemName || 'artículo';

                return (
                  <div key={field.id} className="space-y-1">
                    <div
                      className={cn(
                        "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-3 py-2.5 rounded-xl border sm:grid-cols-[1fr_130px_88px_84px_32px]",
                        palette.card,
                        overStock && "border-red-300"
                      )}
                    >
                      {/* Name */}
                      <div className="col-span-3 flex items-center gap-2 min-w-0 sm:col-span-1">
                        <div className={cn("w-2 h-2 rounded-full shrink-0", palette.dot)} />
                        <p className="text-sm font-semibold truncate">{item?.itemName}</p>
                      </div>

                      {/* Qty +/- */}
                      <div className="flex items-center justify-start gap-1 sm:justify-center">
                        <Button
                          type="button" variant="outline" size="icon"
                          className="size-control rounded-lg bg-white border-slate-200 sm:size-7 hover:bg-red-50 hover:border-red-200 hover:text-red-600"
                          onClick={() => setQty(index, qty - 1)}
                          disabled={qty <= 1}
                          aria-label={`Quitar uno de ${itemName}`}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <Input
                          type="number" step="1" min="1" inputMode="numeric"
                          containerClassName="w-14" className="h-control px-1 text-center text-xs tabular-nums sm:h-7"
                          value={qty}
                          onChange={(e) => setQty(index, Number(e.target.value))}
                          aria-label={`Cantidad de ${itemName}`}
                          aria-invalid={overStock || !!rowError}
                        />
                        <Button
                          type="button" variant="outline" size="icon"
                          className="size-control rounded-lg bg-white border-slate-200 sm:size-7 hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-600"
                          onClick={() => setQty(index, qty + 1)}
                          disabled={stock !== null && qty >= stock}
                          aria-label={`Agregar uno de ${itemName}`}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      </div>

                      {/* Unit price */}
                      <div className="hidden text-right sm:block">
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {formatCurrency(unit)}
                        </span>
                      </div>

                      {/* Total */}
                      <div className="text-right">
                        <span className={cn("text-sm font-black tabular-nums", palette.price)}>
                          {formatCurrency(saleLineTotal(qty, unit))}
                        </span>
                      </div>

                      {/* Delete */}
                      <Button
                        type="button" variant="ghost" size="icon"
                        className="size-control text-destructive sm:size-7 hover:bg-red-50"
                        onClick={() => removeItem(index)}
                        aria-label={`Quitar ${itemName} de la venta`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {(overStock || rowError) && (
                      <p className="px-3 text-xs font-medium text-destructive">
                        {rowError ?? `Solo hay ${Math.max(0, stock ?? 0)} en stock.`}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {itemsError && (
            <p role="alert" className="text-sm text-destructive px-5 pb-3">{itemsError}</p>
          )}
        </ScrollArea>

        {/* Cart total footer */}
        <div className="shrink-0 border-t px-5 py-4 bg-muted/10 flex justify-between items-center">
          <span className="text-sm text-muted-foreground">{itemFields.length} artículo{itemFields.length !== 1 ? 's' : ''}</span>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="text-2xl font-black tabular-nums">{formatCurrency(saleTotal)}</p>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════
          RIGHT COLUMN — Customer + Payment + Finalize
      ══════════════════════════════════════════════════════════════ */}
      <div className="w-full flex flex-col gap-4 lg:w-80 lg:shrink-0 xl:w-96">

        {/* Customer card */}
        <div className="rounded-2xl border bg-white shadow-sm p-5">
          <h3 className="font-black text-sm flex items-center gap-2 mb-4">
            <User className="h-4 w-4 text-muted-foreground" /> Cliente
          </h3>
          <div className="space-y-3">
            <div>
              <Label htmlFor="pos-customer-name" className="text-xs font-semibold text-slate-500 uppercase tracking-wide block mb-1.5">
                Nombre
              </Label>
              <Input
                id="pos-customer-name"
                {...register('customerName')}
                placeholder={WALK_IN_CUSTOMER}
                autoComplete="off"
                aria-invalid={!!errors.customerName}
                aria-describedby={errors.customerName ? 'pos-customer-name-error' : undefined}
                className="h-10"
              />
              {errors.customerName?.message && (
                <p id="pos-customer-name-error" className="mt-1 text-xs font-medium text-destructive">{errors.customerName.message}</p>
              )}
            </div>
            <div>
              <Label htmlFor="pos-customer-phone" className="text-xs font-semibold text-slate-500 uppercase tracking-wide block mb-1.5">
                Teléfono (WhatsApp)
              </Label>
              <Input
                id="pos-customer-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                {...register('customerPhone')}
                placeholder="618 123 4567"
                aria-invalid={!!errors.customerPhone}
                aria-describedby={errors.customerPhone ? 'pos-customer-phone-error' : undefined}
                className="h-10"
              />
              {errors.customerPhone?.message && (
                <p id="pos-customer-phone-error" className="mt-1 text-xs font-medium text-destructive">{errors.customerPhone.message}</p>
              )}
            </div>
          </div>
        </div>

        {/* Payment card */}
        <div className="rounded-2xl border bg-white shadow-sm p-5 flex-1 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-black text-sm flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-muted-foreground" /> Cobro
            </h3>
            <Button
              type="button" size="sm" variant="ghost"
              className="text-xs h-control px-2 gap-1 md:h-7"
              onClick={() => appendPayment({ method: 'Efectivo', amount: undefined, folio: '' })}
            >
              <PlusCircle className="h-3.5 w-3.5" /> Otro pago
            </Button>
          </div>

          <div className="space-y-2.5 flex-1">
            {paymentFields.map((field, index) => {
              const method = watchedPayments[index]?.method ?? 'Efectivo';
              const rowErrors = errors.payments?.[index];
              const rowError = rowErrors?.method?.message ?? rowErrors?.amount?.message;
              const n = index + 1;
              return (
                <div key={field.id} className="space-y-1.5">
                  <div className="flex gap-2 items-center">
                    <Select value={method} onValueChange={(v) => setMethod(index, v)}>
                      <SelectTrigger className="flex-1 h-9 bg-white border-slate-200" aria-label={`Método del pago ${n}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PAYMENT_METHODS.map((m) => (
                          <SelectItem key={m} value={m}>{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="number" step="0.01" min="0" inputMode="decimal"
                      containerClassName="w-28" className="h-9 text-right tabular-nums"
                      placeholder="Monto"
                      aria-label={`Monto del pago ${n}`}
                      aria-invalid={!!rowErrors?.amount}
                      {...register(`payments.${index}.amount`, { setValueAs: amountFromInput })}
                    />
                    {paymentFields.length > 1 && (
                      <Button type="button" variant="ghost" size="icon"
                        className="h-9 w-9 text-destructive shrink-0"
                        onClick={() => removePayment(index)}
                        aria-label={`Quitar el pago ${n}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                  {rowError && <p className="text-xs font-medium text-destructive">{rowError}</p>}
                  {needsPaymentFolio(method) && (
                    <>
                      <Input
                        {...register(`payments.${index}.folio`)}
                        placeholder="Folio / referencia *"
                        aria-label={`Folio o referencia del pago ${n}`}
                        aria-invalid={!!rowErrors?.folio}
                        className="h-8 text-sm"
                      />
                      {rowErrors?.folio?.message && (
                        <p className="text-xs font-medium text-destructive">{rowErrors.folio.message}</p>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            {hasCreditPayment && (
              <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                Lo que va a crédito queda como saldo del cliente; escribe su nombre.
              </p>
            )}
            {paymentsError && (
              <p role="alert" className="text-xs font-medium text-destructive">{paymentsError}</p>
            )}
          </div>

          {/* Balance */}
          <div
            aria-live="polite"
            className={cn(
              "pt-3 mt-3 border-t font-bold text-sm",
              balance.kind === 'short' || balance.kind === 'overpaid'
                ? "text-destructive"
                : balance.kind === 'change' ? "text-emerald-600" : "text-foreground"
            )}
          >
            {balance.kind === 'even' ? (
              <div className="flex justify-between items-center">
                <span className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> Cuadrado</span>
                <span className="tabular-nums">{formatCurrency(0)}</span>
              </div>
            ) : (
              <div className="flex justify-between items-center">
                <span>{balance.kind === 'short' ? 'Falta' : balance.kind === 'change' ? 'Cambio' : 'Excede'}</span>
                <span className="tabular-nums">{formatCurrency(balance.amount)}</span>
              </div>
            )}
            {balance.kind === 'overpaid' && (
              <p className="mt-1 text-xs font-semibold">Solo el efectivo da cambio</p>
            )}
          </div>
        </div>

        {/* Finalize button */}
        <Button
          type="submit"
          size="lg"
          className="w-full h-14 text-base font-black gap-2 shadow-lg"
          disabled={isSubmitting || itemFields.length === 0}
        >
          <Receipt className="h-5 w-5" />
          {isSubmitting ? 'Registrando…' : `Finalizar venta · ${formatCurrency(saleTotal)}`}
        </Button>
      </div>

    </form>
  );
}
