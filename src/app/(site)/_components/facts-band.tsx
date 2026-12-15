import { BUSINESS, PROMO } from '@/lib/constants/business';
import { PROMO_CONDITIONS_TEXT, PROMO_PRICE_TEXT, PROMISE_START_TEXT } from '@/lib/site/content';
import { Container } from './container';

/** Las tres cifras de la promoción (D7, D8, D9) con sus condiciones. */
export function FactsBand({ headingLevel = 'h2' }: { headingLevel?: 'h2' | 'h3' }) {
  const Heading = headingLevel;
  const facts = [
    { figure: PROMO_PRICE_TEXT, text: `por ${PROMO.unit}. IVA incluido.` },
    { figure: `${PROMO.maxBusinessDays} días`, text: `hábiles o menos, ${PROMISE_START_TEXT}.` },
    { figure: `${BUSINESS.warranty.months} meses`, text: `de garantía en ${BUSINESS.warranty.coverage}.` },
  ];
  return (
    <section aria-labelledby="cifras-promo" className="border-y border-border">
      <Container className="py-14 md:py-16">
        <Heading id="cifras-promo" className="sr-only">
          La promoción en cifras
        </Heading>
        <dl className="grid gap-10 md:grid-cols-3">
          {facts.map((fact) => (
            <div key={fact.figure}>
              <dt className="type-figure text-6xl leading-none md:text-[4rem]">{fact.figure}</dt>
              <dd className="mt-3 text-base leading-relaxed text-foreground/85">{fact.text}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-10 max-w-4xl text-[0.8125rem] leading-relaxed text-muted-foreground">{PROMO_CONDITIONS_TEXT}</p>
      </Container>
    </section>
  );
}
