// src/lib/site/contact.ts
import 'server-only';
import { BUSINESS, formatPhoneDisplay, normalizePhone, toWaMe } from '@/lib/constants/business';
import { getWorkshopConfig } from '@/lib/workshop/server';

/** Lo único del sitio que se edita en Opciones (D3): teléfono y WhatsApp. Lo demás es fijo (D2, D4–D6) y sale de BUSINESS. */
export interface SiteContact {
  /** E.164 con «+» (JSON-LD y `tel:`), o null mientras no haya número. */
  phoneE164: string | null;
  phoneDisplay: string | null;
  whatsappUrl: string | null;
}

export const WHATSAPP_GREETING = 'Hola, quiero cotizar enderezado y pintura.';

// El sitio se prerenderiza en el build y se regenera cada 10 min (ISR): si Firestore no responde a tiempo (build sin
// credenciales, emulador apagado), sale con los valores de BUSINESS en vez de colgar el render.
const READ_TIMEOUT_MS = 3000;

async function readPhones(): Promise<{ phone: string | null; whatsapp: string | null }> {
  const fallback = { phone: BUSINESS.phone, whatsapp: BUSINESS.whatsapp };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof fallback>((resolve) => {
    timer = setTimeout(() => resolve(fallback), READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([getWorkshopConfig().then(({ phone, whatsapp }) => ({ phone, whatsapp })), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function toSiteContact(phone: string | null, whatsapp: string | null): SiteContact {
  const normalized = normalizePhone(phone);
  return {
    phoneE164: normalized ? `+${normalized}` : null,
    phoneDisplay: normalized ? formatPhoneDisplay(normalized) : null,
    whatsappUrl: toWaMe(whatsapp, WHATSAPP_GREETING),
  };
}

export async function getSiteContact(): Promise<SiteContact> {
  const { phone, whatsapp } = await readPhones();
  return toSiteContact(phone, whatsapp);
}
