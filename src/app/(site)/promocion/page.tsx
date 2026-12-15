import Link from 'next/link';
import { BUSINESS } from '@/lib/constants/business';
import { TREATMENTS } from '@/lib/bodywork';
import {
  CANCELLATION_TEXT,
  DEPOSIT_TEXT,
  PROMO_EXCLUSIONS,
  PROMO_LINE,
  PROMO_PRICE_TEXT,
  sitePageLabel,
} from '@/lib/site/content';
import { breadcrumbGraph, offerGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { AmbientImage } from '../_components/ambient-image';
import { Container } from '../_components/container';
import { CtaBand } from '../_components/cta-band';
import { FactsBand } from '../_components/facts-band';
import { JsonLd } from '../_components/json-ld';
import { PageIntro } from '../_components/page-intro';

const PATH = '/promocion';
const TRAIL = [
  { name: 'Inicio', path: '/' },
  { name: sitePageLabel(PATH), path: PATH },
];
const INCLUDED = TREATMENTS.find((treatment) => treatment.promoEligible);

export const metadata = siteMetadata({
  path: PATH,
  title: `Promoción: ${PROMO_PRICE_TEXT} por pieza reparada y pintada`,
  description: `${PROMO_LINE}, en ${BUSINESS.address.city}. Aplica a daño reparable; no incluye reemplazo, pinturas especiales ni daño estructural.`,
});

export default function PromoPage() {
  return (
    <>
      <PageIntro eyebrow="Promoción" title={<>{PROMO_PRICE_TEXT}<br />por pieza.</>} trail={TRAIL}>
        <p>{PROMO_LINE}. Sabes cuánto pagas por cada pieza antes de empezar.</p>
      </PageIntro>

      <FactsBand />

      <section aria-labelledby="incluye">
        <Container className="grid gap-14 py-20 md:grid-cols-2 md:py-28">
          <div>
            <h2 id="incluye" className="type-display text-5xl leading-[0.9] md:text-6xl">
              Qué incluye.
            </h2>
            {INCLUDED ? (
              <p className="mt-6 max-w-lg text-[1.0625rem] leading-relaxed text-foreground/85">
                <strong className="text-foreground">{INCLUDED.label}:</strong> {INCLUDED.description.toLowerCase()} El precio es
                por pieza, con IVA incluido.
              </p>
            ) : null}
          </div>
          <div>
            <h2 className="type-display text-5xl leading-[0.9] md:text-6xl">Qué no incluye.</h2>
            <ul className="mt-6 space-y-4">
              {PROMO_EXCLUSIONS.map((item) => (
                <li key={item.id} className="border-l-2 border-border-strong pl-4 text-[1.0625rem] leading-relaxed text-foreground/85">
                  <strong className="text-foreground">{item.label}.</strong> {item.description}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
              Estos trabajos se cotizan aparte. Toda cotización está sujeta a valoración en taller.
            </p>
          </div>
        </Container>
      </section>

      <Container>
        <AmbientImage
          id="ambiente-pieza-terminada"
          alt="Puerta y salpicadera de un auto recién pintado en rojo, con el reflejo de las lámparas del taller"
          sizes="(min-width: 1280px) 1200px, 100vw"
        />
      </Container>

      <section aria-labelledby="pago">
        <Container className="grid gap-14 py-20 md:grid-cols-2 md:py-28">
          <div>
            <h2 id="pago" className="type-display text-5xl leading-[0.9] md:text-6xl">
              Cómo se paga.
            </h2>
            <p className="mt-6 max-w-lg text-[1.0625rem] leading-relaxed text-foreground/85">
              En la cita de valoración dejas un anticipo del {DEPOSIT_TEXT} del total de tu orden. Con él preparamos tu
              pintura y pedimos las piezas. Al entregarte tu auto pagas el saldo: el total menos el anticipo.
            </p>
          </div>
          <div>
            <h2 className="type-display text-5xl leading-[0.9] md:text-6xl">Si cancelas.</h2>
            <p className="mt-6 max-w-lg text-[1.0625rem] leading-relaxed text-foreground/85">{CANCELLATION_TEXT}</p>
            <p className="mt-6 text-sm text-muted-foreground">
              Detalles en los{' '}
              <Link href="/legal/terminos" className="text-foreground underline underline-offset-4">
                términos y condiciones
              </Link>
              .
            </p>
          </div>
        </Container>
      </section>

      <CtaBand />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
      <JsonLd data={offerGraph()} />
    </>
  );
}
