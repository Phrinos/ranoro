// src/lib/site/llms.ts
// El /llms.txt del sitio: el mismo contenido de las páginas (business.ts + content.ts) en Markdown, sin inventar nada.
import { BUSINESS, PROMO, formatBusinessAddress } from '../constants/business';
import type { SiteContact } from './contact';
import {
  BUSINESS_DAYS_RULE,
  CANCELLATION_TEXT,
  FAQS,
  HOURS_TEXT,
  PATH_STEPS,
  PROMISE_DAYS_TEXT,
  PROMISE_START_TEXT,
  PROMO_LINE,
  SITE_PAGES,
  WARRANTY_TEXT,
  capitalize,
} from './content';

export function buildLlmsTxt(contact: Pick<SiteContact, 'phoneDisplay' | 'whatsappUrl'>): string {
  const { city, stateAbbr } = BUSINESS.address;
  const contactLines = [
    `- Domicilio: ${formatBusinessAddress()}`,
    `- Horario: ${HOURS_TEXT}`,
    `- Correo: ${BUSINESS.email}`,
    contact.phoneDisplay ? `- Teléfono: ${contact.phoneDisplay}` : null,
    contact.whatsappUrl ? `- WhatsApp: ${contact.whatsappUrl}` : null,
    `- Facebook: ${BUSINESS.social.facebook}`,
    `- Instagram: ${BUSINESS.social.instagram}`,
  ].filter((line): line is string => line !== null);

  const pages = SITE_PAGES.map((page) => `- [${page.label}](${BUSINESS.siteUrl}${page.path === '/' ? '/' : page.path})`);

  return [
    `# ${BUSINESS.name}`,
    '',
    `> Taller de enderezado y pintura en ${city}, ${stateAbbr} ${PROMO_LINE}. ${capitalize(PROMISE_DAYS_TEXT)}, ${PROMISE_START_TEXT}.`,
    '',
    '## Datos del taller',
    ...contactLines,
    `- Garantía: ${capitalize(WARRANTY_TEXT)}.`,
    '- Servicio: solo enderezado y pintura (no hacemos mecánica por ahora).',
    '',
    '## Promoción',
    `- ${PROMO_LINE}.`,
    ...PROMO.conditions.map((condition) => `- ${condition}`),
    '',
    '## Cómo funciona',
    ...PATH_STEPS.map((step, index) => `${index + 1}. **${step.title}.** ${step.text}`),
    '',
    `Plazo: ${BUSINESS_DAYS_RULE}`,
    '',
    `Cancelación: ${CANCELLATION_TEXT}`,
    '',
    '## Preguntas frecuentes',
    ...FAQS.flatMap((faq) => ['', `### ${faq.question}`, faq.answer]),
    '',
    '## Páginas',
    ...pages,
    '',
  ].join('\n');
}
