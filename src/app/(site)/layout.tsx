import type { Viewport } from 'next';
import { tokenHex } from '@/lib/design/tokens';
import { getSiteContact } from '@/lib/site/contact';
import { siteGraph } from '@/lib/site/json-ld';
import { JsonLd } from './_components/json-ld';
import { SiteFooter } from './_components/site-footer';
import { SiteHeader } from './_components/site-header';

// ISR: las páginas se prerenderizan y se regeneran cada 10 min para tomar el teléfono y el WhatsApp de Opciones (D3).
export const revalidate = 600;

export const viewport: Viewport = {
  themeColor: tokenHex('site', 'background'),
};

/** Sitio público híbrido: barra, hero y bandas oscuras (.theme-site) alternadas con secciones claras (.theme-app). */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const contact = await getSiteContact();
  return (
    <div className="theme-site flex min-h-svh flex-col">
      <a
        href="#contenido"
        className="sr-only z-50 rounded-md bg-primary px-4 py-3 font-bold text-primary-foreground shadow-lg focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Saltar al contenido
      </a>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className="flex-1 focus:outline-none">
        {children}
      </main>
      <SiteFooter contact={contact} />
      <JsonLd data={siteGraph({ telephone: contact.phoneE164 })} />
    </div>
  );
}
