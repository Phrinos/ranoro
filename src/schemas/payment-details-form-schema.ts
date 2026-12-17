// src/schemas/payment-details-form-schema.ts
import { z } from "zod";
import { SERVICE_PAYMENT_METHODS } from "@/types";
import { DEPOSIT_PAYMENT_METHODS } from "@/lib/bodywork-flow";

const singlePaymentSchema = z.object({
  method: z.enum(SERVICE_PAYMENT_METHODS, {
    error: (issue) =>
      issue.input === "Crédito"
        ? "Las órdenes de servicio no se cobran a crédito: elige Efectivo, Tarjeta o Transferencia."
        : "Elige un método de pago válido (a meses, solo 3 y 6 MSI).",
  }),
  amount: z.coerce.number().min(0.01, "El monto debe ser mayor a cero.").optional(),
  folio: z.string().optional(),
}).superRefine((data, ctx) => {
  const needsFolio = data.method.includes('Tarjeta') || data.method.includes('Transferencia');
  if (needsFolio && (!data.folio || data.folio.trim() === '')) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'El folio es obligatorio para pagos con tarjeta o transferencia.',
      path: ['folio'],
    });
  }
});

export const paymentDetailsSchema = z.object({
  payments: z.array(singlePaymentSchema).min(1, "Debe agregar al menos un método de pago."),
  /** Cuando el anticipo excede el total al entregar: método y folio opcional para devolver la diferencia. */
  refundMethod: z.enum(DEPOSIT_PAYMENT_METHODS).optional(),
  refundFolio: z.string().optional(),
  nextServiceInfo: z.object({
    date: z.date().nullable().optional(),
    mileage: z.coerce.number().nullable().optional(),
  }).optional(),
});

export type PaymentDetailsFormValues = z.infer<typeof paymentDetailsSchema>;
