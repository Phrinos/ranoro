// src/schemas/pos-form-schema.ts
import * as z from 'zod';
import { PAYMENT_METHODS } from '@/types';
import { isOfferedPaymentMethod } from '@/lib/finance-metrics';
import { normalizePhone } from '@/lib/constants/business';
import { PosError } from '@/lib/pos/errors';
import { isWalkInCustomer, needsPaymentFolio, saleTotals, settleSalePayments } from '@/lib/pos/sale-math';

const saleItemSchema = z.object({
  inventoryItemId: z.string().min(1, 'Seleccione un artículo.'),
  itemName: z.string(),
  quantity: z.coerce.number().min(0.001, 'La cantidad debe ser mayor a 0.'),
  /** Precio unitario al cliente, con IVA. */
  unitPrice: z.coerce.number().min(0, 'El precio no puede ser negativo.'),
  /** cantidad × precio; la venta lo recalcula al guardar. */
  totalPrice: z.coerce.number().optional(),
  isService: z.boolean().optional(),
});

const paymentSchema = z.object({
  method: z.enum(PAYMENT_METHODS).refine(isOfferedPaymentMethod, 'Ese plazo ya no se ofrece: solo 3 y 6 MSI.'),
  amount: z.coerce.number().min(0.01, 'El monto debe ser mayor a cero.').optional(),
  folio: z.string().optional(),
});

/**
 * Las mismas reglas que aplica `saleService.registerSale` (src/lib/pos/sale-math.ts): total = Σ cantidad × precio, los
 * pagos lo cubren y solo el efectivo da cambio; tarjeta y transferencia llevan folio; el crédito pide nombre.
 */
export const posFormSchema = z
  .object({
    items: z.array(saleItemSchema).min(1, 'Debe agregar al menos un artículo a la venta.'),
    customerName: z.string().optional(),
    customerPhone: z
      .string()
      .optional()
      .refine((v) => !v?.trim() || normalizePhone(v) !== null, 'El teléfono debe tener 10 dígitos.'),
    payments: z.array(paymentSchema).min(1, 'Debe agregar al menos un método de pago.'),
  })
  .superRefine((data, ctx) => {
    data.payments.forEach((payment, index) => {
      if (needsPaymentFolio(payment.method) && !payment.folio?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'El folio/referencia es obligatorio para este método de pago.', path: [`payments.${index}.folio`] });
      }
    });
    if (data.payments.some((p) => p.method === 'Crédito' && (p.amount ?? 0) > 0) && isWalkInCustomer(data.customerName)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Para vender a crédito escribe el nombre del cliente.', path: ['customerName'] });
    }
    try {
      settleSalePayments(data.payments, saleTotals(data.items).total);
    } catch (e) {
      if (!(e instanceof PosError)) throw e;
      if (e.code === 'PAYMENT_MISMATCH') ctx.addIssue({ code: z.ZodIssueCode.custom, message: e.message, path: ['payments'] });
    }
  });

export type POSFormValues = z.infer<typeof posFormSchema>;
