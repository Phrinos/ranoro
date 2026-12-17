import { z } from "zod";
import { dayKeyFromPickerDate } from "@/lib/date-mx";
import { PURCHASE_PAYMENT_METHODS, isCreditPurchaseMethod } from "@/lib/pos/purchase-math";

export const registerPurchaseSchema = z
  .object({
    supplierId: z.string().min(1, "El proveedor es obligatorio"),
    invoiceId: z.string().optional(),
    purchaseDate: z.coerce.date(),
    items: z
      .array(
        z.object({
          inventoryItemId: z.string().min(1),
          itemName: z.string(),
          quantity: z.number().min(0.001, "La cantidad debe ser mayor a 0"),
          purchasePrice: z.number().min(0, "El costo no puede ser negativo"),
          /** Vacío = no cambia el precio de venta del artículo (POS-V06). */
          sellingPrice: z.number().min(0, "El precio de venta no puede ser negativo").optional(),
        }),
      )
      .min(1, "Agrega al menos un artículo"),
    paymentMethod: z.enum(PURCHASE_PAYMENT_METHODS, { message: "Seleccione un método de pago" }),
    dueDate: z.date().optional(),
    invoiceTotal: z.number().optional(),
    taxes: z.number().min(0, "El IVA no puede ser negativo").optional(),
    note: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!isCreditPurchaseMethod(data.paymentMethod)) return;
    if (!data.dueDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Una compra a crédito necesita fecha de vencimiento.", path: ["dueDate"] });
      return;
    }
    if (dayKeyFromPickerDate(data.dueDate) < dayKeyFromPickerDate(data.purchaseDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "El vencimiento no puede ser anterior a la fecha de compra.",
        path: ["dueDate"],
      });
    }
  });

export type RegisterPurchaseFormValues = z.infer<typeof registerPurchaseSchema>;
