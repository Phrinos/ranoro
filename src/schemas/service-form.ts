
import { z } from 'zod';

const supplySchema = z.object({
  supplyId: z.string().optional(),
  supplyName: z.string(),
  quantity: z.number(),
  unitPrice: z.number(), // Costo para el taller
  unitType: z.string().optional(),
  isService: z.boolean().optional(),
  sellingPrice: z.number().optional(), // Precio de venta del insumo (si se vende por separado)
}).passthrough();


const ITEM_TYPE_REQUIRED = 'Selecciona el tipo de servicio.';
const ITEM_DESCRIPTION_REQUIRED = 'Escribe la descripción del trabajo.';

// Una partida sin tipo o sin descripción bloquea el guardado con mensaje: nunca se descarta en silencio.
const requiredText = (message: string) =>
  z.string({ error: message }).refine((v) => v.trim() !== '', { message });

const serviceItemSchema = z.object({
  id: z.string().optional(),
  name: requiredText(ITEM_TYPE_REQUIRED), // Tipo de servicio (ej: Hojalatería, Pintura)
  itemName: requiredText(ITEM_DESCRIPTION_REQUIRED), // Descripción del trabajo
  sellingPrice: z.coerce.number().min(0, 'El precio debe ser un número positivo.'),
  isNew: z.boolean().optional(),
  suppliesUsed: z.array(supplySchema).optional(),
  notes: z.string().optional(), // Notas/detalles del trabajo individual
}).passthrough(); // Allow extra fields

const photoReportSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  photos: z.array(z.string()),
  category: z.enum(['reception', 'service']).optional().default('service'),
}).passthrough(); // Los reportes viejos traen `id`, `date` y otros: guardar no debe quitárselos.

const paymentSchema = z.object({
    amount: z.number().optional(),
}).passthrough();

export const serviceFormSchema = z.object({
  id: z.string().optional(),
  publicId: z.string().optional(),
  status: z.enum(["Cotizacion", "Agendado", "En Taller", "Entregado", "Cancelado", "Proveedor Externo"]).default("Cotizacion"),
  serviceDate: z.date(),
  customerName: z.string().min(1, "El nombre del cliente es obligatorio."),
  serviceAdvisorId: z.string().optional().default(""),
  serviceAdvisorName: z.string().optional().default(""),
  serviceAdvisorSignatureDataUrl: z.string().nullable().optional(),
  technicianId: z.string().optional().default(""),
  technicianName: z.string().optional().default(""),
  technicianSignatureDataUrl: z.string().nullable().optional(),
  vehicleId: z.string().min(1, "Debe seleccionar un vehículo."),
  mileage: z.preprocess(
    (v) => (v === null || v === undefined || v === '' ? null : Number(v)),
    z.number().nullable().optional()
  ),
  customerComplaints: z.string().optional(),
  recommendations: z.string().optional(),
  serviceItems: z.array(serviceItemSchema).min(1, 'Debe añadir al menos un trabajo o servicio.'),
  notes: z.string().optional(),
  totalCost: z.coerce.number().optional(),
  customerSignatureReception: z.string().nullable().optional(),
  customerSignatureDelivery: z.string().nullable().optional(),
  photoReports: z.array(photoReportSchema).optional(),
  // Solo lectura en el editor: los pagos se capturan al cobrar. La regla de dinero (no entregar sin cobrar, no descuadrar
  // una orden cobrada) depende de lo guardado antes y vive en `editorMoneyGuard` (src/lib/service-record.ts).
  payments: z.array(paymentSchema).optional(),
}).passthrough();


/**
 * Mínimo para autoguardar (SRV-32): vehículo y cada partida con tipo y descripción. Mientras no se cumpla, el
 * autoguardado espera y nada llega a Firestore; el guardado explícito valida con `serviceFormSchema`.
 */
export const serviceAutosaveSchema = z
  .object({
    vehicleId: z.string().refine((v) => v.trim() !== ''),
    serviceItems: z
      .array(z.object({ name: requiredText(ITEM_TYPE_REQUIRED), itemName: requiredText(ITEM_DESCRIPTION_REQUIRED) }).passthrough())
      .min(1),
  })
  .passthrough();

type _ServiceFormValuesRaw = z.infer<typeof serviceFormSchema>;

type WithoutIndexSignature<T> = {
  [K in keyof T as string extends K
    ? never
    : number extends K
      ? never
      : symbol extends K
        ? never
        : K]: T[K]
};

export type ServiceFormValues = WithoutIndexSignature<_ServiceFormValuesRaw>;
export type ServiceItem = z.infer<typeof serviceItemSchema>;
export type PhotoReport = z.infer<typeof photoReportSchema>;
