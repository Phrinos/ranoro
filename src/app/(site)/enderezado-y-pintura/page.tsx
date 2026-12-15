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
      <PageIntro eyebrow="El servicio" title={<>Enderezado<br />y pintura.</>} trail={TRAIL}>
        <p>
          Reparamos golpes, abolladuras y rayones de la carrocería y pintamos cada pieza del color de tu auto. {PROMO_LINE}.
        </p>
      </PageIntro>

      <Container>
        <AmbientImage
          id="ambiente-cabina-pintura"
          alt="Pistola de pintura aplicando color rojo sobre una puerta de auto montada en un soporte"
          sizes="(min-width: 1280px) 1200px, 100vw"
        />
      </Container>

      <section aria-labelledby="que-hacemos">
        <Container className="py-20 md:py-28">
          <h2 id="que-hacemos" className="type-display mb-12 text-5xl leading-[0.9] md:text-7xl">
            Lo que hacemos.
          </h2>
          <ul className="grid gap-12 md:grid-cols-2">
            {SERVICE_BLOCKS.map((block) => (
              <li key={block.title}>
                <AmbientImage id={block.image} alt={block.imageAlt} sizes="(min-width: 768px) 50vw, 100vw" />
                <h3 className="mt-6 text-2xl font-bold">{block.title}</h3>
                <p className="mt-2 text-[1.0625rem] leading-relaxed text-foreground/85">{block.text}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <section aria-labelledby="piezas" className="border-t border-border">
        <Container className="grid gap-10 py-20 md:grid-cols-[1fr_1.4fr] md:py-28">
          <div>
            <h2 id="piezas" className="type-display text-5xl leading-[0.9] md:text-7xl">
              Piezas que atendemos.
            </h2>
            <p className="mt-6 max-w-md text-[1.0625rem] leading-relaxed text-foreground/85">
              Cada pieza se cotiza por separado: {PROMO_PRICE_TEXT} por pieza reparada y pintada, IVA incluido.
            </p>
          </div>
          <div>
            <ul className="flex flex-wrap gap-3">
              {PANEL_EXAMPLES.map((label) => (
                <li key={label} className="border border-border-strong px-4 py-2.5 text-[0.9375rem]">
                  {label}
                </li>
              ))}
            </ul>
            <p className="mt-8 text-sm leading-relaxed text-muted-foreground">
              El reemplazo de piezas, las pinturas especiales y el daño estructural se cotizan aparte.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <CtaLink href="/promocion" variant="outline" size="md">
                Ver la promoción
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
