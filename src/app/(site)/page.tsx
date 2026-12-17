import Link from 'next/link';
import { ArrowRight, CheckCircle2, ShieldCheck, Smartphone, Wrench } from 'lucide-react';
import { BUSINESS, PROMO } from '@/lib/constants/business';
import { getSiteContact } from '@/lib/site/contact';
import {
  DEPOSIT_TEXT,
  PANEL_EXAMPLES,
  PROMISE_DAYS_TEXT,
  PROMO_PRICE_TEXT,
  SERVICE_BLOCKS,
} from '@/lib/site/content';
import { siteMetadata } from '@/lib/site/metadata';
import { AmbientImage } from './_components/ambient-image';
import { Container } from './_components/container';
import { CtaLink } from './_components/cta-link';
import { FactsBand } from './_components/facts-band';
import { AddressLines, ContactList, MapEmbed, MapsButton } from './_components/location';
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
      {/* Hero oscuro a pantalla completa con fotografía de estudio automotriz */}
      <section className="theme-site relative flex min-h-[38rem] items-center overflow-hidden border-b border-border bg-background lg:min-h-[45rem]">
        <div className="pointer-events-none absolute inset-0">
          <AmbientImage
            id="ambiente-hero"
            alt="Sedán rojo metálico recién pintado bajo luces LED de inspección en un taller de enderezado y pintura automotriz"
            fill
            priority
            sizes="100vw"
            className="object-cover object-[72%_center] md:object-center"
          />
          <div className="absolute inset-0 bg-linear-to-r from-overlay via-overlay/80 to-overlay/15" />
          <div className="absolute inset-0 bg-linear-to-t from-overlay/85 via-transparent to-overlay/35" />
        </div>

        <Container className="relative z-10 py-14 md:py-20">
          <div className="max-w-xl rounded-3xl border border-foreground/15 bg-card/75 p-7 shadow-2xl backdrop-blur-xl sm:p-10">
            <p className="inline-flex items-center gap-2 rounded-full border border-border-strong/80 bg-background/70 px-3.5 py-1 text-xs font-bold tracking-[0.14em] text-foreground uppercase">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-brand" />
              Taller de enderezado y pintura · {CITY}
            </p>

            <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl lg:text-[3.4rem]">
              Enderezado y pintura con precio claro por pieza.
            </h1>

            <div className="mt-6 rounded-2xl border border-brand/35 bg-background/80 p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="type-figure text-5xl leading-none text-foreground sm:text-6xl">{PROMO_PRICE_TEXT}</span>
                <span className="rounded-full bg-brand px-3 py-1 text-xs font-bold tracking-[0.08em] text-brand-foreground uppercase">
                  IVA incluido
                </span>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-foreground/85 sm:text-base">
                Por {PROMO.unit}. Entrega en <strong className="text-foreground">{PROMISE_DAYS_TEXT}</strong> desde que
                tu vehículo ingresa al taller.
              </p>
            </div>

            <div className="mt-7 flex flex-wrap gap-3.5">
              <CtaLink href="/cotiza">
                Cotiza con fotos
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </CtaLink>
              <CtaLink href="/promocion" variant="outline">
                Ver promoción
              </CtaLink>
            </div>

            <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 border-t border-border/80 pt-5 text-xs font-medium text-muted-foreground sm:text-[0.8125rem]">
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-brand-text" aria-hidden="true" />
                Garantía de {BUSINESS.warranty.months} meses
              </li>
              <li className="flex items-center gap-1.5">
                <Wrench className="h-4 w-4 text-brand-text" aria-hidden="true" />
                Anticipo del {DEPOSIT_TEXT}
              </li>
              <li className="flex items-center gap-1.5">
                <Smartphone className="h-4 w-4 text-brand-text" aria-hidden="true" />
                Avance desde tu celular
              </li>
            </ul>
          </div>
        </Container>
      </section>

      {/* Banda clara con las 3 cifras de la propuesta */}
      <FactsBand />

      {/* Sección clara: Pieza por pieza + 4 fotografías del oficio */}
      <section aria-labelledby="servicio-titulo" className="theme-app bg-background py-20 md:py-24">
        <Container>
          <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-lg lg:grid lg:grid-cols-[1.15fr_1fr]">
            <div className="relative min-h-[16rem] bg-muted lg:min-h-full">
              <AmbientImage
                id="ambiente-promo-pieza"
                alt="Sedán plateado estacionado en bahía iluminada mostrando salpicadera, puertas y defensa con acabado impecable"
                fill
                sizes="(min-width: 1024px) 52vw, 100vw"
                className="object-cover"
              />
            </div>
            <div className="flex flex-col justify-center p-7 sm:p-10 lg:p-12">
              <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Precio transparente</p>
              <h2 id="servicio-titulo" className="mt-3 text-3xl font-extrabold tracking-tight text-card-foreground sm:text-4xl">
                Pieza por pieza, sin letras chiquitas.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                Enderezamos, preparamos y pintamos cada pieza dañada de tu auto. En la valoración revisamos el color y
                las piezas, y te confirmamos el precio exacto antes de comenzar.
              </p>

              <ul className="mt-6 flex flex-wrap gap-2" aria-label="Ejemplos de piezas que atendemos">
                {PANEL_EXAMPLES.slice(0, 8).map((panel) => (
                  <li
                    key={panel}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/70 px-3 py-1 text-xs font-semibold text-foreground"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-brand-text" aria-hidden="true" />
                    {panel}
                  </li>
                ))}
              </ul>

              <div className="mt-8 flex flex-wrap gap-3">
                <CtaLink href="/enderezado-y-pintura" size="md">
                  Ver el servicio
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </CtaLink>
                <CtaLink href="/promocion" variant="outline" size="md">
                  Condiciones de la promoción
                </CtaLink>
              </div>
            </div>
          </div>

          <div className="mt-16">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Oficio automotriz</p>
                <h3 className="mt-2 text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
                  Cuatro pasos clave en cada reparación
                </h3>
              </div>
              <Link
                href="/enderezado-y-pintura"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-primary underline-offset-4 hover:underline"
              >
                Explorar el servicio completo
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {SERVICE_BLOCKS.map((block, index) => (
                <li
                  key={block.title}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg"
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                    <AmbientImage
                      id={block.image}
                      alt={block.imageAlt}
                      fill
                      sizes="(min-width: 1024px) 24vw, (min-width: 640px) 48vw, 100vw"
                      className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute top-3 left-3 inline-flex h-7 items-center rounded-full bg-overlay/85 px-2.5 text-xs font-extrabold tracking-[0.08em] text-primary-foreground backdrop-blur-xs"
                    >
                      0{index + 1}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <h4 className="text-lg font-bold tracking-tight text-card-foreground">{block.title}</h4>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{block.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </section>

      {/* Banda oscura editorial: Taller en acción + 10 etapas */}
      <section aria-labelledby="proceso-titulo" className="theme-site border-y border-border bg-background py-20 md:py-28">
        <Container>
          <div className="mb-14 grid items-center gap-10 lg:grid-cols-[1.05fr_1fr]">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-border-strong/80 bg-card px-3.5 py-1 text-xs font-bold tracking-[0.14em] text-brand-text uppercase">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-brand" />
                Proceso transparente
              </p>
              <h2 id="proceso-titulo" className="mt-4 text-3xl font-extrabold tracking-tight text-foreground sm:text-5xl">
                Del golpe a la entrega, con seguimiento en tu celular.
              </h2>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                Preparamos tu pintura y piezas antes de ingresar tu vehículo. Así cada pieza recorre las mismas 10 etapas
                en orden y tú consultas el avance y tu fecha compromiso en cualquier momento.
              </p>
              <div className="mt-7 flex flex-wrap gap-3.5">
                <CtaLink href="/proceso" size="md">
                  Conoce el proceso completo
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </CtaLink>
                <CtaLink href="/preguntas-frecuentes" variant="outline" size="md">
                  Preguntas frecuentes
                </CtaLink>
              </div>
            </div>

            <figure className="overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
              <AmbientImage
                id="ambiente-proceso-taller"
                alt="Técnico automotriz enmascarando una camioneta en taller limpio y organizado con bahías iluminadas"
                sizes="(min-width: 1024px) 46vw, 100vw"
                className="rounded-none"
              />
            </figure>
          </div>

          <StageGrid />
        </Container>
      </section>

      {/* Sección clara de conversión: Cotiza con fotos */}
      <QuotePanel contact={contact} />

      {/* Sección clara con mapa real de Google Maps en Durango */}
      <section aria-labelledby="ubicacion-titulo" className="theme-app bg-background py-20 md:py-24">
        <Container>
          <div className="grid items-center gap-10 rounded-3xl border border-border bg-card p-6 shadow-md sm:p-10 lg:grid-cols-[1.3fr_1fr]">
            <MapEmbed />
            <div>
              <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Durango, Dgo.</p>
              <h2 id="ubicacion-titulo" className="mt-2 text-3xl font-extrabold tracking-tight text-card-foreground sm:text-4xl">
                Visítanos en el taller
              </h2>
              <AddressLines className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg" />
              <div className="mt-7">
                <ContactList contact={contact} />
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                <MapsButton />
                <CtaLink href="/ubicacion" variant="outline" size="md">
                  Ver ubicación
                </CtaLink>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
