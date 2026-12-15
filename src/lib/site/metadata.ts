// src/lib/site/metadata.ts
// Metadata de cada página del sitio: canónico propio y openGraph completo. El openGraph del hijo reemplaza entero al
// del padre, también la imagen de la convención src/app/opengraph-image.tsx: por eso cada página la declara.
import type { Metadata } from 'next';
import { BUSINESS } from '../constants/business';
import { OG_IMAGE_ALT, type SitePath } from './content';
import { OG_IMAGE_PATH } from './json-ld';

export const OG_IMAGE = { url: OG_IMAGE_PATH, width: 1200, height: 630, alt: OG_IMAGE_ALT } as const;

export function siteMetadata({ path, title, description }: { path: SitePath; title: string; description: string }): Metadata {
  const absoluteTitle = path === '/' ? title : `${title} · ${BUSINESS.name}`;
  return {
    title: { absolute: absoluteTitle },
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      url: path,
      siteName: BUSINESS.name,
      locale: 'es_MX',
      title: absoluteTitle,
      description,
      images: [OG_IMAGE],
    },
    twitter: { card: 'summary_large_image', title: absoluteTitle, description, images: [OG_IMAGE] },
  };
}
