import { ArrowRight, ChevronDown, HelpCircle } from 'lucide-react';
import { BUSINESS } from '@/lib/constants/business';
import { FAQS, PROMO_LINE, sitePageLabel } from '@/lib/site/content';
import { breadcrumbGraph, faqPageGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { Container } from '../_components/container';
import { CtaBand } from '../_components/cta-band';
import { CtaLink } from '../_components/cta-link';
import { JsonLd } from '../_components/json-ld';
import { PageIntro } from '../_components/page-intro';

const PATH = '/preguntas-frecuentes';
const TRAIL = [
  { name: 'Inicio', path: '/' },
  { name: sitePageLabel(PATH), path: PATH },
];

export const metadata = siteMetadata({
  path: PATH,
  title: 'Preguntas frecuentes de enderezado y pintura',
  description: `Precio por pieza, plazo de entrega, anticipo, cancelación y garantía del taller de enderezado y pintura de ${BUSINESS.name} en ${BUSINESS.address.city}.`,
});

export default function FaqPage() {
  return (
    <>
      <PageIntro
        eyebrow="Preguntas frecuentes"
        title="Respuestas claras antes de traer tu auto."
        trail={TRAIL}
        image={{
          id: 'ambiente-pieza-terminada',
          alt: 'Acabado brillante de pintura automotriz roja en taller de carrocería',
        }}
      >
        <p>Precio por pieza, tiempos de entrega, anticipo, política de cancelación y garantía.</p>
      </PageIntro>

      {/* Acordeón nativo (<details>): cero JS, buscable con Ctrl+F y 100% indexable */}
      <section aria-labelledby="faq-lista" className="theme-app bg-background pt-16 md:pt-20">
        <Container className="grid items-start gap-10 lg:grid-cols-[1.6fr_0.9fr]">
          <div>
            <h2 id="faq-lista" className="sr-only">
              Lista de preguntas frecuentes
            </h2>
            <div className="space-y-3">
              {FAQS.map((faq, index) => (
                <details
                  key={faq.question}
                  open={index === 0}
                  className="site-faq group rounded-2xl border border-border bg-card shadow-xs transition-colors open:border-border-strong open:shadow-sm"
                >
                  <summary className="flex min-h-touch cursor-pointer items-center justify-between gap-4 px-6 py-5 text-left text-base font-bold text-card-foreground transition-colors hover:text-primary sm:text-lg">
                    <span>{faq.question}</span>
                    <ChevronDown
                      className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 group-open:text-primary"
                      aria-hidden="true"
                    />
                  </summary>
                  <div className="px-6 pb-6 text-base leading-relaxed text-muted-foreground">
                    <p>{faq.answer}</p>
                  </div>
                </details>
              ))}
            </div>
          </div>

          <aside className="rounded-3xl border border-border bg-card p-7 shadow-sm lg:sticky lg:top-24">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-brand-text">
              <HelpCircle className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-5 text-2xl font-extrabold tracking-tight text-card-foreground">
              ¿Tienes una duda sobre tu vehículo?
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Envíanos fotos del daño para darte una cotización precisa. Recuerda nuestra promoción vigente: {PROMO_LINE}.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <CtaLink href="/cotiza" size="md" className="w-full">
                Cotiza con fotos
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </CtaLink>
              <CtaLink href="/promocion" variant="outline" size="md" className="w-full">
                Ver detalles de la promoción
              </CtaLink>
            </div>
          </aside>
        </Container>
      </section>

      <CtaBand />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
      <JsonLd data={faqPageGraph(FAQS)} />
    </>
  );
}
