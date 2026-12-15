// Validación de «Cotiza con fotos» en el servidor (la que manda): zod sobre lo que llega del FormData. El formulario solo
// adelanta lo obvio; los mensajes de aquí regresan campo por campo.
import { z } from 'zod';
import { BODY_PANELS } from '@/lib/bodywork';
import { normalizePhone } from '@/lib/constants/business';
import {
  OTHER_PANEL_ID,
  QUOTE_FORM_FIELDS,
  QUOTE_LIMITS,
  type QuoteFieldErrors,
  type QuoteFieldName,
} from './shared';

const PANEL_IDS = BODY_PANELS.map((p) => p.id) as [string, ...string[]];

/** Espacios repetidos y caracteres de control fuera; NFC para que «José» compuesto y descompuesto sean lo mismo. */
export function cleanText(v: unknown): string {
  // \p{Cc} son los caracteres de control; se respetan el salto de línea y el tabulador (que se vuelve espacio).
  return String(v ?? '')
    .normalize('NFC')
    .replace(/[^\P{Cc}\n\t]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

const text = (max: number, message: string) => z.preprocess(cleanText, z.string().max(max, message));
const requiredText = (max: number, required: string, tooLong: string) =>
  z.preprocess(cleanText, z.string().min(1, required).max(max, tooLong));
const optionalText = (max: number, tooLong: string) =>
  z.preprocess((v) => cleanText(v) || null, z.string().max(max, tooLong).nullable());

const currentYear = () => new Date().getFullYear();

export const quoteFieldsSchema = z
  .object({
    name: requiredText(QUOTE_LIMITS.nameMax, 'Escribe tu nombre.', 'El nombre es demasiado largo.').refine(
      (v) => v.length >= 2,
      'Escribe tu nombre.',
    ),
    phone: text(QUOTE_LIMITS.phoneMax, 'Revisa tu teléfono: es demasiado largo.'),
    email: text(QUOTE_LIMITS.emailMax, 'El correo es demasiado largo.'),
    make: requiredText(QUOTE_LIMITS.vehicleFieldMax, 'Escribe la marca.', 'La marca es demasiado larga.'),
    model: requiredText(QUOTE_LIMITS.vehicleFieldMax, 'Escribe el modelo.', 'El modelo es demasiado largo.'),
    year: z.preprocess(
      (v) => {
        const s = cleanText(v);
        return s === '' ? null : Number(s);
      },
      z
        .number({ error: 'Escribe el año con números.' })
        .int('Escribe el año con números.')
        .min(1950, 'Revisa el año.')
        .refine((y) => y <= currentYear() + 1, 'Revisa el año.')
        .nullable(),
    ),
    color: optionalText(QUOTE_LIMITS.vehicleFieldMax, 'El color es demasiado largo.'),
    panels: z
      .array(z.enum(PANEL_IDS, { error: 'Elige piezas de la lista.' }))
      .min(1, 'Marca al menos una pieza dañada.')
      .max(PANEL_IDS.length, 'Elige piezas de la lista.')
      .transform((list) => Array.from(new Set(list))),
    otherPanel: optionalText(QUOTE_LIMITS.otherPanelMax, 'Describe la otra pieza en pocas palabras.'),
    description: optionalText(QUOTE_LIMITS.descriptionMax, `Cuéntanos del daño en ${QUOTE_LIMITS.descriptionMax} caracteres o menos.`),
    consent: z.literal(true, { error: 'Para enviar tu solicitud acepta el aviso de privacidad.' }),
  })
  .superRefine((v, ctx) => {
    const phone = v.phone ? normalizePhone(v.phone) : null;
    if (v.phone && !phone) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Escribe un teléfono de 10 dígitos.' });
    if (v.email && !z.email().safeParse(v.email).success) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'Revisa tu correo.' });
    }
    if (!v.phone && !v.email) {
      ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Déjanos un teléfono o un correo para mandarte tu cotización.' });
    }
    if (v.panels.includes(OTHER_PANEL_ID) && !v.otherPanel) {
      ctx.addIssue({ code: 'custom', path: ['otherPanel'], message: 'Escribe cuál es la otra pieza.' });
    }
  })
  .transform((v) => ({
    customerName: v.name,
    customerPhone: v.phone ? normalizePhone(v.phone) : null,
    customerEmail: v.email ? v.email.toLowerCase() : null,
    vehicle: { make: v.make, model: v.model, year: v.year, color: v.color },
    panels: v.panels,
    otherPanel: v.panels.includes(OTHER_PANEL_ID) ? v.otherPanel : null,
    description: v.description,
  }));

export type QuoteFields = z.output<typeof quoteFieldsSchema>;

/** Lo que trae el FormData, sin los archivos. */
export function quoteFieldsFromFormData(form: FormData): Record<string, unknown> {
  const F = QUOTE_FORM_FIELDS;
  const str = (key: string) => {
    const v = form.get(key);
    return typeof v === 'string' ? v : '';
  };
  return {
    name: str(F.name),
    phone: str(F.phone),
    email: str(F.email),
    make: str(F.make),
    model: str(F.model),
    year: str(F.year),
    color: str(F.color),
    panels: form.getAll(F.panels).filter((v): v is string => typeof v === 'string'),
    otherPanel: str(F.otherPanel),
    description: str(F.description),
    consent: str(F.consent) === 'on' || str(F.consent) === 'true',
  };
}

/** El primer mensaje de cada campo, con los nombres del formulario. */
export function quoteFieldErrors(error: z.ZodError): QuoteFieldErrors {
  const out: QuoteFieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && key in QUOTE_FORM_FIELDS && !out[key as QuoteFieldName]) {
      out[key as QuoteFieldName] = issue.message;
    }
  }
  return out;
}
