import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import manifest from '@/app/manifest';
import { BUSINESS, PROMO, mapsPlaceQuery, mapsSearchUrl } from '@/lib/constants/business';
import { FAQS, PATH_STEPS, SITE_PAGES, SITE_UPDATED_AT, STAGES } from '@/lib/site/content';
import { BUSINESS_ID, faqPageGraph, offerGraph, serializeJsonLd, serviceGraph, siteGraph } from '@/lib/site/json-ld';
import { buildLlmsTxt } from '@/lib/site/llms';
import { PRIVATE_PATHS } from '@/lib/site/seo';

const ROOT = path.resolve(import.meta.dirname, '../..');

function filesUnder(target: string): string[] {
  const full = path.join(ROOT, target);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full).flatMap((entry) => filesUnder(path.join(target, entry)));
}

/** Rutas de primer nivel de un grupo de App Router (carpetas que no son privadas ni grupos). */
function routeFolders(group: string): string[] {
  return readdirSync(path.join(ROOT, group), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_') && !entry.name.startsWith('('))
    .map((entry) => entry.name);
}

/** Todos los valores que quedan en el JSON (para buscar nulos o vacíos). */
function leaves(value: unknown, at = '$'): Array<{ at: string; value: unknown }> {
  if (Array.isArray(value)) return value.length ? value.flatMap((item, i) => leaves(item, `${at}[${i}]`)) : [{ at, value }];
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => leaves(item, `${at}.${key}`));
  return [{ at, value }];
}

type Node = Record<string, unknown>;
const graphNode = (type: string, telephone: string | null = null) =>
  (siteGraph({ telephone })['@graph'] as Node[]).find((node) => node['@type'] === type) as Node;

describe('robots.txt', () => {
  const rules = robots().rules;
  const groups = Array.isArray(rules) ? rules : [rules];

  it('tiene un solo grupo `*`: buscadores y bots de IA heredan sus Disallow (WEB-31)', () => {
    expect(groups).toHaveLength(1);
    expect(groups[0].userAgent).toBe('*');
    expect(robots().sitemap).toBe(`${BUSINESS.siteUrl}/sitemap.xml`);
  });

  it('bloquea cada carpeta del panel, el acceso, la API y el portal de órdenes', () => {
    const disallow = groups[0].disallow;
    for (const folder of routeFolders('src/app/(app)')) expect(disallow).toContain(`/${folder}`);
    for (const pathName of ['/login', '/acceso-denegado', '/api/', '/s/']) expect(disallow).toContain(pathName);
  });

  it('no bloquea ninguna página del sitio ni conserva rutas que ya no existen (FLOT-32)', () => {
    for (const blocked of PRIVATE_PATHS) {
      for (const page of SITE_PAGES) {
        if (page.path === '/') continue;
        expect(page.path.startsWith(blocked), `${blocked} bloquea ${page.path}`).toBe(false);
      }
    }
    expect(PRIVATE_PATHS).not.toContain('/flotilla');
  });
});

describe('sitemap.xml', () => {
  const entries = sitemap();

  it('lista exactamente las páginas del sitio, con fecha fija y sin /facturar', () => {
    expect(entries.map((entry) => entry.url)).toEqual(
      SITE_PAGES.map((page) => `${BUSINESS.siteUrl}${page.path === '/' ? '/' : page.path}`),
    );
    for (const entry of entries) expect(entry.lastModified).toBe(SITE_UPDATED_AT);
    expect(entries.some((entry) => entry.url.includes('/facturar'))).toBe(false);
  });

  it('cada página del sitemap existe en src/app/(site)', () => {
    for (const page of SITE_PAGES) {
      const file = page.path === '/' ? 'src/app/(site)/page.tsx' : `src/app/(site)${page.path}/page.tsx`;
      expect(existsSync(path.join(ROOT, file)), file).toBe(true);
    }
  });
});

describe('JSON-LD del taller', () => {
  it('sin teléfono no publica nulos, vacíos ni la llave telephone (D3)', () => {
    const graph = siteGraph({ telephone: null });
    const empty = leaves(graph).filter(({ value }) => value === null || value === undefined || value === '' || Array.isArray(value));
    expect(empty).toEqual([]);
    expect(graphNode('AutoBodyShop')).not.toHaveProperty('telephone');
  });

  it('con teléfono capturado lo publica', () => {
    expect(graphNode('AutoBodyShop', '+526181234567').telephone).toBe('+526181234567');
  });

  it('es un AutoBodyShop de Durango con el horario, las redes y la promo de las decisiones D2, D4, D6 y D7', () => {
    const shop = graphNode('AutoBodyShop');
    expect(shop['@id']).toBe(BUSINESS_ID);
    expect(shop.address).toMatchObject({
      streetAddress: 'Catalino Herrera 205',
      addressLocality: 'Durango',
      postalCode: '34280',
      addressCountry: 'MX',
    });
    expect(shop.openingHours).toBe('Mo-Sa 12:00-20:00');
    expect(shop.hasMap).toBe(mapsSearchUrl(mapsPlaceQuery()));
    expect(shop.sameAs).toEqual(['https://www.facebook.com/ranoromx', 'https://www.instagram.com/ranoromx']);
    const offer = (shop.hasOfferCatalog as { itemListElement: Node[] }).itemListElement[0];
    expect(offer).toMatchObject({ '@type': 'Offer', price: '2000', priceCurrency: 'MXN' });
    expect(offer.priceSpecification).toMatchObject({ price: 2000, valueAddedTaxIncluded: true });
    expect(PROMO.endsAt).toBeNull();
    expect(offer).not.toHaveProperty('priceValidUntil');
  });

  it('el servicio y la oferta apuntan al mismo taller', () => {
    expect(serviceGraph().provider).toEqual({ '@id': BUSINESS_ID });
    expect(offerGraph().seller).toEqual({ '@id': BUSINESS_ID });
  });

  it('FAQPage repite, tal cual y en orden, las preguntas visibles', () => {
    const entities = faqPageGraph().mainEntity as Array<{ name: string; acceptedAnswer: { text: string } }>;
    expect(entities.map((entity) => [entity.name, entity.acceptedAnswer.text])).toEqual(
      FAQS.map((faq) => [faq.question, faq.answer]),
    );
  });

  it('serializeJsonLd no deja que un texto cierre el <script>', () => {
    const out = serializeJsonLd({ text: '</script><script>alert(1)</script>' });
    expect(out).not.toContain('<');
    expect(JSON.parse(out)).toEqual({ text: '</script><script>alert(1)</script>' });
  });
});

describe('búsqueda en Google Maps', () => {
  it('va por nombre, calle y C.P., sin la colonia (con ella Google no encuentra la ficha del taller)', () => {
    expect(mapsPlaceQuery()).toBe('Ranoro, Catalino Herrera 205, 34280 Durango, Dgo.');
    expect(mapsPlaceQuery()).not.toContain(BUSINESS.address.neighborhood);
  });
});

describe('llms.txt', () => {
  it('sin teléfono ni WhatsApp no inventa contacto', () => {
    const text = buildLlmsTxt({ phoneDisplay: null, whatsappUrl: null });
    expect(text).not.toMatch(/Teléfono:|WhatsApp:/);
    expect(text).toContain('Catalino Herrera 205');
    for (const faq of FAQS) expect(text).toContain(faq.question);
  });

  it('con teléfono y WhatsApp los publica', () => {
    const text = buildLlmsTxt({ phoneDisplay: '(618) 123-4567', whatsappUrl: 'https://wa.me/526181234567' });
    expect(text).toContain('- Teléfono: (618) 123-4567');
    expect(text).toContain('- WhatsApp: https://wa.me/526181234567');
  });
});

describe('manifest', () => {
  it('habla de carrocería en Durango y sus íconos existen', () => {
    const data = manifest();
    expect(data.name).toContain('Durango');
    for (const icon of data.icons ?? []) expect(existsSync(path.join(ROOT, 'public', icon.src)), icon.src).toBe(true);
  });
});

// Criterio de aceptación del Corte 8: el sitio ya no habla de Aguascalientes, mecánica ni flotilla (PIVOT, FLOT-33).
const FORBIDDEN = /aguascalientes|afinaci[oó]n|aceite|flotilla/i;
const PUBLIC_SOURCES = [
  'src/app/(site)',
  'src/lib/site',
  'src/app/layout.tsx',
  'src/app/not-found.tsx',
  'src/app/robots.ts',
  'src/app/sitemap.ts',
  'src/app/manifest.ts',
  'src/app/llms.txt',
  'src/app/opengraph-image.tsx',
  'src/app/login',
  'src/app/acceso-denegado',
];

describe('grep-gate del sitio público', () => {
  it('ninguna fuente del sitio menciona Aguascalientes, afinación, aceite ni flotilla', () => {
    const offenders = PUBLIC_SOURCES.flatMap(filesUnder).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => FORBIDDEN.test(line))
        .map(({ line, index }) => `${path.relative(ROOT, file)}:${index + 1}: ${line.trim()}`),
    );
    expect(offenders).toEqual([]);
  });

  it('tampoco el texto armado desde los catálogos (FAQ, etapas, pasos, llms.txt)', () => {
    const generated = JSON.stringify([FAQS, STAGES, PATH_STEPS, buildLlmsTxt({ phoneDisplay: null, whatsappUrl: null })]);
    expect(generated).not.toMatch(FORBIDDEN);
  });

  it('el sitio es Server Components salvo las islas del menú y del formulario de cotización (Corte 11)', () => {
    const clientFiles = filesUnder('src/app/(site)')
      .filter((file) => /^\s*['"]use client['"]/m.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file));
    expect(clientFiles.sort()).toEqual(['src/app/(site)/_components/quote-form.tsx', 'src/app/(site)/_components/site-nav.tsx']);
  });

  it('sin variantes dark: (el sitio es oscuro por ámbito, D11)', () => {
    const offenders = PUBLIC_SOURCES.flatMap(filesUnder).filter((file) => /\bdark:/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('ninguna ruta lee archivos de public/ desde disco (evita que App Hosting salte la copia de public/)', () => {
    const offenders = filesUnder('src')
      .filter((file) => /\.(tsx?|mjs)$/.test(file))
      .filter((file) => /process\.cwd\(\)\s*,\s*['"`]public\b/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
    const ogLogo = path.join(ROOT, 'assets/brand/ranoro-logo.png');
    const pubLogo = path.join(ROOT, 'public/ranoro-logo.png');
    expect(existsSync(ogLogo)).toBe(true);
    expect(readFileSync(ogLogo).equals(readFileSync(pubLogo))).toBe(true);
  });
});
