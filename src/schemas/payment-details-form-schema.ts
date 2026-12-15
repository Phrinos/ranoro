// src/schemas/payment-details-form-schema.ts
import { z } from "zod";
import { PAYMENT_METHODS } from "@/types";
import { isOfferedPaymentMethod } from "@/lib/finance-metrics";

const singlePaymentSchema = z.object({
  method: z.enum(PAYMENT_METHODS).refine(isOfferedPaymentMethod, "Ese plazo ya no se ofrece: solo 3 y 6 MSI."),
  amount: z.coerce.number().min(0.01, "El monto debe ser mayor a cero.").optional(),
  folio: z.string().optional(),
}).superRefine((data, ctx) => {
  const needsFolio = data.method.includes('Tarjeta') || data.method.includes('Transferencia');
  if (needsFolio && (!data.folio || data.folio.trim() === '')) {
    ctx.addIssue({ 
      code: z.ZodIssueCode.custom, 
      message: 'El folio es obligatorio para pagos con tarjeta o transferencia.', 
      path: ['folio'] 
    });
  }
});

export const paymentDetailsSchema = z.object({
  payments: z.array(singlePaymentSchema).min(1, "Debe agregar al menos un método de pago."),
  nextServiceInfo: z.object({
    date: z.date().nullable().optional(),
    mileage: z.coerce.number().nullable().optional(),
  }).optional(),
});

export type PaymentDetailsFormValues = z.infer<typeof paymentDetailsSchema>;
