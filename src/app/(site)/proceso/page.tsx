import { CANCELLATION_TEXT, PROMISE_DAYS_TEXT, sitePageLabel } from '@/lib/site/content';
import { breadcrumbGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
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
      <PageIntro eyebrow="Proceso" title={<>Del golpe<br />a la entrega.</>} trail={TRAIL}>
        <p>
          Primero dejamos listas la pintura y las piezas de tu auto. Después entra al taller y te lo entregamos en{' '}
          {PROMISE_DAYS_TEXT}.
        </p>
      </PageIntro>

      <section aria-labelledby="camino">
        <Container className="pb-20 md:pb-28">
          <h2 id="camino" className="type-display mb-12 text-5xl leading-[0.9] md:text-7xl">
            Paso a paso.
          </h2>
          <PathSteps />
        </Container>
      </section>

      <section aria-labelledby="etapas" className="border-t border-border">
        <Container className="py-20 md:py-28">
          <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
            <h2 id="etapas" className="type-display text-5xl leading-[0.9] md:text-7xl">
              En el taller.
            </h2>
            <p className="max-w-md text-[1.0625rem] leading-relaxed text-foreground/85">
              Con el enlace de tu orden ves en cuál de estas etapas va tu vehículo y su fecha compromiso de entrega.
            </p>
          </div>
          <StageGrid />
        </Container>
      </section>

      <section aria-labelledby="cancelar" className="border-t border-border">
        <Container className="grid gap-8 py-20 md:grid-cols-[1fr_1.4fr] md:py-28">
          <h2 id="cancelar" className="type-display text-5xl leading-[0.9] md:text-6xl">
            Si cancelas.
          </h2>
          <p className="max-w-2xl text-[1.0625rem] leading-relaxed text-foreground/85">{CANCELLATION_TEXT}</p>
        </Container>
      </section>

      <CtaBand />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
    </>
  );
}
