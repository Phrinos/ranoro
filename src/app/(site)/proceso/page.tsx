import { RotateCcw } from 'lucide-react';
import { CANCELLATION_TEXT, PROMISE_DAYS_TEXT, sitePageLabel } from '@/lib/site/content';
import { breadcrumbGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { AmbientImage } from '../_components/ambient-image';
import { Container } from '../_components/container';
import { CtaBand } from '../_components/cta-band';
import { JsonLd } from '../_components/json-ld';
import { PageIntro } from '../_components/page-intro';
import { PathSteps } from '../_components/path-steps';
import { StageGrid } from '../_components/stage-grid';

const PATH = '/proceso';
const TRAIL = [
  { name: 'Inicio', path: '/' },
  { name: sitePageLabel(PATH), path: PATH },
];

export const metadata = siteMetadata({
  path: PATH,
  title: 'Cómo trabajamos: de la valoración a la entrega',
  description: `Valoración con anticipo, pintura y piezas listas, cita de ingreso y entrega en ${PROMISE_DAYS_TEXT} desde que tu vehículo ingresa al taller.`,
});

export default function ProcessPage() {
  return (
    <>
      <PageIntro
        eyebrow="Proceso"
        title="Del golpe a la entrega."
        trail={TRAIL}
        image={{
          id: 'ambiente-proceso-taller',
          alt: 'Interior de taller de carrocería y pintura con camioneta en preparación y sedán terminado al fondo',
        }}
      >
        <p>
          Primero dejamos listas la pintura y las piezas de tu auto. Después entra al taller y te lo entregamos en{' '}
          <strong className="text-foreground">{PROMISE_DAYS_TEXT}</strong>.
        </p>
      </PageIntro>

      {/* Sección clara: 6 pasos de punta a punta */}
      <section aria-labelledby="camino" className="theme-app bg-background py-20 md:py-24">
        <Container className="space-y-12">
          <div className="max-w-2xl">
            <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">De principio a fin</p>
            <h2 id="camino" className="mt-2 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              Paso a paso
            </h2>
          </div>
          <PathSteps />
          <figure className="overflow-hidden rounded-3xl border border-border bg-card shadow-lg">
            <AmbientImage
              id="ambiente-proceso-taller"
              alt="Bahías de preparación y acabado en el taller de enderezado y pintura"
              sizes="(min-width: 1280px) 1200px, 100vw"
              className="rounded-none"
            />
          </figure>
        </Container>
      </section>

      {/* Banda oscura: Las 10 etapas en el taller */}
      <section aria-labelledby="etapas" className="theme-site border-y border-border bg-background py-20 md:py-24">
        <Container>
          <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Seguimiento en vivo</p>
              <h2 id="etapas" className="mt-2 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                Las 10 etapas en el taller
              </h2>
            </div>
            <p className="max-w-md text-base leading-relaxed text-muted-foreground">
              Con el enlace de tu orden ves en cuál de estas etapas va tu vehículo y su fecha compromiso de entrega.
            </p>
          </div>
          <StageGrid />
        </Container>
      </section>

      {/* Sección clara: Regla de cancelación */}
      <section aria-labelledby="cancelar" className="theme-app bg-background pt-16 md:pt-20">
        <Container>
          <div className="flex flex-col items-start gap-5 rounded-3xl border border-border bg-card p-7 shadow-sm sm:flex-row sm:p-9">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-muted text-brand-text">
              <RotateCcw className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="cancelar" className="text-2xl font-extrabold tracking-tight text-card-foreground">
                Política de cancelación
              </h2>
              <p className="mt-2.5 max-w-3xl text-base leading-relaxed text-muted-foreground">{CANCELLATION_TEXT}</p>
            </div>
          </div>
        </Container>
      </section>

      <CtaBand />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
    </>
  );
}
