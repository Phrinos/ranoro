// src/lib/workshop/forms.ts
// Esquemas de los formularios de Opciones › Mi Taller y › Ticket. En el formulario los textos opcionales son '' y en
// Firestore son null: la conversión vive aquí, en un solo lugar.

import * as z from 'zod';
import { normalizePhone } from '@/lib/constants/business';
import {
  CONTACT_FIELDS,
  PROFILE_FIELDS,
  TICKET_LAYOUT_LIMITS,
  readOptionalText,
  type TicketLayout,
  type WorkshopConfig,
  type WorkshopContact,
  type WorkshopFeatures,
  type WorkshopProfile,
} from './config';

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const isValidLogoUrl = (value: string) => value.startsWith('/') || isHttpUrl(value);

const optionalText = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`);
const optionalPhone = z
  .string()
  .trim()
  .refine((value) => !value || normalizePhone(value) !== null, 'Escribe el número a 10 dígitos, con lada.');
const optionalUrl = z
  .string()
  .trim()
  .refine((value) => !value || isHttpUrl(value), 'Escribe la dirección completa (https://…).');
const optionalEmail = z
  .string()
  .trim()
  .refine((value) => !value || z.email().safeParse(value).success, 'Escribe un correo válido.');

export const workshopProfileFormSchema = z.object({
  name: z.string().trim().min(1, 'El nombre del taller es obligatorio.').max(80, 'Máximo 80 caracteres.'),
  logoUrl: z
    .string()
    .trim()
    .min(1, 'Ingresa una URL o sube una imagen.')
    .refine(isValidLogoUrl, 'Ingresa una URL válida o sube una imagen.'),
  phone: optionalPhone,
  whatsapp: optionalPhone,
  email: optionalEmail,
  addressLine1: z.string().trim().min(5, 'La dirección es obligatoria.').max(120, 'Máximo 120 caracteres.'),
  addressLine2: optionalText(120),
  cityState: optionalText(80),
  googleMapsUrl: optionalUrl,
  facebookUrl: optionalUrl,
  instagramUrl: optionalUrl,
  features: z.object({ mecanica: z.boolean(), facturacion: z.boolean() }),
  contactPersonName: optionalText(120),
  contactPersonPhone: optionalText(40),
  contactPersonRole: optionalText(80),
});

export type WorkshopProfileFormValues = z.infer<typeof workshopProfileFormSchema>;

export function profileFormValues(config: WorkshopConfig, contact: WorkshopContact): WorkshopProfileFormValues {
  return {
    name: config.name,
    logoUrl: config.logoUrl,
    phone: config.phone ?? '',
    whatsapp: config.whatsapp ?? '',
    email: config.email ?? '',
    addressLine1: config.addressLine1,
    addressLine2: config.addressLine2 ?? '',
    cityState: config.cityState ?? '',
    googleMapsUrl: config.googleMapsUrl ?? '',
    facebookUrl: config.facebookUrl ?? '',
    instagramUrl: config.instagramUrl ?? '',
    features: { ...config.features },
    contactPersonName: contact.contactPersonName ?? '',
    contactPersonPhone: contact.contactPersonPhone ?? '',
    contactPersonRole: contact.contactPersonRole ?? '',
  };
}

export function profileFromForm(values: WorkshopProfileFormValues): {
  profile: WorkshopProfile;
  features: WorkshopFeatures;
  contact: WorkshopContact;
} {
  const text = (value: string) => readOptionalText(value) ?? null;
  const profile = {} as WorkshopProfile;
  for (const key of PROFILE_FIELDS) {
    if (key === 'name' || key === 'logoUrl' || key === 'addressLine1') profile[key] = values[key].trim();
    else profile[key] = text(values[key]);
  }
  const contact = {} as WorkshopContact;
  for (const key of CONTACT_FIELDS) contact[key] = text(values[key]);
  return { profile, features: { ...values.features }, contact };
}

const layoutNumber = (key: keyof typeof TICKET_LAYOUT_LIMITS) => {
  const [min, max] = TICKET_LAYOUT_LIMITS[key];
  return z.coerce.number().int('Usa un número entero.').min(min, `Mínimo ${min}.`).max(max, `Máximo ${max}.`);
};

export const ticketLayoutFormSchema = z.object({
  logoWidth: layoutNumber('logoWidth'),
  headerFontSize: layoutNumber('headerFontSize'),
  bodyFontSize: layoutNumber('bodyFontSize'),
  itemsFontSize: layoutNumber('itemsFontSize'),
  totalsFontSize: layoutNumber('totalsFontSize'),
  footerFontSize: layoutNumber('footerFontSize'),
  blankLinesTop: layoutNumber('blankLinesTop'),
  blankLinesBottom: layoutNumber('blankLinesBottom'),
  nameBold: z.boolean(),
  phoneBold: z.boolean(),
  addressLine1Bold: z.boolean(),
  addressLine2Bold: z.boolean(),
  cityStateBold: z.boolean(),
  footerLine1: optionalText(120),
  footerLine1Bold: z.boolean(),
  footerLine2: optionalText(160),
  footerLine2Bold: z.boolean(),
  fixedFooterText: optionalText(300),
  fixedFooterTextBold: z.boolean(),
});

export type TicketLayoutFormInput = z.input<typeof ticketLayoutFormSchema>;
export type TicketLayoutFormValues = z.output<typeof ticketLayoutFormSchema>;

export function ticketLayoutFormValues(config: TicketLayout): TicketLayoutFormValues {
  return {
    logoWidth: config.logoWidth,
    headerFontSize: config.headerFontSize,
    bodyFontSize: config.bodyFontSize,
    itemsFontSize: config.itemsFontSize,
    totalsFontSize: config.totalsFontSize,
    footerFontSize: config.footerFontSize,
    blankLinesTop: config.blankLinesTop,
    blankLinesBottom: config.blankLinesBottom,
    nameBold: config.nameBold,
    phoneBold: config.phoneBold,
    addressLine1Bold: config.addressLine1Bold,
    addressLine2Bold: config.addressLine2Bold,
    cityStateBold: config.cityStateBold,
    footerLine1: config.footerLine1 ?? '',
    footerLine1Bold: config.footerLine1Bold,
    footerLine2: config.footerLine2 ?? '',
    footerLine2Bold: config.footerLine2Bold,
    fixedFooterText: config.fixedFooterText ?? '',
    fixedFooterTextBold: config.fixedFooterTextBold,
  };
}

export function ticketLayoutFromForm(values: TicketLayoutFormValues): TicketLayout {
  const text = (value: string) => readOptionalText(value) ?? null;
  return {
    ...values,
    footerLine1: text(values.footerLine1),
    footerLine2: text(values.footerLine2),
    fixedFooterText: text(values.fixedFooterText),
  };
}
