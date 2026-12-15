import { BUSINESS, formatBusinessAddress } from '@/lib/constants/business';
import { getSiteContact } from '@/lib/site/contact';
import { HOURS_TEXT, sitePageLabel } from '@/lib/site/content';
import { breadcrumbGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { Container } from '../_components/container';
import { CtaBand } from '../_components/cta-band';
import { JsonLd } from '../_components/json-ld';
import { AddressLines, ContactList, MapEmbed, MapsButton } from '../_components/location';
import { PageIntro } from '../_components/page-intro';

const PATH = '/ubicacion';
const TRAIL = [
  { name: 'Inicio', path: '/' },
  { name: sitePageLabel(PATH), path: PATH },
];

export const metadata = siteMetadata({
  path: PATH,
  title: `Ubicación y horario del taller en ${BUSINESS.address.city}`,
  description: `Estamos en ${formatBusinessAddress()} ${HOURS_TEXT}`,
});

export default async function LocationPage() {
  const contact = await getSiteContact();
  return (
    <>
      <PageIntro eyebrow="Ubicación" title="Visítanos." trail={TRAIL}>
        <p>
          Taller de enderezado y pintura en {BUSINESS.address.city}, {BUSINESS.address.stateAbbr} {HOURS_TEXT}
        </p>
      </PageIntro>

      <section aria-labelledby="como-llegar">
        <Container className="grid gap-12 pb-20 md:grid-cols-[1.4fr_1fr] md:pb-28">
          <MapEmbed />
          <div>
            <h2 id="como-llegar" className="text-2xl font-bold">
              Dirección
            </h2>
            <AddressLines className="mt-4 text-xl leading-normal" />
            <div className="mt-8">
              <ContactList contact={contact} />
            </div>
            <div className="mt-9">
              <MapsButton />
            </div>
          </div>
        </Container>
      </section>

      <CtaBand title="Ven a tu valoración." />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
    </>
  );
}
