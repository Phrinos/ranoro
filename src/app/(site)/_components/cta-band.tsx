import { Container } from './container';
import { CtaLink } from './cta-link';

/** Cierre de cada página interior: el CTA del sitio y el camino al taller. */
export function CtaBand({ title = '¿Tu auto tiene un golpe?' }: { title?: string }) {
  return (
    <section aria-labelledby="cta-cierre" className="border-t border-border">
      <Container className="flex flex-wrap items-end justify-between gap-8 py-16 md:py-20">
        <h2 id="cta-cierre" className="type-display max-w-3xl text-5xl leading-[0.9] md:text-7xl">
          {title}
        </h2>
        <div className="flex flex-wrap gap-4">
          <CtaLink href="/cotiza">Cotiza con fotos</CtaLink>
          <CtaLink href="/ubicacion" variant="outline">
            Cómo llegar
          </CtaLink>
        </div>
      </Container>
    </section>
  );
}
