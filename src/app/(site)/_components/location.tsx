import { ArrowUpRight } from 'lucide-react';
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
      {street}
      <br />
      {neighborhood}
      <br />
      C.P. {postalCode}, {city}, {stateAbbr}
    </address>
  );
}

/** Domicilio, horario y canales de contacto; el teléfono y el WhatsApp aparecen solo cuando existen (D3). */
export function ContactList({ contact }: { contact: SiteContact }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3 text-base">
      <dt className="text-muted-foreground">Horario</dt>
      <dd>{HOURS_TEXT}</dd>
      <dt className="text-muted-foreground">Correo</dt>
      <dd>
        <a href={`mailto:${BUSINESS.email}`} className="underline underline-offset-4 hover:text-foreground">
          {BUSINESS.email}
        </a>
      </dd>
      {contact.phoneE164 && contact.phoneDisplay ? (
        <>
          <dt className="text-muted-foreground">Teléfono</dt>
          <dd>
            <a href={`tel:${contact.phoneE164}`} className="underline underline-offset-4 hover:text-foreground">
              {contact.phoneDisplay}
            </a>
          </dd>
        </>
      ) : null}
      <dt className="text-muted-foreground">Redes</dt>
      <dd>
        <a href={BUSINESS.social.facebook} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-foreground">
          Facebook
        </a>
        {' · '}
        <a href={BUSINESS.social.instagram} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-foreground">
          Instagram
        </a>
      </dd>
    </dl>
  );
}

export function MapsButton() {
  return (
    <CtaLink href={MAPS_URL} external variant="outline" size="md">
      Abrir en Google Maps
      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">(se abre en otra pestaña)</span>
    </CtaLink>
  );
}

/** El mapa real (Google Maps): solo en /ubicacion, con carga diferida y alto reservado (sin saltos de diseño). */
export function MapEmbed({ className }: { className?: string }) {
  return (
    <div className={cn('relative aspect-[4/3] w-full bg-card md:aspect-auto md:min-h-[26rem]', className)}>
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

/** Plano esquemático de la maqueta A-Sitio: sin terceros ni red. */
export function MapSchematic({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label={`Plano esquemático de la ubicación del taller en ${ADDRESS}`}
      className={cn(
        'relative min-h-[18rem] w-full bg-card md:min-h-[26rem]',
        'bg-[linear-gradient(hsl(var(--secondary))_1px,transparent_1px),linear-gradient(90deg,hsl(var(--secondary))_1px,transparent_1px)] bg-[size:56px_56px]',
        className,
      )}
    >
      <div className="absolute inset-x-0 top-[46%] h-2.5 bg-border" />
      <div className="absolute inset-y-0 left-[58%] w-2.5 bg-border" />
      <div className="absolute top-[calc(46%-30px)] left-[calc(58%-9px)] h-7 w-7 -rotate-45 rounded-[50%_50%_50%_0] bg-brand" />
      <p className="absolute top-[calc(46%-34px)] left-[calc(58%+28px)] text-sm font-bold">{BUSINESS.name}</p>
    </div>
  );
}
