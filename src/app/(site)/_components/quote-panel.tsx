import Link from 'next/link';
import { ArrowUpRight, Mail } from 'lucide-react';
import { BUSINESS } from '@/lib/constants/business';
import type { SiteContact } from '@/lib/site/contact';
import { Container } from './container';

const QUOTE_MAIL = `mailto:${BUSINESS.email}?subject=${encodeURIComponent('Cotización de enderezado y pintura')}`;

/**
 * Sección clara de «Cotiza con fotos» (ámbito .theme-app dentro del sitio, como la maqueta; el CTA sigue en rojo de
 * marca porque es el sitio, D11). El formulario con fotos lo
 * monta el Corte 11 en `#formulario`; mientras tanto, la cotización llega por correo, WhatsApp (si hay número, D3) o en
 * el taller.
 */
export function QuotePanel({ contact, titleAs = 'h2' }: { contact: SiteContact; titleAs?: 'h1' | 'h2' }) {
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

        <div id="formulario" className="border border-border-strong bg-card p-6 md:p-8">
          <Subtitle className="text-xl font-bold">Cómo pedir tu cotización</Subtitle>
          <ol className="mt-5 list-decimal space-y-3 pl-5 text-base leading-relaxed text-muted-foreground marker:font-bold marker:text-foreground">
            <li>Toma fotos del daño: de lejos, para ver la pieza completa, y de cerca.</li>
            <li>Anota la marca, el modelo y el año de tu vehículo.</li>
            <li>Mándanos todo con tu nombre y cómo contactarte.</li>
          </ol>
          <div className="mt-7 flex flex-wrap gap-3">
            <a
              href={QUOTE_MAIL}
              className="inline-flex min-h-touch items-center gap-2 bg-brand px-5 py-3 font-bold text-brand-foreground transition-colors hover:bg-brand/85"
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
        </div>
      </Container>
    </section>
  );
}
