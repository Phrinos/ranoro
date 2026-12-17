import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { BUSINESS } from '@/lib/constants/business';
import { PANEL_EXAMPLES, PROMO_LINE, PROMO_PRICE_TEXT, SERVICE_BLOCKS, sitePageLabel } from '@/lib/site/content';
import { breadcrumbGraph, serviceGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { AmbientImage } from '../_components/ambient-image';
import { Container } from '../_components/container';
import { CtaBand } from '../_components/cta-band';
import { CtaLink } from '../_components/cta-link';
import { JsonLd } from '../_components/json-ld';
import { PageIntro } from '../_components/page-intro';

const PATH = '/enderezado-y-pintura';
const TRAIL = [
  { name: 'Inicio', path: '/' },
  { name: sitePageLabel(PATH), path: PATH },
];

export const metadata = siteMetadata({
  path: PATH,
  title: `Enderezado y pintura en ${BUSINESS.address.city}`,
  description: `Reparamos golpes, abolladuras y rayones y pintamos cada pieza del color de tu auto en ${BUSINESS.address.city}, ${BUSINESS.address.stateAbbr} ${PROMO_LINE}.`,
});

export default function BodyworkPage() {
  return (
    <>
      <PageIntro
        eyebrow="El servicio"
        title="Enderezado y pintura profesional."
        trail={TRAIL}
        image={{
          id: 'ambiente-cabina-pintura',
          alt: 'Pintor automotriz con equipo de protección aplicando pintura roja en cabina iluminada',
        }}
      >
        <p>
          Reparamos golpes, abolladuras y rayones de la carrocería y pintamos cada pieza del color de tu auto.{' '}
          <strong className="text-foreground">{PROMO_LINE}</strong>.
        </p>
      </PageIntro>

      {/* Sección clara: 4 bloques de servicio con fotografía */}
      <section aria-labelledby="que-hacemos" className="theme-app bg-background py-20 md:py-24">
        <Container>
          <div className="mb-12 max-w-2xl">
            <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Cada etapa cuidada</p>
            <h2 id="que-hacemos" className="mt-2 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              Lo que hacemos en tu vehículo
            </h2>
          </div>

          <ul className="grid gap-8 md:grid-cols-2">
            {SERVICE_BLOCKS.map((block, index) => (
              <li
                key={block.title}
                className="group overflow-hidden rounded-3xl border border-border bg-card shadow-sm transition-all hover:shadow-lg"
              >
                <div className="relative aspect-[16/10] overflow-hidden bg-muted">
                  <AmbientImage
                    id={block.image}
                    alt={block.imageAlt}
                    fill
                    sizes="(min-width: 768px) 48vw, 100vw"
                    className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute top-4 left-4 inline-flex h-8 items-center rounded-full bg-overlay/85 px-3 text-xs font-extrabold tracking-[0.1em] text-primary-foreground backdrop-blur-xs"
                  >
                    0{index + 1}
                  </span>
                </div>
                <div className="p-6 sm:p-7">
                  <h3 className="text-xl font-bold tracking-tight text-card-foreground sm:text-2xl">{block.title}</h3>
                  <p className="mt-2.5 text-base leading-relaxed text-muted-foreground">{block.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* Sección oscura: Cabina y catálogo de piezas */}
      <section aria-labelledby="piezas" className="theme-site border-y border-border bg-background py-20 md:py-24">
        <Container className="grid items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
          <figure className="overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
            <AmbientImage
              id="ambiente-cabina-pintura"
              alt="Aplicación de pintura automotriz roja con pistola HVLP sobre puerta y salpicadera en cabina profesional"
              sizes="(min-width: 1024px) 48vw, 100vw"
              className="rounded-none"
            />
          </figure>

          <div>
            <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Catálogo por pieza</p>
            <h2 id="piezas" className="mt-3 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              Piezas que atendemos
            </h2>
            <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
              Cada pieza se cotiza por separado: <strong className="text-foreground">{PROMO_PRICE_TEXT}</strong> por
              pieza reparada y pintada, IVA incluido.
            </p>

            <ul className="mt-7 flex flex-wrap gap-2.5">
              {PANEL_EXAMPLES.map((label) => (
                <li
                  key={label}
                  className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-card px-4 py-2 text-sm font-semibold text-foreground"
                >
                  <CheckCircle2 className="h-4 w-4 text-brand-text" aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>

            <p className="mt-7 text-sm leading-relaxed text-muted-foreground">
              El reemplazo de piezas, las pinturas especiales y el daño estructural se cotizan aparte.
            </p>

            <div className="mt-8 flex flex-wrap gap-3.5">
              <CtaLink href="/promocion" size="md">
                Ver la promoción
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </CtaLink>
              <CtaLink href="/proceso" variant="outline" size="md">
                Cómo trabajamos
              </CtaLink>
            </div>
          </div>
        </Container>
      </section>

      <CtaBand />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
      <JsonLd data={serviceGraph()} />
    </>
  );
}
