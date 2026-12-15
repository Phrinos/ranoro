// src/lib/constants/business.ts
// Fuente única de los datos del negocio (decisiones D2–D7 y D9 del plan durango-carroceria). En la app, lo editable
// vive en workshopConfig/main y se lee con src/lib/workshop/; esto es su valor por defecto y lo que usa el SEO.
// Sin imports: lo cargan los scripts con Node 24 (type stripping) además de Next y Vitest.

export const BUSINESS = {
  name: 'Ranoro',
  siteUrl: 'https://ranoro.mx',
  logoUrl: '/ranoro-logo.png',
  address: {
    street: 'Catalino Herrera 205',
    neighborhood: 'Col. J. Guadalupe Rodríguez',
    postalCode: '34280',
    city: 'Durango',
    state: 'Durango',
    stateAbbr: 'Dgo.',
    country: 'MX',
  },
  // D3: aún no hay número. La UI omite lo que esté en null (sin botón de WhatsApp hasta que se capture).
  phone: null as string | null,
  whatsapp: null as string | null,
  email: 'arturo@sinerg-ia.mx',
  hours: {
    // Días de Date#getDay(): 0 = domingo (cerrado).
    days: [1, 2, 3, 4, 5, 6] as const,
    opens: '12:00',
    closes: '20:00',
    text: 'Lunes a sábado de 12:00 a 20:00; domingo cerrado',
    schemaOrg: 'Mo-Sa 12:00-20:00',
  },
  social: {
    facebook: 'https://www.facebook.com/ranoromx',
    instagram: 'https://www.instagram.com/ranoromx',
  },
  warranty: {
    months: 6,
    coverage: 'pintura y mano de obra',
    text: 'Garantía de 6 meses en pintura y mano de obra.',
  },
  // D17: responsable del aviso de privacidad, con el domicilio de D2 y el correo de D5.
  privacyResponsible: 'Arturo Federico Ángel Mojica Valdelamar',
} as const;

/** D30 y D31: anticipo fijo sobre el total de la orden; solo se devuelve completo si aún no se pidió la pintura. */
export const DEPOSIT = {
  percent: 50,
} as const;

export const PROMO = {
  pricePerPanelMXN: 2000,
  currency: 'MXN',
  ivaIncluded: true,
  unit: 'pieza reparada y pintada',
  maxBusinessDays: 7,
  endsAt: null,
  conditions: [
    'Aplica a piezas con daño reparable.',
    'No incluye reemplazo de piezas, pinturas especiales (tricapa, perlado o mate) ni daño estructural.',
    'Sujeta a valoración en taller.',
  ],
} as const;

/** Las tres líneas de domicilio que imprimen el ticket y la hoja de servicio. */
export function businessAddressLines(): { line1: string; line2: string; cityState: string } {
  const { street, neighborhood, postalCode, city, stateAbbr } = BUSINESS.address;
  return { line1: street, line2: `${neighborhood}, C.P. ${postalCode}`, cityState: `${city}, ${stateAbbr}` };
}

export function formatBusinessAddress(): string {
  const { line1, line2, cityState } = businessAddressLines();
  return `${line1}, ${line2}, ${cityState}`;
}

/**
 * Lo que el sitio busca en Google Maps: nombre, calle y C.P. Con la colonia, Google no encuentra la ficha del taller
 * (medido el 15-dic-2026; Google escribe la calle «Catarino Herrera»): con el nombre ancla el pin y la ficha de Ranoro.
 */
export function mapsPlaceQuery(): string {
  const { street, postalCode, city, stateAbbr } = BUSINESS.address;
  return `${BUSINESS.name}, ${street}, ${postalCode} ${city}, ${stateAbbr}`;
}

/** Búsqueda de Google Maps por domicilio: no inventa coordenadas ni enlaces cortos. */
export function mapsSearchUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

/**
 * Teléfono en formato E.164 sin «+» (lo que pide wa.me), o null si no alcanza para marcar.
 * Sin «+» o «00» solo se acepta un número de México: 10 dígitos, con 52 delante, o con los prefijos viejos
 * (01, 044/045, 1 o 521); cualquier otro largo es un error de captura y daría un número de otro país.
 * Con «+» o «00» se respeta la lada internacional.
 */
export function normalizePhone(raw?: string | number | null): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (!text) return null;
  let digits = text.replace(/\D/g, '');
  const international = text.startsWith('+') || digits.startsWith('00');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (international && !digits.startsWith('52')) {
    return digits.length >= 11 && digits.length <= 15 ? digits : null;
  }
  if (digits.startsWith('52') && digits.length >= 12) digits = digits.slice(2);
  else if (!international && digits.length === 12 && digits.startsWith('01')) digits = digits.slice(2);
  else if (!international && digits.length === 13 && /^04[45]/.test(digits)) digits = digits.slice(3);
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits.length === 10 ? `52${digits}` : null;
}

/** «(618) 123-4567» con los últimos 10 dígitos; '' si no hay número. */
export function formatPhoneDisplay(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return '';
  const text = String(raw).trim();
  const last10 = text.replace(/\D/g, '').slice(-10);
  if (last10.length === 10) return `(${last10.slice(0, 3)}) ${last10.slice(3, 6)}-${last10.slice(6)}`;
  return text;
}

/** Enlace wa.me a un número, o null si no hay número válido (la UI no pinta el botón). */
export function toWaMe(phone?: string | number | null, text?: string | null): string | null {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  return text ? `https://wa.me/${normalized}?text=${encodeURIComponent(text)}` : `https://wa.me/${normalized}`;
}

/** Enlace wa.me sin destinatario: WhatsApp pide elegir el contacto. */
export function waShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
