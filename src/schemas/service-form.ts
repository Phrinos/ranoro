
import { z } from 'zod';
import type { NextServiceInfo } from '@/types';
import { BODY_PANELS, BODYWORK_STAGES, TREATMENTS, isPromoEligible } from '@/lib/bodywork';
import { SUPPLY_STATUSES } from '@/lib/bodywork-flow';
import { PROMO } from '@/lib/constants/business';

const supplySchema = z.object({
  supplyId: z.string().optional(),
  supplyName: z.string(),
  quantity: z.number(),
  unitPrice: z.number(), // Costo para el taller
  unitCost: z.preprocess((v) => (v == null || v === '' ? undefined : Number(v)), z.number().optional()),
  unitType: z.string().optional(),
  isService: z.boolean().optional(),
  sellingPrice: z.number().optional(), // Precio de venta del insumo (si se vende por separado)
}).passthrough();


const ITEM_TYPE_REQUIRED = 'Selecciona el tipo de servicio.';
const ITEM_DESCRIPTION_REQUIRED = 'Escribe la descripción del trabajo.';

// Una partida sin tipo o sin descripción bloquea el guardado con mensaje: nunca se descarta en silencio.
const requiredText = (message: string) =>
  z.string({ error: message }).refine((v) => v.trim() !== '', { message });

const PANEL_IDS = BODY_PANELS.map((p) => p.id) as [string, ...string[]];
const TREATMENT_IDS = TREATMENTS.map((t) => t.id) as [string, ...string[]];
const STAGE_IDS = BODYWORK_STAGES.map((s) => s.id) as [string, ...string[]];

// '' o null del formulario = sin dato; nunca 0 por accidente (z.coerce convertiría null en 0).
const optionalMoney = z.preprocess(
  (v) => (v === null || v === undefined || v === '' ? null : Number(v)),
  z.number().min(0, 'El precio debe ser un número positivo.').nullable().optional()
);

const serviceItemSchema = z.object({
  id: z.string().optional(),
  name: requiredText(ITEM_TYPE_REQUIRED), // Tipo de servicio; en carrocería, el tratamiento
  itemName: requiredText(ITEM_DESCRIPTION_REQUIRED), // Descripción del trabajo; en carrocería, la pieza
  sellingPrice: z.coerce.number().min(0, 'El precio debe ser un número positivo.'),
  isNew: z.boolean().optional(),
  suppliesUsed: z.array(supplySchema).optional(),
  notes: z.string().optional(), // Notas/detalles del trabajo individual
  // Carrocería (PIVOT-22): pieza, tratamiento, precio sin promoción y si se cobra con la promoción por pieza (D7).
  panel: z.enum(PANEL_IDS).nullable().optional(),
  treatment: z.enum(TREATMENT_IDS).nullable().optional(),
  listPrice: optionalMoney,
  promoApplied: z.boolean().optional(),
  // Partida de reemplazo (Corte 21): la pieza nueva se pide y se recibe antes de proponer el ingreso (D32).
  supplyStatus: z.enum(SUPPLY_STATUSES).optional(),
}).passthrough(); // Allow extra fields

export const PHOTO_CATEGORIES = ['reception', 'service', 'before', 'after'] as const;
export type PhotoCategory = (typeof PHOTO_CATEGORIES)[number];

const photoReportSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  photos: z.array(z.string()),
  category: z.enum(PHOTO_CATEGORIES).optional().default('service'),
  /** Fotos de carrocería: la pieza a la que pertenecen el «antes» y el «después». */
  panel: z.enum(PANEL_IDS).nullable().optional(),
  /** Con `panel: 'other'` puede haber varias partidas: la partida dueña de las fotos. */
  itemId: z.string().nullable().optional(),
}).passthrough(); // Los reportes viejos traen `id`, `date` y otros: guardar no debe quitárselos.

export const BODYWORK_PANEL_REQUIRED = 'Selecciona la pieza.';
export const BODYWORK_TREATMENT_REQUIRED = 'Selecciona el tratamiento.';

const paymentSchema = z.object({
    amount: z.number().optional(),
}).passthrough();

export const serviceFormSchema = z.object({
  id: z.string().optional(),
  publicId: z.string().optional(),
  // «Autorizado» (Corte 21, solo carrocería): anticipo pagado, en espera de pintura y piezas.
  status: z.enum(["Cotizacion", "Agendado", "Autorizado", "En Taller", "Entregado", "Cancelado", "Proveedor Externo"]).default("Cotizacion"),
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
  // Sin línea: orden de antes del pivote (mecánica). Las nuevas toman la de workshopConfig.
  serviceLine: z.enum(['bodywork', 'mechanical']).optional(),
  bodyworkStage: z.enum(STAGE_IDS).optional(),
}).passthrough().superRefine((values, ctx) => {
  // Carrocería: cada partida es una pieza con su tratamiento; la promoción solo en los tratamientos que la admiten y
  // siempre al precio de PROMO (IVA incluido).
  if (values.serviceLine !== 'bodywork') return;
  values.serviceItems.forEach((item, index) => {
    if (!item.panel) ctx.addIssue({ code: 'custom', path: ['serviceItems', index, 'panel'], message: BODYWORK_PANEL_REQUIRED });
    if (!item.treatment) ctx.addIssue({ code: 'custom', path: ['serviceItems', index, 'treatment'], message: BODYWORK_TREATMENT_REQUIRED });
    if (item.promoApplied && !isPromoEligible(item.treatment)) {
      ctx.addIssue({ code: 'custom', path: ['serviceItems', index, 'promoApplied'], message: 'La promoción solo aplica a reparación y pintura.' });
    }
    if (item.promoApplied && Number(item.sellingPrice) !== PROMO.pricePerPanelMXN) {
      ctx.addIssue({
        code: 'custom',
        path: ['serviceItems', index, 'sellingPrice'],
        message: `Con la promoción la pieza cuesta $${PROMO.pricePerPanelMXN.toLocaleString('es-MX')} (IVA incluido).`,
      });
    }
    if (item.listPrice != null && item.listPrice < Number(item.sellingPrice)) {
      ctx.addIssue({
        code: 'custom',
        path: ['serviceItems', index, 'listPrice'],
        message: 'El precio regular no puede ser menor que el precio al cliente.',
      });
    }
  });
});


/**
 * Mínimo para autoguardar (SRV-32): vehículo y cada partida con tipo y descripción. Mientras no se cumpla, el
 * autoguardado espera y nada llega a Firestore; el guardado explícito valida con `serviceFormSchema`.
 */
export const serviceAutosaveSchema = z
  .object({
    vehicleId: z.string().refine((v) => v.trim() !== ''),
    serviceItems: z
      .array(
        z
          .object({
            name: requiredText(ITEM_TYPE_REQUIRED),
            itemName: requiredText(ITEM_DESCRIPTION_REQUIRED),
            // QA c19A H01: sin esto el autoguardado escribía partidas con precio negativo (total -$5).
            sellingPrice: serviceItemSchema.shape.sellingPrice,
          })
          .passthrough()
      )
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

export type ServiceSupply = WithoutIndexSignature<z.infer<typeof supplySchema>>;
export type ServiceItem = Omit<WithoutIndexSignature<z.infer<typeof serviceItemSchema>>, 'suppliesUsed'> & {
  suppliesUsed?: ServiceSupply[];
};
export type PhotoReport = WithoutIndexSignature<z.infer<typeof photoReportSchema>>;

export type ServiceFormValues = Omit<WithoutIndexSignature<_ServiceFormValuesRaw>, 'serviceItems' | 'photoReports'> & {
  serviceItems: ServiceItem[];
  photoReports?: PhotoReport[];
  receptionDateTime?: string | Date | null;
  appointmentDateTime?: string | Date | null;
  subStatus?: string | null;
  nextServiceInfo?: NextServiceInfo | null;
};
