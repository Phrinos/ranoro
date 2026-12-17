import { ArrowUpRight, Clock, Mail, MapPin, Phone, Share2 } from 'lucide-react';
import { BUSINESS, formatBusinessAddress, mapsPlaceQuery, mapsSearchUrl } from '@/lib/constants/business';
import { HOURS_TEXT } from '@/lib/site/content';
import type { SiteContact } from '@/lib/site/contact';
import { cn } from '@/lib/utils';
import { CtaLink } from './cta-link';

const ADDRESS = formatBusinessAddress();
export const MAPS_URL = mapsSearchUrl(mapsPlaceQuery());
// Inserción de Google Maps por búsqueda: sin llave de API y sin coordenadas inventadas (D2, D10).
const MAP_EMBED_URL = `https://www.google.com/maps?q=${encodeURIComponent(mapsPlaceQuery())}&output=embed`;

export function AddressLines({ className }: { className?: string }) {
  const { street, neighborhood, postalCode, city, stateAbbr } = BUSINESS.address;
  return (
    <address className={cn('not-italic', className)}>
      <span className="font-bold text-foreground">{street}</span>
      <br />
      {neighborhood}
      <br />
      C.P. {postalCode}, {city}, {stateAbbr}
    </address>
  );
}

/** Domicilio, horario y canales de contacto con íconos; teléfono y WhatsApp aparecen solo si existen (D3). */
export function ContactList({ contact }: { contact: SiteContact }) {
  return (
    <dl className="space-y-4 text-sm sm:text-base">
      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-brand-text">
          <Clock className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <dt className="text-xs font-bold tracking-[0.12em] text-subtle-foreground uppercase">Horario</dt>
          <dd className="mt-0.5 font-medium text-foreground">{HOURS_TEXT}</dd>
        </div>
      </div>

      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-brand-text">
          <Mail className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <dt className="text-xs font-bold tracking-[0.12em] text-subtle-foreground uppercase">Correo</dt>
          <dd className="mt-0.5">
            <a href={`mailto:${BUSINESS.email}`} className="font-medium text-foreground underline underline-offset-4 hover:text-brand-text">
              {BUSINESS.email}
            </a>
          </dd>
        </div>
      </div>

      {contact.phoneE164 && contact.phoneDisplay ? (
        <div className="flex items-start gap-3.5">
          <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-brand-text">
            <Phone className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <dt className="text-xs font-bold tracking-[0.12em] text-subtle-foreground uppercase">Teléfono</dt>
            <dd className="mt-0.5">
              <a href={`tel:${contact.phoneE164}`} className="font-medium text-foreground underline underline-offset-4 hover:text-brand-text">
                {contact.phoneDisplay}
              </a>
            </dd>
          </div>
        </div>
      ) : null}

      <div className="flex items-start gap-3.5">
        <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-brand-text">
          <Share2 className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <dt className="text-xs font-bold tracking-[0.12em] text-subtle-foreground uppercase">Redes sociales</dt>
          <dd className="mt-0.5 flex flex-wrap gap-3 font-medium">
            <a href={BUSINESS.social.facebook} target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4 hover:text-brand-text">
              Facebook
            </a>
            <span className="text-subtle-foreground" aria-hidden="true">·</span>
            <a href={BUSINESS.social.instagram} target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4 hover:text-brand-text">
              Instagram
            </a>
          </dd>
        </div>
      </div>
    </dl>
  );
}

export function MapsButton({ variant = 'primary' }: { variant?: 'primary' | 'outline' }) {
  return (
    <CtaLink href={MAPS_URL} external variant={variant} size="md">
      <MapPin className="h-4 w-4" aria-hidden="true" />
      Abrir en Google Maps
      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">(se abre en otra pestaña)</span>
    </CtaLink>
  );
}

/** Mapa real de Google Maps con carga diferida y alto reservado (cero CLS). */
export function MapEmbed({ className }: { className?: string }) {
  return (
    <div className={cn('relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-border bg-card shadow-md md:aspect-auto md:min-h-[26rem]', className)}>
      <iframe
        src={MAP_EMBED_URL}
        title={`Mapa: ${BUSINESS.name}, ${ADDRESS}`}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        className="absolute inset-0 h-full w-full border-0"
        allowFullScreen
      />
    </div>
  );
}
