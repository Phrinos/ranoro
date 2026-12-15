// src/lib/workshop/public-url.ts
import { BUSINESS } from '@/lib/constants/business';
import { emulatorSettings } from '@/lib/emulators';

/** Origen de los enlaces que se comparten con clientes: el dominio público, salvo en el emulador (localhost). */
export function publicSiteOrigin(): string {
  if (emulatorSettings && typeof window !== 'undefined') return window.location.origin;
  return BUSINESS.siteUrl;
}

export function publicServiceUrl(publicId: string): string {
  return `${publicSiteOrigin()}/s/${encodeURIComponent(publicId)}`;
}
