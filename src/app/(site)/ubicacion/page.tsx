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
      <PageIntro
        eyebrow="Ubicación"
        title={`Visítanos en ${BUSINESS.address.city}.`}
        trail={TRAIL}
        image={{
          id: 'ambiente-valoracion',
          alt: 'Bahía de recepción y valoración de color en el taller Ranoro',
        }}
      >
        <p>
          Taller de enderezado y pintura en {BUSINESS.address.city}, {BUSINESS.address.stateAbbr} {HOURS_TEXT}
        </p>
      </PageIntro>

      <section aria-labelledby="como-llegar" className="theme-app bg-background pt-16 md:pt-20">
        <Container>
          <div className="grid items-center gap-10 rounded-3xl border border-border bg-card p-6 shadow-md sm:p-10 lg:grid-cols-[1.4fr_1fr]">
            <MapEmbed />
            <div>
              <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Cómo llegar</p>
              <h2 id="como-llegar" className="mt-2 text-2xl font-extrabold tracking-tight text-card-foreground sm:text-3xl">
                Dirección del taller
              </h2>
              <AddressLines className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg" />
              <div className="mt-7">
                <ContactList contact={contact} />
              </div>
              <div className="mt-8">
                <MapsButton />
              </div>
            </div>
          </div>
        </Container>
      </section>

      <CtaBand title="Ven a tu valoración." />
      <JsonLd data={breadcrumbGraph(TRAIL)} />
    </>
  );
}
