import type { MetadataRoute } from 'next';
import { BUSINESS } from '@/lib/constants/business';
import { tokenHex } from '@/lib/design/tokens';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BUSINESS.name} · Enderezado y pintura en ${BUSINESS.address.city}`,
    short_name: BUSINESS.name,
    description: `Taller de enderezado y pintura en ${BUSINESS.address.city}, ${BUSINESS.address.stateAbbr}`,
    start_url: '/',
    display: 'standalone',
    background_color: tokenHex('site', 'background'),
    theme_color: tokenHex('site', 'background'),
    lang: 'es-MX',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
