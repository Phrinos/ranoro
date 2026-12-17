
// src/app/(app)/servicios/components/PaymentDetailsDialog.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle } from "lucide-react";
import { PaymentSection } from "./PaymentSection";
import { SERVICE_PAYMENT_METHODS, type ServiceRecord, type SaleReceipt } from "@/types";
import { useForm, useWatch, FormProvider, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { paymentDetailsSchema, PaymentDetailsFormValues } from "@/schemas/payment-details-form-schema";
import { useToast } from "@/hooks/use-toast";
import { MileageServiceCard as NextServiceInfoCard } from '@/app/(app)/servicios/components/cards/mileage-service-card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { parseISO } from 'date-fns';
import { serviceLineOf } from '@/lib/bodywork';
import {
  DEPOSIT_PAYMENT_METHODS,
  balanceDue,
  balancePaymentsOf,
  depositPaid,
  type DepositPaymentMethod,
} from '@/lib/bodywork-flow';
import { needsPaymentFolio } from '@/lib/pos/sale-math';
import { useWorkshopConfig } from '@/lib/workshop/use-workshop-config';
import { formatMXN, parseMoney, round2 } from '@/lib/money';
import { parseDate } from '@/lib/forms';

interface PaymentDetailsDialogProps {
  open: boolean;
  onOpenChange: (isOpen: boolean) => void;
  record: ServiceRecord | SaleReceipt | null;
  /** Se espera a que termine: el botón queda deshabilitado mientras tanto y un segundo clic no vuelve a cobrar (FIN-V01). */
  onConfirm: (recordId: string, values: PaymentDetailsFormValues) => Promise<void>;
  recordType: 'service' | 'sale';
  isCompletionFlow?: boolean;
}

const resolver = zodResolver(paymentDetailsSchema) as unknown as Resolver<PaymentDetailsFormValues>;

export function PaymentDetailsDialog({
  open,
  onOpenChange,
  record,
  onConfirm,
  recordType,
  isCompletionFlow = false,
}: PaymentDetailsDialogProps) {
  const { toast } = useToast();
  const { config } = useWorkshopConfig();
  // D13: el próximo servicio es de mecánica; en carrocería o con la mecánica apagada no se pide.
  const showMechanical =
    config.features.mecanica && recordType === 'service' && serviceLineOf(record as ServiceRecord | null) === 'mechanical';

  // Orden: se cobra el saldo = total − anticipo (D30); el anticipo ya entró a caja el día que se cobró.
  const { orderTotal, deposit, totalAmount } = useMemo(() => {
    if (!record) return { orderTotal: 0, deposit: 0, totalAmount: 0 };
    if (recordType === 'sale' && 'totalAmount' in record) {
      const total = parseMoney((record as SaleReceipt).totalAmount);
      return { orderTotal: total, deposit: 0, totalAmount: total };
    }
    const svc = record as ServiceRecord;
    return { orderTotal: parseMoney(svc.totalCost ?? 0), deposit: depositPaid(svc), totalAmount: balanceDue(svc) };
  }, [record, recordType]);
  const negativeBalance = recordType === 'service' && totalAmount < -0.005;
  const excessAmount = negativeBalance ? round2(Math.abs(totalAmount)) : 0;
  // Sin saldo (el anticipo cubre todo, o una garantía en $0): se entrega sin capturar pagos.
  const nothingToCharge = recordType === 'service' && Math.abs(totalAmount) < 0.005;

  const methods = useForm<PaymentDetailsFormValues>({
    resolver,
    defaultValues: {
      payments: [],
      nextServiceInfo: { date: null, mileage: null },
    },
    mode: 'onChange'
  });

  const { handleSubmit, formState: { isSubmitting }, reset } = methods;
  // isSubmitting llega en el siguiente render: un doble clic rápido entraría dos veces sin este candado.
  const submittingRef = useRef(false);
  const [deliveringWithoutCharge, setDeliveringWithoutCharge] = useState(false);
  const openKey = open && record ? `${recordType}:${record.id}` : null;
  const [refundState, setRefundState] = useState<{ key: string | null; method: DepositPaymentMethod; folio: string }>({
    key: openKey,
    method: 'Efectivo',
    folio: '',
  });
  const refundMethod: DepositPaymentMethod = refundState.key === openKey ? refundState.method : 'Efectivo';
  const refundFolio = refundState.key === openKey ? refundState.folio : '';
  const setRefundMethod = (method: DepositPaymentMethod) =>
    setRefundState((prev) => ({ key: openKey, method, folio: prev.key === openKey ? prev.folio : '' }));
  const setRefundFolio = (folio: string) =>
    setRefundState((prev) => ({ key: openKey, method: prev.key === openKey ? prev.method : 'Efectivo', folio }));
  const refundNeedsFolio = needsPaymentFolio(refundMethod);

  useEffect(() => {
    if (open && record) {
      // En una orden, el anticipo no se vuelve a capturar: solo los pagos del saldo.
      const existingPayments = recordType === 'service' ? balancePaymentsOf(record.payments) : record.payments;
      const legacyPaymentMethod = 'paymentMethod' in record ? record.paymentMethod : undefined;
      const isValidMethod = (m: unknown): m is PaymentDetailsFormValues['payments'][number]['method'] =>
        typeof m === 'string' && (SERVICE_PAYMENT_METHODS as readonly string[]).includes(m);
      const sanitizeMethod = (m: unknown): PaymentDetailsFormValues['payments'][number]['method'] => {
        if (m === 'Crédito' && recordType === 'service') return 'Efectivo';
        return isValidMethod(m) ? m : 'Efectivo';
      };

      let initialPayments: PaymentDetailsFormValues['payments'];

      if (Array.isArray(existingPayments) && existingPayments.length > 0) {
        // Cargar los pagos existentes
        initialPayments = existingPayments.map(p => ({
          method: sanitizeMethod(p.method),
          amount: parseMoney(p.amount),
          folio: typeof p.folio === 'string' ? p.folio : '',
        }));
      } else if (legacyPaymentMethod) {
        // Usar método de pago legacy si existe
        initialPayments = [{ method: sanitizeMethod(legacyPaymentMethod), amount: Math.max(0, totalAmount) }];
      } else {
        // Valor por defecto si no hay nada
        initialPayments = [{ method: 'Efectivo', amount: Math.max(0, totalAmount) }];
      }

      reset({
        payments: initialPayments,
        nextServiceInfo: 'nextServiceInfo' in record 
          ? { 
              date: record.nextServiceInfo?.date ? parseDate(record.nextServiceInfo.date) : null,
              mileage: record.nextServiceInfo?.mileage ?? null
            }
          : { date: null, mileage: null },
      });
    }
  }, [record, recordType, totalAmount, open, reset]);

  const processSubmit = async (values: PaymentDetailsFormValues) => {
    if (submittingRef.current) return;
    const normalized = {
      ...values,
      payments: (values.payments || []).map(p => ({
        ...p,
        amount: parseMoney(p?.amount),
      })),
    };

    if (negativeBalance) return;
    const totalPaid = normalized.payments.reduce((acc, p) => acc + parseMoney(p?.amount), 0);
    if (Math.abs(totalAmount - totalPaid) > 0.01) {
      toast({
        title: deposit > 0 ? "Los pagos deben sumar el saldo" : "El monto del pago no coincide",
        description: `Pagado: ${formatMXN(totalPaid)} / ${deposit > 0 ? 'Saldo' : 'Requerido'}: ${formatMXN(parseMoney(totalAmount))}`,
        variant: "destructive",
      });
      return;
    }

    if (!record) return;
    submittingRef.current = true;
    try {
      await onConfirm(record.id, normalized);
    } finally {
      submittingRef.current = false;
    }
  };

  /** Sin saldo o con excedente de anticipo a devolver: se entrega sin pagos nuevos de cobro. */
  const watchedNextServiceInfo = useWatch({ control: methods.control, name: 'nextServiceInfo' });

  const confirmWithoutCharge = async () => {
    if (submittingRef.current || !record) return;
    if (negativeBalance && refundNeedsFolio && !refundFolio.trim()) {
      toast({
        title: "Falta el folio de devolución",
        description: `Escribe el folio o referencia de la devolución por ${refundMethod}.`,
        variant: "destructive",
      });
      return;
    }
    submittingRef.current = true;
    setDeliveringWithoutCharge(true);
    try {
      await onConfirm(record.id, {
        payments: [],
        ...(negativeBalance
          ? { refundMethod, ...(refundFolio.trim() ? { refundFolio: refundFolio.trim() } : {}) }
          : {}),
        nextServiceInfo: methods.getValues('nextServiceInfo'),
      });
    } finally {
      submittingRef.current = false;
      setDeliveringWithoutCharge(false);
    }
  };

  if (!record) return null;
  const vehicle = 'vehicle' in record ? (record as ServiceRecord).vehicle : null;
  const busy = isSubmitting || deliveringWithoutCharge;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && submittingRef.current) return; onOpenChange(next); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Completar y cobrar {recordType === 'service' ? 'servicio' : 'venta'}</DialogTitle>
          <DialogDescription>
            {deposit > 0 ? (
              <>Se cobra el saldo: el total de la orden menos el anticipo.</>
            ) : (
              <>Confirma los detalles del pago. Total a cobrar: <strong>{formatMXN(parseMoney(totalAmount))}</strong>.</>
            )}
          </DialogDescription>
        </DialogHeader>
        {deposit > 0 && (
          <dl className="grid grid-cols-3 gap-2 rounded-md border bg-background p-3 text-center text-sm">
            <div className="min-w-0 space-y-1">
              <dt className="type-eyebrow">Total</dt>
              <dd className="font-semibold tabular-nums">{formatMXN(orderTotal)}</dd>
            </div>
            <div className="min-w-0 space-y-1">
              <dt className="type-eyebrow">Anticipo</dt>
              <dd className="font-semibold tabular-nums">−{formatMXN(deposit)}</dd>
            </div>
            <div className="min-w-0 space-y-1">
              <dt className="type-eyebrow">{negativeBalance ? 'A devolver' : 'Saldo'}</dt>
              <dd className="type-figure text-lg">{formatMXN(negativeBalance ? excessAmount : totalAmount)}</dd>
            </div>
          </dl>
        )}
        {negativeBalance && (
          <div className="space-y-3 rounded-md border border-warning/25 bg-warning-soft p-3 text-sm">
            <p role="status" className="flex items-start gap-2 text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                El anticipo ({formatMXN(deposit)}) supera el total ({formatMXN(orderTotal)}). Al entregar se registra
                una salida de caja por <strong>{formatMXN(excessAmount)}</strong> para devolver la diferencia al cliente.
              </span>
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="refund-method" className="text-xs text-foreground">Método de devolución</Label>
                <Select
                  value={refundMethod}
                  onValueChange={(v) => {
                    setRefundMethod(v as DepositPaymentMethod);
                    if (!needsPaymentFolio(v)) setRefundFolio('');
                  }}
                  disabled={busy}
                >
                  <SelectTrigger id="refund-method" className="bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEPOSIT_PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {refundNeedsFolio && (
                <div className="space-y-1">
                  <Label htmlFor="refund-folio" className="text-xs text-foreground">
                    {refundMethod === 'Transferencia' ? 'Folio de transferencia *' : 'Folio / referencia *'}
                  </Label>
                  <Input
                    id="refund-folio"
                    value={refundFolio}
                    onChange={(e) => setRefundFolio(e.target.value)}
                    placeholder="Referencia de devolución"
                    disabled={busy}
                    className="bg-card"
                  />
                </div>
              )}
            </div>
          </div>
        )}
        <FormProvider {...methods}>
          <form onSubmit={(e) => void handleSubmit(processSubmit)(e)}>
            <ScrollArea className="max-h-[65vh] p-1">
              <div className="space-y-6 p-4">
                {nothingToCharge ? (
                  <p className="text-sm text-muted-foreground">No hay saldo por cobrar: la orden se entrega sin pagos nuevos.</p>
                ) : !negativeBalance ? (
                  <PaymentSection totalAmount={parseMoney(totalAmount)} />
                ) : null}
                {recordType === 'service' && isCompletionFlow && showMechanical && (
                  <NextServiceInfoCard
                    nextServiceInfo={{
                      date: watchedNextServiceInfo?.date ? watchedNextServiceInfo.date.toISOString() : undefined,
                      mileage: watchedNextServiceInfo?.mileage ?? undefined,
                    }}
                    onUpdate={(info) => {
                      methods.setValue(
                        "nextServiceInfo",
                        {
                          date: typeof info.date === "string" ? parseISO(info.date) : (parseDate(info.date) ?? null),
                          mileage: info.mileage ?? null,
                        },
                        { shouldDirty: true }
                      );
                    }}
                    currentMileage={vehicle?.currentMileage} 
                  />
                )}
              </div>
            </ScrollArea>
            <DialogFooter className="mt-4 pt-4 border-t">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancelar
              </Button>
              {nothingToCharge || negativeBalance ? (
                <Button type="button" onClick={() => void confirmWithoutCharge()} disabled={busy}>
                  {busy ? 'Procesando…' : negativeBalance ? `Entregar y devolver ${formatMXN(excessAmount)}` : 'Entregar sin cobro'}
                </Button>
              ) : (
                <Button type="submit" disabled={busy}>
                  {busy ? 'Procesando…' : `Confirmar y ${isCompletionFlow ? 'Completar' : 'Cobrar'}`}
                </Button>
              )}
            </DialogFooter>
          </form>
        </FormProvider>
      </DialogContent>
    </Dialog>
  );
}
