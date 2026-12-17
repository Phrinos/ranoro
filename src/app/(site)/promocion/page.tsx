import Link from 'next/link';
import { AlertCircle, CheckCircle2, CreditCard, RotateCcw } from 'lucide-react';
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
      <PageIntro
        eyebrow="Promoción vigente"
        title={`${PROMO_PRICE_TEXT} por pieza, IVA incluido.`}
        trail={TRAIL}
        image={{
          id: 'ambiente-promo-pieza',
          alt: 'Sedán plateado en bahía limpia de taller mostrando sus piezas laterales terminadas',
        }}
      >
        <p>{PROMO_LINE}. Sabes cuánto pagas por cada pieza desde la valoración, antes de empezar.</p>
      </PageIntro>

      <FactsBand />

      {/* Sección clara: Qué incluye vs Qué no incluye */}
      <section aria-labelledby="incluye" className="theme-app bg-background py-20 md:py-24">
        <Container className="space-y-12">
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-3xl border border-success/30 bg-card p-7 shadow-sm sm:p-9">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-success-soft text-success">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 id="incluye" className="mt-5 text-2xl font-extrabold tracking-tight text-card-foreground sm:text-3xl">
                Qué incluye
              </h2>
              {INCLUDED ? (
                <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
                  <strong className="text-foreground">{INCLUDED.label}:</strong> {INCLUDED.description.toLowerCase()} El
                  precio es por pieza, con IVA incluido.
                </p>
              ) : null}
            </div>

            <div className="rounded-3xl border border-border bg-card p-7 shadow-sm sm:p-9">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-foreground">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-5 text-2xl font-extrabold tracking-tight text-card-foreground sm:text-3xl">
                Qué no incluye
              </h2>
              <ul className="mt-5 space-y-3.5">
                {PROMO_EXCLUSIONS.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm leading-relaxed text-muted-foreground sm:text-[0.9375rem]"
                  >
                    <strong className="text-foreground">{item.label}.</strong> {item.description}
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-xs leading-relaxed text-subtle-foreground">
                Estos trabajos se cotizan aparte. Toda cotización está sujeta a valoración en taller.
              </p>
            </div>
          </div>

          <figure className="overflow-hidden rounded-3xl border border-border bg-card shadow-lg">
            <AmbientImage
              id="ambiente-promo-pieza"
              alt="Vista lateral de un sedán recién terminado en taller limpio mostrando puertas, salpicadera y defensa"
              sizes="(min-width: 1280px) 1200px, 100vw"
              className="rounded-none"
            />
          </figure>

          <div className="grid gap-6 lg:grid-cols-2" aria-labelledby="pago">
            <div className="rounded-3xl border border-border bg-card p-7 shadow-sm sm:p-9">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-brand-text">
                <CreditCard className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 id="pago" className="mt-5 text-2xl font-extrabold tracking-tight text-card-foreground sm:text-3xl">
                Cómo se paga
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                En la cita de valoración dejas un anticipo del <strong className="text-foreground">{DEPOSIT_TEXT}</strong>{' '}
                del total de tu orden. Con él preparamos tu pintura y pedimos las piezas. Al entregarte tu auto pagas el
                saldo: el total menos el anticipo.
              </p>
            </div>

            <div className="rounded-3xl border border-border bg-card p-7 shadow-sm sm:p-9">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-brand-text">
                <RotateCcw className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-5 text-2xl font-extrabold tracking-tight text-card-foreground sm:text-3xl">
                Si cancelas
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">{CANCELLATION_TEXT}</p>
              <p className="mt-5 text-sm text-muted-foreground">
                Consulta los detalles en los{' '}
                <Link href="/legal/terminos" className="font-semibold text-foreground underline underline-offset-4 hover:text-brand-text">
                  términos y condiciones
                </Link>
                .
              </p>
            </div>
          </div>
        </Container>
      </section>

      <CtaBand />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
      <JsonLd data={offerGraph()} />
    </>
  );
}
