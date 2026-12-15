import Link from 'next/link';
import { BUSINESS, PROMO } from '@/lib/constants/business';
import { getSiteContact } from '@/lib/site/contact';
import { PROMO_PRICE_TEXT, PROMISE_DAYS_TEXT } from '@/lib/site/content';
import { siteMetadata } from '@/lib/site/metadata';
import { AmbientImage } from './_components/ambient-image';
import { CarDiagram } from './_components/car-diagram';
import { Container } from './_components/container';
import { CtaLink } from './_components/cta-link';
import { FactsBand } from './_components/facts-band';
import { AddressLines, ContactList, MapSchematic, MapsButton } from './_components/location';
import { QuotePanel } from './_components/quote-panel';
import { StageGrid } from './_components/stage-grid';

const CITY = `${BUSINESS.address.city}, ${BUSINESS.address.stateAbbr}`;

export const metadata = siteMetadata({
  path: '/',
  title: `Ranoro · Enderezado y pintura en ${BUSINESS.address.city}, ${PROMO_PRICE_TEXT} por pieza`,
  description: `Enderezado y pintura en ${CITY}: ${PROMO_PRICE_TEXT} por ${PROMO.unit}, IVA incluido. Entrega en ${PROMISE_DAYS_TEXT} desde que tu auto ingresa.`,
});

export default async function HomePage() {
  const contact = await getSiteContact();
  return (
    <>
      <Container className="flex flex-wrap items-center gap-12 pt-8 pb-20 md:pt-16 md:pb-24">
        <div className="@container min-w-0 flex-[7_1_34rem]">
          <p className="mb-7 text-xs font-medium tracking-[0.22em] text-muted-foreground uppercase md:text-[0.8125rem]">
            Taller de enderezado y pintura en {CITY}
          </p>
          {/* «Enderezado» mide ~5 em: el tamaño sigue al ancho de la columna para no desbordarla junto al dibujo. */}
          <h1 className="type-display text-[min(19.5cqi,10.5rem)] leading-[0.86]">
            Enderezado
            <br />y pintura.
          </h1>
          <div className="mt-10 flex flex-wrap items-end gap-x-7 gap-y-4">
            <p className="type-figure text-7xl leading-[0.9] md:text-8xl">{PROMO_PRICE_TEXT}</p>
            <p className="mb-2 max-w-sm text-lg leading-snug text-foreground/85 md:text-[1.1875rem]">
              por {PROMO.unit}, IVA incluido. Entrega en <strong className="text-foreground">{PROMISE_DAYS_TEXT}</strong>{' '}
              desde que tu vehículo ingresa al taller.
            </p>
          </div>
          <div className="mt-10 flex flex-wrap gap-4">
            <CtaLink href="/cotiza">Cotiza con fotos</CtaLink>
            <CtaLink href="/ubicacion" variant="outline">
              Cómo llegar
            </CtaLink>
          </div>
        </div>
        <div className="min-w-0 flex-[5_1_24rem]">
          <CarDiagram />
        </div>
      </Container>

      <FactsBand />

      <section aria-labelledby="proceso-titulo">
        <Container className="py-20 md:py-28">
          <div className="mb-14 flex flex-wrap items-end justify-between gap-6">
            <h2 id="proceso-titulo" className="type-display text-6xl leading-[0.9] md:text-[5.5rem]">
              Del golpe
              <br />a la entrega.
            </h2>
            <p className="max-w-md text-[1.0625rem] leading-relaxed text-foreground/85">
              Cada pieza pasa por las mismas etapas. Ves en qué va tu auto y su fecha compromiso de entrega desde tu
              celular.{' '}
              <Link href="/proceso" className="text-foreground underline underline-offset-4">
                Conoce el proceso completo
              </Link>
              .
            </p>
          </div>
          <StageGrid />
        </Container>
      </section>

      <section aria-labelledby="servicio-titulo" className="border-t border-border">
        <Container className="grid items-center gap-12 py-20 md:grid-cols-2 md:py-28">
          <AmbientImage
            id="ambiente-pieza-terminada"
            alt="Puerta y salpicadera de un auto recién pintado en rojo, con el reflejo de las lámparas del taller"
            sizes="(min-width: 768px) 50vw, 100vw"
          />
          <div>
            <h2 id="servicio-titulo" className="type-display text-5xl leading-[0.9] md:text-7xl">
              Pieza por pieza.
            </h2>
            <p className="mt-6 max-w-lg text-[1.0625rem] leading-relaxed text-foreground/85">
              Enderezamos, preparamos y pintamos cada pieza dañada de tu auto. En la valoración revisamos el color y las
              piezas, y te decimos el precio de cada una antes de empezar.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <CtaLink href="/enderezado-y-pintura" variant="outline" size="md">
                El servicio
              </CtaLink>
              <CtaLink href="/promocion" variant="outline" size="md">
                La promoción
              </CtaLink>
            </div>
          </div>
        </Container>
      </section>

      <QuotePanel contact={contact} />

      <section aria-labelledby="ubicacion-titulo">
        <Container className="grid gap-12 py-20 md:grid-cols-[1.3fr_1fr] md:py-28">
          <MapSchematic />
          <div>
            <h2 id="ubicacion-titulo" className="type-display text-6xl leading-[0.9] md:text-[5.5rem]">
              Visítanos.
            </h2>
            <AddressLines className="mt-8 text-xl leading-normal" />
            <div className="mt-8">
              <ContactList contact={contact} />
            </div>
            <div className="mt-9 flex flex-wrap gap-4">
              <MapsButton />
              <CtaLink href="/ubicacion" variant="outline" size="md">
                Ver el mapa
              </CtaLink>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
