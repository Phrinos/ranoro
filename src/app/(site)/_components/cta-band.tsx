import { ArrowRight, MapPin } from 'lucide-react';
import { PROMO_LINE, PROMISE_DAYS_TEXT } from '@/lib/site/content';
import { AmbientImage } from './ambient-image';
import { Container } from './container';
import { CtaLink } from './cta-link';

/** Tarjeta de cierre con fotografía del taller, resumen de promesa y CTAs principales. */
export function CtaBand({ title = '¿Tu auto tiene un golpe o rayón?' }: { title?: string }) {
  return (
    <section aria-labelledby="cta-cierre" className="theme-app bg-background py-16 md:py-24">
      <Container>
        <div className="theme-site relative overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
          <div className="pointer-events-none absolute inset-0">
            <AmbientImage
              id="ambiente-pieza-terminada"
              alt="Acabado brillante de pintura automotriz roja bajo lámparas de inspección"
              fill
              sizes="(min-width: 1280px) 1200px, 100vw"
              className="object-cover object-right opacity-45"
            />
            <div className="absolute inset-0 bg-linear-to-r from-overlay via-overlay/90 to-overlay/40" />
          </div>

          <div className="relative z-10 flex flex-col justify-between gap-8 p-8 sm:p-12 lg:flex-row lg:items-end lg:p-14">
            <div className="max-w-2xl">
              <p className="text-xs font-bold tracking-[0.16em] text-brand-text uppercase">Cotización pieza por pieza</p>
              <h2 id="cta-cierre" className="mt-3 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl md:text-5xl">
                {title}
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
                {PROMO_LINE}. Entrega en <strong className="text-foreground">{PROMISE_DAYS_TEXT}</strong> desde el ingreso de tu auto.
              </p>
            </div>
            <div className="flex flex-wrap gap-3.5">
              <CtaLink href="/cotiza">
                Cotiza con fotos
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </CtaLink>
              <CtaLink href="/ubicacion" variant="outline">
                <MapPin className="h-4 w-4" aria-hidden="true" />
                Cómo llegar
              </CtaLink>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
