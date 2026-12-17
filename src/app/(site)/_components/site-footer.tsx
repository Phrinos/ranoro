import Link from 'next/link';
import { Clock, Mail, MapPin, Phone } from 'lucide-react';
import { RanoroLogo } from '@/components/brand/ranoro-logo';
import { BUSINESS, formatBusinessAddress } from '@/lib/constants/business';
import { HOURS_TEXT, MAIN_NAV, PROMO_LINE } from '@/lib/site/content';
import type { SiteContact } from '@/lib/site/contact';

export function SiteFooter({ contact }: { contact: SiteContact }) {
  const year = new Date().getFullYear();
  return (
    <footer className="theme-site border-t border-border bg-background text-sm text-muted-foreground">
      <div className="mx-auto grid w-full max-w-[80rem] gap-10 px-5 py-14 md:grid-cols-[1.5fr_1fr_1.1fr] md:px-10 md:py-16">
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3.5">
            <RanoroLogo alt={BUSINESS.name} className="h-8" />
            <span className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              Enderezado y pintura · {BUSINESS.address.city}, {BUSINESS.address.stateAbbr}
            </span>
          </div>
          <p className="max-w-md text-base leading-relaxed text-foreground/90">{PROMO_LINE}.</p>
          <div className="space-y-2.5 text-sm">
            <p className="flex items-start gap-2.5 leading-relaxed">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />
              <span>{formatBusinessAddress()}</span>
            </p>
            <p className="flex items-start gap-2.5 leading-relaxed">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />
              <span>{HOURS_TEXT}</span>
            </p>
          </div>
        </div>

        <nav aria-label="Sitio">
          <p className="mb-4 text-xs font-bold tracking-[0.16em] text-foreground uppercase">Sitio</p>
          <ul className="space-y-2.5">
            {MAIN_NAV.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="transition-colors hover:text-foreground">
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/cotiza" className="font-semibold text-brand-text transition-colors hover:text-foreground">
                Cotiza con fotos
              </Link>
            </li>
          </ul>
        </nav>

        <div>
          <p className="mb-4 text-xs font-bold tracking-[0.16em] text-foreground uppercase">Contacto</p>
          <ul className="space-y-3">
            <li className="flex items-center gap-2.5">
              <Mail className="h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />
              <a href={`mailto:${BUSINESS.email}`} className="transition-colors hover:text-foreground">
                {BUSINESS.email}
              </a>
            </li>
            {contact.phoneE164 && contact.phoneDisplay ? (
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />
                <a href={`tel:${contact.phoneE164}`} className="transition-colors hover:text-foreground">
                  {contact.phoneDisplay}
                </a>
              </li>
            ) : null}
            {contact.whatsappUrl ? (
              <li>
                <a
                  href={contact.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-card px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-secondary"
                >
                  Escribir por WhatsApp
                </a>
              </li>
            ) : null}
            <li className="flex flex-wrap gap-3 pt-1">
              <a
                href={BUSINESS.social.facebook}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground/85 transition-colors hover:border-border-strong hover:text-foreground"
              >
                Facebook
              </a>
              <a
                href={BUSINESS.social.instagram}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground/85 transition-colors hover:border-border-strong hover:text-foreground"
              >
                Instagram
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-border/80">
        <div className="mx-auto flex w-full max-w-[80rem] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-6 text-xs md:px-10">
          <p>
            © {year} {BUSINESS.name}. Las fotografías del sitio son ilustrativas.
          </p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            <li>
              <Link href="/legal/privacidad" className="transition-colors hover:text-foreground">
                Aviso de privacidad
              </Link>
            </li>
            <li>
              <Link href="/legal/terminos" className="transition-colors hover:text-foreground">
                Términos y condiciones
              </Link>
            </li>
            <li>
              <Link href="/login" prefetch={false} className="transition-colors hover:text-foreground">
                Acceso al taller
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
