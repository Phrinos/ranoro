// src/lib/site/content.ts
// Redacción y estructura del sitio público (Corte 8). Los datos del negocio salen de business.ts y del catálogo de
// bodywork.ts (regla 9 del plan): aquí solo vive el texto que los envuelve. Módulo neutro (sin 'use client' ni
// server-only): lo usan las páginas, el sitemap, llms.txt, el JSON-LD y las pruebas.
import { BUSINESS, DEPOSIT, PROMO, formatBusinessAddress } from '../constants/business';
import { BODY_PANELS, BODYWORK_STAGES, TREATMENTS, type BodyworkStageId } from '../bodywork';

/** Fecha de los textos del sitio y de los legales: el sitemap la publica como lastModified (no `new Date()`). */
export const SITE_UPDATED_AT = '2026-12-15';

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface SitePage {
  path: string;
  label: string;
  inNav: boolean;
  priority: number;
  changeFrequency: 'weekly' | 'monthly' | 'yearly';
}

export const SITE_PAGES = [
  { path: '/', label: 'Inicio', inNav: false, priority: 1, changeFrequency: 'monthly' },
  { path: '/enderezado-y-pintura', label: 'Enderezado y pintura', inNav: true, priority: 0.9, changeFrequency: 'monthly' },
  { path: '/promocion', label: 'Promoción', inNav: true, priority: 0.9, changeFrequency: 'monthly' },
  { path: '/proceso', label: 'Proceso', inNav: true, priority: 0.8, changeFrequency: 'monthly' },
  { path: '/ubicacion', label: 'Ubicación', inNav: true, priority: 0.8, changeFrequency: 'monthly' },
  { path: '/preguntas-frecuentes', label: 'Preguntas frecuentes', inNav: true, priority: 0.7, changeFrequency: 'monthly' },
  { path: '/cotiza', label: 'Cotiza con fotos', inNav: false, priority: 0.9, changeFrequency: 'monthly' },
  { path: '/legal/privacidad', label: 'Aviso de privacidad', inNav: false, priority: 0.3, changeFrequency: 'yearly' },
  { path: '/legal/terminos', label: 'Términos y condiciones', inNav: false, priority: 0.3, changeFrequency: 'yearly' },
] as const satisfies ReadonlyArray<SitePage>;

export type SitePath = (typeof SITE_PAGES)[number]['path'];

export const MAIN_NAV = SITE_PAGES.filter((page) => page.inNav).map(({ path, label }) => ({ href: path, label }));

export function sitePageLabel(path: SitePath): string {
  return SITE_PAGES.find((page) => page.path === path)?.label ?? '';
}

// ── Promoción (D7) y plazo (D8) ────────────────────────────────────────────────────────────────────────────────────

/** «$2,000»: sin centavos, como lo anuncia el taller. */
export const PROMO_PRICE_TEXT = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: PROMO.currency,
  maximumFractionDigits: 0,
}).format(PROMO.pricePerPanelMXN);

export const PROMO_LINE = `${PROMO_PRICE_TEXT} por ${PROMO.unit}, IVA incluido`;

/** Texto alternativo de la imagen para compartir (src/app/opengraph-image.tsx). */
export const OG_IMAGE_ALT = `${BUSINESS.name}: enderezado y pintura en ${BUSINESS.address.city}. ${PROMO_LINE}.`;
export const PROMO_CONDITIONS_TEXT = PROMO.conditions.join(' ');

export const PROMISE_DAYS_TEXT = `${PROMO.maxBusinessDays} días hábiles o menos`;
/** D8 (reescrita el 15-dic): el plazo cuenta desde el ingreso, con la pintura y las piezas ya listas. */
export const PROMISE_START_TEXT = 'contados desde que tu vehículo ingresa al taller, con la pintura y las piezas listas';
export const BUSINESS_DAYS_RULE = 'De lunes a sábado, sin contar días de descanso obligatorio ni cierres del taller.';

export const HOURS_TEXT = `${capitalize(BUSINESS.hours.text)}.`;

export const DEPOSIT_TEXT = `${DEPOSIT.percent} %`;
/** D31, en palabras del sitio. */
export const CANCELLATION_TEXT =
  'Si cancelas antes de que pidamos tu pintura, te devolvemos el anticipo completo. Si la pintura ya se pidió, el anticipo no se devuelve, porque se preparó para el color de tu auto.';

export const WARRANTY_TEXT = `${BUSINESS.warranty.months} meses de garantía en ${BUSINESS.warranty.coverage}`;

/** Lo que la promoción no cubre, tomado del catálogo de tratamientos. */
export const PROMO_EXCLUSIONS = TREATMENTS.filter((treatment) => !treatment.promoEligible).map(({ id, label, description }) => ({
  id,
  label,
  description,
}));

/** Piezas del catálogo sin lado (izquierda/derecha) ni repetidos: «Puerta delantera», «Cofre»… */
export const PANEL_EXAMPLES: readonly string[] = [
  ...new Set(
    BODY_PANELS.filter((panel) => panel.id !== 'other').map((panel) => panel.label.replace(/\s+(izquierd[ao]|derech[ao])$/i, '')),
  ),
];

// ── Proceso: el camino previo (D8, D30–D32) y las etapas del taller (D27) ──────────────────────────────────────────

export interface ProcessStep {
  title: string;
  text: string;
}

export const PATH_STEPS: readonly ProcessStep[] = [
  {
    title: 'Cotiza',
    text: 'Mándanos fotos del daño y dinos qué piezas están afectadas, o ven al taller. Cotizamos pieza por pieza.',
  },
  {
    title: 'Valoración y anticipo',
    text: `En la cita de valoración revisamos el color y las piezas, confirmamos tu cotización y dejas un anticipo del ${DEPOSIT_TEXT} del total.`,
  },
  {
    title: 'Pintura y piezas',
    text: 'Con el anticipo mandamos preparar la pintura de tu color y pedimos las piezas que haya que reemplazar.',
  },
  {
    title: 'Cita de ingreso',
    text: 'Cuando la pintura y las piezas están listas, te proponemos la fecha de ingreso y tú la confirmas desde el enlace de tu orden.',
  },
  {
    title: 'Reparación',
    text: `${PROMISE_DAYS_TEXT} ${PROMISE_START_TEXT}. Ves cada etapa y la fecha compromiso desde tu celular.`,
  },
  {
    title: 'Entrega',
    text: `Revisamos el trabajo contigo, pagas el saldo (el total menos el anticipo) y te llevas tu auto con ${WARRANTY_TEXT}.`,
  },
];

const STAGE_TEXT: Record<BodyworkStageId, string> = {
  reception: 'Registramos el estado de tu vehículo y cada pieza a reparar.',
  appraisal: 'Confirmamos el daño de cada pieza antes de desarmar.',
  disassembly: 'Retiramos lo necesario para trabajar limpio.',
  straightening: 'Devolvemos la lámina a su forma original.',
  preparation: 'Lijado, primer y sellado de la superficie.',
  paint: 'Aplicamos la pintura preparada para el color de tu auto.',
  polish: 'Emparejamos el acabado y le devolvemos el brillo.',
  assembly: 'Colocamos cada pieza en su lugar.',
  wash: 'Lavamos tu vehículo antes de entregarlo.',
  delivery: 'Revisión final contigo y entrega.',
};

export const STAGES = BODYWORK_STAGES.map((stage) => ({ id: stage.id, label: stage.label, text: STAGE_TEXT[stage.id] }));

// ── Servicio ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type AmbientImageId =
  | 'ambiente-hero'
  | 'ambiente-promo-pieza'
  | 'ambiente-cabina-pintura'
  | 'ambiente-proceso-taller'
  | 'ambiente-valoracion'
  | 'ambiente-enderezado'
  | 'ambiente-preparacion'
  | 'ambiente-igualado-color'
  | 'ambiente-pulido'
  | 'ambiente-pieza-terminada';

/** Fotos de ambiente ilustrativas del taller (D10); el pie del sitio indica que son ilustrativas. */
export const AMBIENT_IMAGES: Record<AmbientImageId, { src: string; width: number; height: number }> = {
  'ambiente-hero': { src: '/images/sitio/hero-taller-v2.webp', width: 1600, height: 900 },
  'ambiente-promo-pieza': { src: '/images/sitio/promo-pieza-v2.webp', width: 1600, height: 900 },
  'ambiente-cabina-pintura': { src: '/images/sitio/cabina-pintura-v2.webp', width: 1600, height: 900 },
  'ambiente-proceso-taller': { src: '/images/sitio/proceso-taller-v2.webp', width: 1600, height: 900 },
  'ambiente-valoracion': { src: '/images/sitio/valoracion-taller-v2.webp', width: 1600, height: 900 },
  'ambiente-enderezado': { src: '/images/sitio/ambiente-enderezado-v1.webp', width: 1200, height: 900 },
  'ambiente-preparacion': { src: '/images/sitio/ambiente-preparacion-v1.webp', width: 1200, height: 900 },
  'ambiente-igualado-color': { src: '/images/sitio/ambiente-igualado-color-v1.webp', width: 1200, height: 900 },
  'ambiente-pulido': { src: '/images/sitio/ambiente-pulido-v1.webp', width: 1200, height: 900 },
  'ambiente-pieza-terminada': { src: '/images/sitio/ambiente-pieza-terminada-v1.webp', width: 1672, height: 941 },
};

export interface ServiceBlock {
  title: string;
  text: string;
  image: AmbientImageId;
  imageAlt: string;
}

export const SERVICE_BLOCKS: readonly ServiceBlock[] = [
  {
    title: 'Enderezado',
    text: 'Reparamos golpes y abolladuras para devolver la lámina a su forma original, pieza por pieza.',
    image: 'ambiente-enderezado',
    imageAlt: 'Manos con guantes enderezando con martillo una salpicadera abollada',
  },
  {
    title: 'Preparación',
    text: 'Lijamos, aplicamos primer y sellamos la superficie para que la pintura quede pareja.',
    image: 'ambiente-preparacion',
    imageAlt: 'Lijadora sobre una pieza con primer gris y cinta de enmascarar',
  },
  {
    title: 'Pintura e igualado de color',
    text: 'En la valoración revisamos el color de tu auto y mandamos preparar la pintura para igualarlo.',
    image: 'ambiente-igualado-color',
    imageAlt: 'Muestras de color rojo junto a la lámina de un auto para comparar el tono',
  },
  {
    title: 'Pulido y armado',
    text: 'Emparejamos el acabado, colocamos cada pieza en su lugar y lavamos tu vehículo antes de entregarlo.',
    image: 'ambiente-pulido',
    imageAlt: 'Pulidora sobre el cofre de un auto recién pintado que refleja las lámparas del taller',
  },
];

// ── Preguntas frecuentes (visibles en /preguntas-frecuentes y en su FAQPage) ───────────────────────────────────────

export interface Faq {
  question: string;
  answer: string;
}

export const FAQS: readonly Faq[] = [
  {
    question: '¿Cuánto cuesta reparar y pintar una pieza?',
    answer: `${PROMO_LINE}. El precio es por pieza, así que sabes cuánto pagas antes de empezar. ${PROMO_CONDITIONS_TEXT}`,
  },
  {
    question: '¿Qué cuenta como una pieza?',
    answer: `Cada parte de la carrocería que se repara y se pinta por separado, por ejemplo: ${PANEL_EXAMPLES.slice(0, 6)
      .map((label) => label.toLowerCase())
      .join(', ')}.`,
  },
  {
    question: '¿Qué no incluye la promoción?',
    answer: `${PROMO_EXCLUSIONS.map((item) => `${item.label}: ${item.description.replace(/\.$/, '').toLowerCase()}`).join('; ')}. Esos trabajos se cotizan aparte, y toda cotización está sujeta a valoración en taller.`,
  },
  {
    question: '¿Cuánto tarda la reparación?',
    answer: `${capitalize(PROMISE_DAYS_TEXT)}, ${PROMISE_START_TEXT}. ${BUSINESS_DAYS_RULE} La fecha compromiso queda fija y solo cambia por un motivo que se registra en tu orden.`,
  },
  {
    question: '¿Por qué se deja un anticipo?',
    answer: `En la cita de valoración dejas un anticipo del ${DEPOSIT_TEXT} del total de tu orden. Con él mandamos preparar tu pintura y pedimos las piezas. Al entregarte el vehículo pagas el saldo: el total menos el anticipo.`,
  },
  {
    question: '¿Qué pasa si cancelo?',
    answer: CANCELLATION_TEXT,
  },
  {
    question: '¿Cuándo entra mi auto al taller?',
    answer:
      'Cuando la pintura y las piezas están listas, el taller te propone la fecha de ingreso y tú la confirmas desde el enlace de tu orden. Si no te queda, la rechazas y te proponemos otra.',
  },
  {
    question: '¿Qué garantía tiene el trabajo?',
    answer: `${capitalize(WARRANTY_TEXT)}, sobre los trabajos anotados en tu orden. No cubre daños por accidentes, mal uso ni piezas que otro taller haya intervenido después.`,
  },
  {
    question: '¿Puedo ver el avance de mi auto?',
    answer: 'Sí. Con el enlace de tu orden ves en qué etapa va tu vehículo y su fecha compromiso de entrega.',
  },
  {
    question: '¿Hacen mecánica?',
    answer: 'Por ahora solo hacemos enderezado y pintura.',
  },
  {
    question: '¿Dónde están y en qué horario atienden?',
    answer: `En ${formatBusinessAddress()} ${capitalize(BUSINESS.hours.text)}.`,
  },
];
