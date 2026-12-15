import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Mail } from 'lucide-react';
import { BUSINESS } from '@/lib/constants/business';
import type { SiteContact } from '@/lib/site/contact';
import { Container } from './container';

const QUOTE_MAIL = `mailto:${BUSINESS.email}?subject=${encodeURIComponent('Cotización de enderezado y pintura')}`;

/**
 * Sección clara de «Cotiza con fotos» (ámbito .theme-app dentro del sitio, como la maqueta; el CTA sigue en rojo de
 * marca porque es el sitio, D11). En /cotiza monta el formulario del Corte 11 en `#formulario`; en la portada solo
 * explica cómo y lleva al formulario. El correo y WhatsApp (si hay número, D3) quedan como alternativa.
 */
export function QuotePanel({
  contact,
  titleAs = 'h2',
  form,
}: {
  contact: SiteContact;
  titleAs?: 'h1' | 'h2';
  /** El formulario (solo en /cotiza): reemplaza los pasos y deja el correo como alternativa. */
  form?: ReactNode;
}) {
  const Title = titleAs;
  const Subtitle = titleAs === 'h1' ? 'h2' : 'h3';
  return (
    <section aria-labelledby="cotiza-titulo" className="theme-app">
      <Container className="grid gap-12 py-20 md:grid-cols-[1fr_1.2fr] md:py-28">
        <div>
          <Title id="cotiza-titulo" className="type-display text-6xl leading-[0.9] [font-stretch:62%] [font-weight:900] md:text-[5.5rem]">
            Cotiza
            <br />
            con fotos.
          </Title>
          <p className="mt-7 max-w-md text-lg leading-relaxed text-muted-foreground">
            Toma fotos del daño, dinos qué piezas están afectadas y te enviamos tu cotización por pieza. Sin compromiso.
          </p>
        </div>

        <div id="formulario" className="scroll-mt-24 border border-border-strong bg-card p-6 md:p-8">
          {form ? (
            <>
              <Subtitle className="sr-only">Formulario para pedir tu cotización</Subtitle>
              {form}
              <p className="mt-8 border-t border-border pt-6 text-sm leading-relaxed text-muted-foreground">
                ¿Prefieres el correo? Escríbenos a{' '}
                <a href={QUOTE_MAIL} className="font-semibold text-foreground underline underline-offset-4">
                  {BUSINESS.email}
                </a>
                {contact.whatsappUrl ? (
                  <>
                    {' '}o{' '}
                    <a
                      href={contact.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-foreground underline underline-offset-4"
                    >
                      mándanos un WhatsApp
                      <span className="sr-only"> (se abre en otra pestaña)</span>
                    </a>
                  </>
                ) : null}
                . También puedes venir al taller en horario de atención.
              </p>
            </>
          ) : (
            <>
              <Subtitle className="text-xl font-bold">Cómo pedir tu cotización</Subtitle>
              <ol className="mt-5 list-decimal space-y-3 pl-5 text-base leading-relaxed text-muted-foreground marker:font-bold marker:text-foreground">
                <li>Toma fotos del daño: de lejos, para ver la pieza completa, y de cerca.</li>
                <li>Marca las piezas dañadas y anota la marca y el modelo de tu vehículo.</li>
                <li>Mándanos todo con tu nombre y cómo contactarte.</li>
              </ol>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  href="/cotiza#formulario"
                  className="inline-flex min-h-touch items-center gap-2 bg-brand px-5 py-3 font-bold text-brand-foreground transition-colors hover:bg-brand/85"
                >
                  Llenar el formulario
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href={QUOTE_MAIL}
                  className="inline-flex min-h-touch items-center gap-2 border border-border-strong px-5 py-3 font-bold transition-colors hover:bg-accent"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  Enviar por correo
                </a>
                {contact.whatsappUrl ? (
                  <a
                    href={contact.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-touch items-center gap-2 border border-border-strong px-5 py-3 font-bold transition-colors hover:bg-accent"
                  >
                    Enviar por WhatsApp
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">(se abre en otra pestaña)</span>
                  </a>
                ) : null}
              </div>
              <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
                También puedes venir al taller en horario de atención. Al enviarnos tus datos aceptas nuestro{' '}
                <Link href="/legal/privacidad" className="text-foreground underline underline-offset-4">
                  aviso de privacidad
                </Link>
                .
              </p>
            </>
          )}
        </div>
      </Container>
    </section>
  );
}
