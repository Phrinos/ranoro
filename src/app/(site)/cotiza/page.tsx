import { BUSINESS } from '@/lib/constants/business';
import { getSiteContact } from '@/lib/site/contact';
import { PROMO_LINE, sitePageLabel } from '@/lib/site/content';
import { breadcrumbGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { Container } from '../_components/container';
import { JsonLd } from '../_components/json-ld';
import { AddressLines, ContactList, MapSchematic, MapsButton } from '../_components/location';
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

      <section aria-labelledby="valoracion">
        <Container className="grid gap-12 py-20 md:grid-cols-[1fr_1.3fr] md:py-28">
          <div>
            <h2 id="valoracion" className="type-display text-5xl leading-[0.9] md:text-7xl">
              O ven al taller.
            </h2>
            <p className="mt-6 max-w-md text-[1.0625rem] leading-relaxed text-foreground/85">
              En la valoración revisamos el daño, el color y las piezas, y te damos el precio de cada una.
            </p>
            <AddressLines className="mt-8 text-xl leading-normal" />
            <div className="mt-8">
              <ContactList contact={contact} />
            </div>
            <div className="mt-9">
              <MapsButton />
            </div>
          </div>
          <MapSchematic />
        </Container>
      </section>

      <JsonLd data={breadcrumbGraph(TRAIL)} />
    </>
  );
}
