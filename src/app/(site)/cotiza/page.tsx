import { BUSINESS } from '@/lib/constants/business';
import { getSiteContact } from '@/lib/site/contact';
import { PROMO_LINE, sitePageLabel } from '@/lib/site/content';
import { breadcrumbGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { Container } from '../_components/container';
import { JsonLd } from '../_components/json-ld';
import { AddressLines, ContactList, MapEmbed, MapsButton } from '../_components/location';
import { QuoteForm } from '../_components/quote-form';
import { QuotePanel } from '../_components/quote-panel';

const PATH = '/cotiza';
const TRAIL = [
  { name: 'Inicio', path: '/' },
  { name: sitePageLabel(PATH), path: PATH },
];

export const metadata = siteMetadata({
  path: PATH,
  title: 'Cotiza con fotos tu enderezado y pintura',
  description: `Mándanos fotos del daño y te cotizamos pieza por pieza. ${PROMO_LINE}. Taller en ${BUSINESS.address.city}, ${BUSINESS.address.stateAbbr}`,
});

export default async function QuotePage() {
  const contact = await getSiteContact();
  return (
    <>
      <QuotePanel contact={contact} titleAs="h1" form={<QuoteForm hoursText={BUSINESS.hours.text} />} />

      <section aria-labelledby="valoracion" className="theme-app bg-background py-16 md:py-24">
        <Container>
          <div className="grid items-center gap-10 rounded-3xl border border-border bg-card p-6 shadow-md sm:p-10 lg:grid-cols-[1fr_1.3fr]">
            <div>
              <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Valoración presencial</p>
              <h2 id="valoracion" className="mt-2 text-3xl font-extrabold tracking-tight text-card-foreground sm:text-4xl">
                O ven directo al taller
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                En la valoración revisamos el daño, el color y las piezas, y te damos el precio de cada una al momento.
              </p>
              <AddressLines className="mt-6 text-base leading-relaxed text-muted-foreground sm:text-lg" />
              <div className="mt-7">
                <ContactList contact={contact} />
              </div>
              <div className="mt-8">
                <MapsButton />
              </div>
            </div>
            <MapEmbed />
          </div>
        </Container>
      </section>

      <JsonLd data={breadcrumbGraph(TRAIL)} />
    </>
  );
}
