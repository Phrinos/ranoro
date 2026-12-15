// src/lib/site/json-ld.ts
// JSON-LD del sitio público (Corte 8): un grafo con @id estables, armado desde BUSINESS, PROMO y los textos visibles.
// Un dato en null se omite (D3, D10): nada aparece aquí que la página no muestre. Módulo neutro y testeable.
import { BUSINESS, PROMO, mapsPlaceQuery, mapsSearchUrl } from '../constants/business';
import { FAQS, PROMO_CONDITIONS_TEXT, type Faq } from './content';

const SITE = BUSINESS.siteUrl;
export const BUSINESS_ID = `${SITE}/#taller`;
export const WEBSITE_ID = `${SITE}/#sitio`;
export const LOGO_PATH = '/brand/ranoro-logo.png';
export const OG_IMAGE_PATH = '/opengraph-image';

const SCHEMA_DAYS = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
} as const;

type JsonLdNode = Record<string, unknown>;

/** Quita las llaves con null, undefined, '' o arreglos vacíos, también anidadas. */
export function compact<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => compact(item)).filter((item) => !isEmpty(item)) as T;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, compact(item)] as const)
      .filter(([, item]) => !isEmpty(item));
    return Object.fromEntries(entries) as T;
  }
  return value;
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

export interface BusinessJsonLdInput {
  /** Teléfono en E.164 con «+», o null mientras no haya (D3). */
  telephone: string | null;
}

export function businessNode({ telephone }: BusinessJsonLdInput): JsonLdNode {
  const { address, hours, social, email, name } = BUSINESS;
  return compact({
    '@type': 'AutoBodyShop',
    '@id': BUSINESS_ID,
    name,
    description: `Taller de enderezado y pintura en ${address.city}, ${address.stateAbbr}`,
    url: `${SITE}/`,
    logo: `${SITE}${LOGO_PATH}`,
    image: `${SITE}${OG_IMAGE_PATH}`,
    telephone,
    email,
    address: {
      '@type': 'PostalAddress',
      streetAddress: address.street,
      addressLocality: address.city,
      addressRegion: address.state,
      postalCode: address.postalCode,
      addressCountry: address.country,
    },
    hasMap: mapsSearchUrl(mapsPlaceQuery()),
    areaServed: { '@type': 'City', name: address.city },
    openingHours: hours.schemaOrg,
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: hours.days.map((day) => SCHEMA_DAYS[day]),
        opens: hours.opens,
        closes: hours.closes,
      },
    ],
    currenciesAccepted: PROMO.currency,
    sameAs: [social.facebook, social.instagram],
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'Enderezado y pintura',
      itemListElement: [promoOffer()],
    },
  });
}

export function promoOffer(): JsonLdNode {
  return {
    '@type': 'Offer',
    name: `Reparación y pintura por pieza`,
    description: PROMO_CONDITIONS_TEXT,
    url: `${SITE}/promocion`,
    price: String(PROMO.pricePerPanelMXN),
    priceCurrency: PROMO.currency,
    priceSpecification: {
      '@type': 'UnitPriceSpecification',
      price: PROMO.pricePerPanelMXN,
      priceCurrency: PROMO.currency,
      valueAddedTaxIncluded: PROMO.ivaIncluded,
      unitText: PROMO.unit,
    },
    itemOffered: {
      '@type': 'Service',
      name: 'Enderezado y pintura por pieza',
      serviceType: 'Enderezado y pintura automotriz',
      provider: { '@id': BUSINESS_ID },
      areaServed: { '@type': 'City', name: BUSINESS.address.city },
    },
    seller: { '@id': BUSINESS_ID },
  };
}

export function websiteNode(): JsonLdNode {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: `${SITE}/`,
    name: BUSINESS.name,
    inLanguage: 'es-MX',
    publisher: { '@id': BUSINESS_ID },
  };
}

/** El grafo que llevan todas las páginas del sitio (layout de `(site)`). */
export function siteGraph(input: BusinessJsonLdInput): JsonLdNode {
  return { '@context': 'https://schema.org', '@graph': [businessNode(input), websiteNode()] };
}

export function faqPageGraph(faqs: readonly Faq[] = FAQS): JsonLdNode {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${SITE}/preguntas-frecuentes#faq`,
    url: `${SITE}/preguntas-frecuentes`,
    inLanguage: 'es-MX',
    isPartOf: { '@id': WEBSITE_ID },
    about: { '@id': BUSINESS_ID },
    mainEntity: faqs.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

export function breadcrumbGraph(trail: ReadonlyArray<{ name: string; path: string }>): JsonLdNode {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.name,
      item: `${SITE}${crumb.path === '/' ? '/' : crumb.path}`,
    })),
  };
}

/** Para `<script type="application/ld+json">`: escapa `<` para que un texto no pueda cerrar el script. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** El servicio de enderezado y pintura con su precio visible (página /enderezado-y-pintura). */
export function serviceGraph(): JsonLdNode {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    '@id': `${SITE}/enderezado-y-pintura#servicio`,
    name: 'Enderezado y pintura por pieza',
    serviceType: 'Enderezado y pintura automotriz',
    url: `${SITE}/enderezado-y-pintura`,
    provider: { '@id': BUSINESS_ID },
    areaServed: { '@type': 'City', name: BUSINESS.address.city },
    offers: promoOffer(),
  };
}

/** La promoción como Offer independiente (página /promocion). */
export function offerGraph(): JsonLdNode {
  return { '@context': 'https://schema.org', '@id': `${SITE}/promocion#oferta`, ...promoOffer() };
}
