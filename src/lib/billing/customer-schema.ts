// src/lib/billing/customer-schema.ts
// Datos fiscales del receptor: UN solo esquema para el formulario de /facturar y para la Server Action (BILL-14). El
// servidor guarda y timbra solo lo que sale de aquí, ya normalizado (BILL-10).
import { z } from 'zod';
import { detectarTipoPersona, isCfdiUseAllowed, regimeAllowsPersona } from '../sat-catalogs';

/**
 * Mayúsculas, sin acentos ni diéresis, pero con la Ñ (MUÑOZ, PEÑA) y en NFC: sin el NFC la Ñ queda como «N» más una
 * tilde suelta y el SAT no la reconoce (BILL-10). Espacios repetidos a uno.
 */
export function normalizeFiscalText(value: string): string {
  return value
    .toUpperCase()
    .normalize('NFD')
    .replace(/(?<!N)̃|[̀-̂̄-ͯ]/g, '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

/** RFC sin espacios ni guiones, en mayúsculas y NFC. */
export function normalizeRfc(value: string): string {
  return normalizeFiscalText(value).replace(/[\s-]/g, '');
}

export const billingCustomerSchema = z
  .object({
    // Tope ANTES de normalizar: el portal es público y el cuerpo admite 6 MB (normalizar 3 MB cuesta ~230 ms de CPU).
    rfc: z
      .string()
      .max(40, 'El RFC debe tener 12 o 13 caracteres.')
      .transform(normalizeRfc)
      .pipe(z.string().min(12, 'El RFC debe tener 12 o 13 caracteres.').max(13, 'El RFC debe tener 12 o 13 caracteres.')),
    name: z
      .string()
      .max(300, 'El nombre es demasiado largo.')
      .transform(normalizeFiscalText)
      .pipe(z.string().min(1, 'Escribe el nombre o la razón social.').max(254, 'El nombre es demasiado largo.')),
    email: z.string().max(300, 'El correo es demasiado largo.').trim().toLowerCase().pipe(z.email('Escribe un correo válido.').max(254, 'El correo es demasiado largo.')),
    address: z.object({
      zip: z.string().max(20, 'El código postal son 5 dígitos.').trim().regex(/^\d{5}$/, 'El código postal son 5 dígitos.'),
    }),
    taxSystem: z.string().max(10, 'Elige tu régimen fiscal.').trim().min(1, 'Elige tu régimen fiscal.'),
    cfdiUse: z.string().max(10, 'Elige el uso del CFDI.').trim().min(1, 'Elige el uso del CFDI.'),
  })
  .superRefine((data, ctx) => {
    const persona = detectarTipoPersona(data.rfc);
    if (persona === 'invalido') {
      ctx.addIssue({ code: 'custom', message: 'El formato del RFC no es válido.', path: ['rfc'] });
      return;
    }
    if (!regimeAllowsPersona(data.taxSystem, persona)) {
      ctx.addIssue({
        code: 'custom',
        message: `Ese régimen no corresponde a una persona ${persona === 'moral' ? 'moral' : 'física'}.`,
        path: ['taxSystem'],
      });
      return;
    }
    if (!isCfdiUseAllowed(data.cfdiUse, data.taxSystem)) {
      ctx.addIssue({ code: 'custom', message: 'Ese uso del CFDI no corresponde a tu régimen fiscal.', path: ['cfdiUse'] });
    }
  });

export type BillingCustomerInput = z.input<typeof billingCustomerSchema>;
export type BillingCustomer = z.output<typeof billingCustomerSchema>;
