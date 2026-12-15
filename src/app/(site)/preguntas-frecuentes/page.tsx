import { BUSINESS } from '@/lib/constants/business';
import { FAQS, sitePageLabel } from '@/lib/site/content';
import { breadcrumbGraph, faqPageGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { Container } from '../_components/container';
import { CtaBand } from '../_components/cta-band';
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
      <PageIntro eyebrow="Preguntas frecuentes" title={<>Lo que nos<br />preguntan.</>} trail={TRAIL} />

      <Container className="pb-20 md:pb-28">
        <div className="max-w-3xl divide-y divide-border border-y border-border">
          {FAQS.map((faq) => (
            <section key={faq.question} className="py-8">
              <h2 className="text-xl font-bold md:text-2xl">{faq.question}</h2>
              <p className="mt-3 text-[1.0625rem] leading-relaxed text-foreground/85">{faq.answer}</p>
            </section>
          ))}
        </div>
      </Container>

      <CtaBand />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
      <JsonLd data={faqPageGraph(FAQS)} />
    </>
  );
}
