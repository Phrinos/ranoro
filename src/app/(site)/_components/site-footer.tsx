import Link from 'next/link';
import { Wordmark } from '@/components/brand/wordmark';
import { BUSINESS, formatBusinessAddress } from '@/lib/constants/business';
import { HOURS_TEXT, MAIN_NAV, PROMO_LINE } from '@/lib/site/content';
import type { SiteContact } from '@/lib/site/contact';

export function SiteFooter({ contact }: { contact: SiteContact }) {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-border text-sm text-muted-foreground">
      <div className="mx-auto grid w-full max-w-[80rem] gap-10 px-5 py-12 md:grid-cols-[1.4fr_1fr_1fr] md:px-10">
        <div className="space-y-4">
          <p className="flex items-center gap-3 text-foreground">
            <Wordmark variant="condensed" title="Ranoro" className="h-5" />
            <span className="text-muted-foreground">Enderezado y pintura · {BUSINESS.address.city}, {BUSINESS.address.stateAbbr}</span>
          </p>
          <p>{PROMO_LINE}.</p>
          <address className="not-italic leading-relaxed">
            {formatBusinessAddress()}
            <br />
            {HOURS_TEXT}
          </address>
        </div>

        <nav aria-label="Sitio">
          <p className="mb-3 type-eyebrow">Sitio</p>
          <ul className="space-y-2">
            {MAIN_NAV.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="hover:text-foreground">
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/cotiza" className="hover:text-foreground">
                Cotiza con fotos
              </Link>
            </li>
          </ul>
        </nav>

        <div>
          <p className="mb-3 type-eyebrow">Contacto</p>
          <ul className="space-y-2">
            <li>
              <a href={`mailto:${BUSINESS.email}`} className="hover:text-foreground">
                {BUSINESS.email}
              </a>
            </li>
            {contact.phoneE164 && contact.phoneDisplay ? (
              <li>
                <a href={`tel:${contact.phoneE164}`} className="hover:text-foreground">
                  {contact.phoneDisplay}
                </a>
              </li>
            ) : null}
            {contact.whatsappUrl ? (
              <li>
                <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
                  WhatsApp
                </a>
              </li>
            ) : null}
            <li>
              <a href={BUSINESS.social.facebook} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
                Facebook
              </a>
            </li>
            <li>
              <a href={BUSINESS.social.instagram} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
                Instagram
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-border">
        <div className="mx-auto flex w-full max-w-[80rem] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-6 md:px-10">
          <p>
            © {year} {BUSINESS.name}. Las fotografías del sitio son ilustrativas.
          </p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            <li>
              <Link href="/legal/privacidad" className="hover:text-foreground">
                Aviso de privacidad
              </Link>
            </li>
            <li>
              <Link href="/legal/terminos" className="hover:text-foreground">
                Términos
              </Link>
            </li>
            <li>
              <Link href="/login" prefetch={false} className="hover:text-foreground">
                Ingresar
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
