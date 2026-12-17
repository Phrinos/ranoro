import { BadgeDollarSign, Clock, Info, ShieldCheck } from 'lucide-react';
import { BUSINESS, PROMO } from '@/lib/constants/business';
import { PROMO_CONDITIONS_TEXT, PROMO_PRICE_TEXT, PROMISE_START_TEXT } from '@/lib/site/content';
import { Container } from './container';

/** Las tres cifras clave de Ranoro (D7, D8, D9) en tarjetas elevadas sobre superficie clara. */
export function FactsBand({ headingLevel = 'h2' }: { headingLevel?: 'h2' | 'h3' }) {
  const Heading = headingLevel;
  const facts = [
    {
      figure: PROMO_PRICE_TEXT,
      label: 'Precio claro por pieza',
      text: `por ${PROMO.unit}. IVA incluido.`,
      icon: BadgeDollarSign,
      featured: true,
    },
    {
      figure: `${PROMO.maxBusinessDays} días`,
      label: 'Plazo compromiso fijo',
      text: `hábiles o menos, ${PROMISE_START_TEXT}.`,
      icon: Clock,
      featured: false,
    },
    {
      figure: `${BUSINESS.warranty.months} meses`,
      label: 'Garantía por escrito',
      text: `de garantía en ${BUSINESS.warranty.coverage}.`,
      icon: ShieldCheck,
      featured: false,
    },
  ];
  return (
    <section aria-labelledby="cifras-promo" className="theme-app border-b border-border bg-background">
      <Container className="py-16 md:py-20">
        <Heading id="cifras-promo" className="sr-only">
          La promoción en cifras
        </Heading>
        <dl className="grid gap-6 md:grid-cols-3">
          {facts.map((fact) => {
            const Icon = fact.icon;
            return (
              <div
                key={fact.figure}
                className={
                  fact.featured
                    ? 'relative overflow-hidden rounded-2xl border border-brand/30 bg-card p-7 shadow-md transition-shadow hover:shadow-lg'
                    : 'rounded-2xl border border-border bg-card p-7 shadow-sm transition-shadow hover:shadow-md'
                }
              >
                {fact.featured ? <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-brand" /> : null}
                <div className="mb-5 flex items-center justify-between gap-3">
                  <span className="text-xs font-bold tracking-[0.12em] text-subtle-foreground uppercase">{fact.label}</span>
                  <span
                    className={
                      fact.featured
                        ? 'inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-brand-foreground shadow-xs'
                        : 'inline-flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-foreground'
                    }
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                </div>
                <dt className="type-figure text-5xl leading-none text-foreground md:text-[3.5rem]">{fact.figure}</dt>
                <dd className="mt-3.5 text-[0.9375rem] leading-relaxed text-muted-foreground">{fact.text}</dd>
              </div>
            );
          })}
        </dl>
        <p className="mt-8 flex items-start gap-2.5 rounded-xl border border-border bg-card/70 px-4 py-3 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
          <span>{PROMO_CONDITIONS_TEXT}</span>
        </p>
      </Container>
    </section>
  );
}
