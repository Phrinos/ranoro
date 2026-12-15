// src/lib/site/seo.ts
// Rutas que no se rastrean (robots.ts) y lista del sitemap. Módulo neutro: lo prueban tests/unit/site-seo.test.ts
// (cada carpeta de src/app/(app) tiene que estar aquí) y lo usan robots.ts y sitemap.ts.
import { BUSINESS } from '../constants/business';
import { SITE_PAGES, SITE_UPDATED_AT } from './content';

/**
 * El panel (todas las carpetas de `src/app/(app)`), el acceso, la API y el portal de órdenes. `/s/` contiene datos de
 * clientes: además del `noindex` (layout y X-Robots-Tag), se pide no rastrearlo para que ningún bot lo descargue.
 */
export const PRIVATE_PATHS = [
  '/administracion',
  '/agenda',
  '/dashboard',
  '/facturacion',
  '/listadeprecios',
  '/opciones',
  '/personal',
  '/punto-de-venta',
  '/servicios',
  '/sistema-de-diseno',
  '/solicitudes',
  '/ticket',
  '/usuarios',
  '/vehiculos',
  '/login',
  '/acceso-denegado',
  '/api/',
  '/s/',
] as const;

export const SITEMAP_URL = `${BUSINESS.siteUrl}/sitemap.xml`;

/** El sitemap: solo las páginas del sitio (sin /facturar, en pausa por D16, ni el panel). */
export function sitemapEntries() {
  return SITE_PAGES.map((page) => ({
    url: page.path === '/' ? `${BUSINESS.siteUrl}/` : `${BUSINESS.siteUrl}${page.path}`,
    lastModified: SITE_UPDATED_AT,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
