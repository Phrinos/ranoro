
// src/app/(app)/servicios/components/PaymentDetailsDialog.tsx
"use client";

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";
import { PaymentSection } from "./PaymentSection";
import type { ServiceRecord, SaleReceipt } from "@/types";
import { useForm, FormProvider, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { paymentDetailsSchema, PaymentDetailsFormValues } from "@/schemas/payment-details-form-schema";
import { useToast } from "@/hooks/use-toast";
import { MileageServiceCard as NextServiceInfoCard } from '@/app/(app)/servicios/components/cards/mileage-service-card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { parseISO } from 'date-fns';
import { serviceLineOf } from '@/lib/bodywork';
import { balanceDue, balancePaymentsOf, depositPaid } from '@/lib/bodywork-flow';
import { useWorkshopConfig } from '@/lib/workshop/use-workshop-config';

interface PaymentDetailsDialogProps {
  open: boolean;
  onOpenChange: (isOpen: boolean) => void;
  record: ServiceRecord | SaleReceipt | null;
  /** Se espera a que termine: el botón queda deshabilitado mientras tanto y un segundo clic no vuelve a cobrar (FIN-V01). */
  onConfirm: (recordId: string, values: PaymentDetailsFormValues) => Promise<void>;
  recordType: 'service' | 'sale';
  isCompletionFlow?: boolean;
}

const toNumber = (v: any): number =>
  typeof v === 'number'
    ? (Number.isFinite(v) ? v : 0)
    : typeof v === 'string'
      ? (Number(v.replace(/[^\d.-]/g, '')) || 0)
      : 0;

const currency = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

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
      const total = toNumber((record as SaleReceipt).totalAmount);
      return { orderTotal: total, deposit: 0, totalAmount: total };
    }
    const svc = record as ServiceRecord;
    return { orderTotal: toNumber(svc.totalCost ?? 0), deposit: depositPaid(svc), totalAmount: balanceDue(svc) };
  }, [record, recordType]);
  const negativeBalance = totalAmount < 0;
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

  useEffect(() => {
    if (open && record) {
      // En una orden, el anticipo no se vuelve a capturar: solo los pagos del saldo.
      const existingPayments = recordType === 'service' ? balancePaymentsOf((record as any).payments) : (record as any).payments;
      const legacyPaymentMethod = (record as any).paymentMethod;
      
      let initialPayments: any[];
      
      if (Array.isArray(existingPayments) && existingPayments.length > 0) {
        // Cargar los pagos existentes
        initialPayments = existingPayments.map(p => ({
          method: p.method,
          amount: p.amount,
          folio: p.folio || '',
        }));
      } else if (legacyPaymentMethod) {
        // Usar método de pago legacy si existe
        initialPayments = [{ method: legacyPaymentMethod, amount: totalAmount }];
      } else {
        // Valor por defecto si no hay nada
        initialPayments = [{ method: 'Efectivo', amount: totalAmount }];
      }

      reset({
        payments: initialPayments,
        nextServiceInfo: 'nextServiceInfo' in record 
          ? { 
              date: record.nextServiceInfo?.date ? new Date(record.nextServiceInfo.date as any) : null,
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
        amount: toNumber(p?.amount),
      })),
    };

    if (negativeBalance) return;
    const totalPaid = normalized.payments.reduce((acc, p) => acc + toNumber(p?.amount), 0);
    if (Math.abs(totalAmount - totalPaid) > 0.01) {
      toast({
        title: deposit > 0 ? "Los pagos deben sumar el saldo" : "El monto del pago no coincide",
        description: `Pagado: ${currency.format(totalPaid)} / ${deposit > 0 ? 'Saldo' : 'Requerido'}: ${currency.format(toNumber(totalAmount))}`,
        variant: "destructive",
      });
      return;
    }

    if (!record) return;
    submittingRef.current = true;
    try {
      await onConfirm((record as any).id, normalized);
    } finally {
      submittingRef.current = false;
    }
  };

  /** Sin saldo no hay pagos que capturar: el esquema exige al menos uno mayor a cero, así que se entrega directo. */
  const confirmWithoutCharge = async () => {
    if (submittingRef.current || !record || negativeBalance) return;
    submittingRef.current = true;
    setDeliveringWithoutCharge(true);
    try {
      await onConfirm((record as any).id, { payments: [], nextServiceInfo: methods.getValues('nextServiceInfo') });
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
          <DialogTitle>Completar y Cobrar {recordType === 'service' ? 'Servicio' : 'Venta'}</DialogTitle>
          <DialogDescription>
            {deposit > 0 ? (
              <>Se cobra el saldo: el total de la orden menos el anticipo.</>
            ) : (
              <>Confirma los detalles del pago. Total a cobrar: <strong>{currency.format(toNumber(totalAmount))}</strong>.</>
            )}
          </DialogDescription>
        </DialogHeader>
        {deposit > 0 && (
          <dl className="grid grid-cols-3 gap-2 rounded-md border bg-background p-3 text-center text-sm">
            <div className="min-w-0 space-y-1">
              <dt className="type-eyebrow">Total</dt>
              <dd className="font-semibold tabular-nums">{currency.format(orderTotal)}</dd>
            </div>
            <div className="min-w-0 space-y-1">
              <dt className="type-eyebrow">Anticipo</dt>
              <dd className="font-semibold tabular-nums">−{currency.format(deposit)}</dd>
            </div>
            <div className="min-w-0 space-y-1">
              <dt className="type-eyebrow">Saldo</dt>
              <dd className="type-figure text-lg">{currency.format(totalAmount)}</dd>
            </div>
          </dl>
        )}
        {negativeBalance && (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-warning/25 bg-warning-soft px-3 py-2 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
            El anticipo ({currency.format(deposit)}) es mayor que el total de la orden ({currency.format(orderTotal)}). Corrige las
            piezas de la orden antes de entregarla.
            </span>
          </p>
        )}
        <FormProvider {...methods}>
          <form onSubmit={handleSubmit(processSubmit as any)}>
            <ScrollArea className="max-h-[65vh] p-1">
              <div className="space-y-6 p-4">
                {nothingToCharge ? (
                  <p className="text-sm text-muted-foreground">No hay saldo por cobrar: la orden se entrega sin pagos nuevos.</p>
                ) : !negativeBalance ? (
                  <PaymentSection totalAmount={toNumber(totalAmount)} />
                ) : null}
                {recordType === 'service' && isCompletionFlow && showMechanical && (
                  <NextServiceInfoCard
                    nextServiceInfo={methods.watch('nextServiceInfo') as any}
                    onUpdate={(info: any) => {
                      methods.setValue(
                        "nextServiceInfo",
                        {
                          date: typeof info.date === "string" ? parseISO(info.date) : info.date ?? null,
                          mileage: info.mileage ?? null,
                        } as any,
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
              {nothingToCharge ? (
                <Button type="button" onClick={() => void confirmWithoutCharge()} disabled={busy}>
                  {busy ? 'Procesando…' : 'Entregar sin cobro'}
                </Button>
              ) : (
                <Button type="submit" disabled={busy || negativeBalance}>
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
