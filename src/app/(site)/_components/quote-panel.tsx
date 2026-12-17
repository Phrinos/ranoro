import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Camera, CheckCircle2, Mail } from 'lucide-react';
import { BUSINESS } from '@/lib/constants/business';
import type { SiteContact } from '@/lib/site/contact';
import { AmbientImage } from './ambient-image';
import { Container } from './container';

const QUOTE_MAIL = `mailto:${BUSINESS.email}?subject=${encodeURIComponent('Cotización de enderezado y pintura')}`;

/**
 * Sección clara de «Cotiza con fotos» (.theme-app). En /cotiza monta el formulario real en `#formulario`; en la
 * portada presenta el proceso visual con fotografía de valoración y accesos rápidos.
 */
export function QuotePanel({
  contact,
  titleAs = 'h2',
  form,
}: {
  contact: SiteContact;
  titleAs?: 'h1' | 'h2';
  /** El formulario (solo en /cotiza): reemplaza los pasos y deja correo/WhatsApp como alternativa. */
  form?: ReactNode;
}) {
  const Title = titleAs;
  const Subtitle = titleAs === 'h1' ? 'h2' : 'h3';
  const steps = [
    'Toma fotos claras del daño: una de lejos para ver la pieza completa y otra de cerca.',
    'Selecciona las piezas afectadas y escribe marca, modelo y año de tu vehículo.',
    'Envía tus datos de contacto y te respondemos con tu cotización pieza por pieza.',
  ];

  return (
    <section aria-labelledby="cotiza-titulo" className="theme-app border-y border-border bg-background">
      <Container className="grid items-start gap-12 py-20 lg:grid-cols-[1fr_1.2fr] lg:py-24">
        <div className="space-y-6">
          <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1 text-xs font-bold tracking-[0.14em] text-brand-text uppercase shadow-xs">
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            Sin compromiso
          </p>
          <Title id="cotiza-titulo" className="text-4xl font-extrabold tracking-tight text-foreground sm:text-5xl">
            Cotiza con fotos
          </Title>
          <p className="max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">
            Mándanos fotos del daño, dinos qué piezas están afectadas y te enviamos tu cotización clara por pieza antes
            de traer tu vehículo al taller.
          </p>

          <figure className="overflow-hidden rounded-2xl border border-border bg-card shadow-md">
            <AmbientImage
              id="ambiente-valoracion"
              alt="Asesor de taller comparando muestras de color junto a la salpicadera de un auto en la bahía de valoración"
              sizes="(min-width: 1024px) 42vw, 100vw"
              className="rounded-none"
            />
            <figcaption className="flex items-center gap-2.5 border-t border-border px-4 py-3 text-xs font-medium text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              En tu cita de valoración confirmamos el color exacto y el precio de cada pieza.
            </figcaption>
          </figure>
        </div>

        <div id="formulario" className="scroll-mt-24 rounded-2xl border border-border bg-card p-6 shadow-lg sm:p-8">
          {form ? (
            <>
              <Subtitle className="sr-only">Formulario para pedir tu cotización</Subtitle>
              {form}
              <p className="mt-8 border-t border-border pt-6 text-sm leading-relaxed text-muted-foreground">
                ¿Prefieres otro canal? Escríbenos a{' '}
                <a href={QUOTE_MAIL} className="font-semibold text-foreground underline underline-offset-4 hover:text-brand-text">
                  {BUSINESS.email}
                </a>
                {contact.whatsappUrl ? (
                  <>
                    {' '}o{' '}
                    <a
                      href={contact.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-foreground underline underline-offset-4 hover:text-brand-text"
                    >
                      mándanos un WhatsApp
                      <span className="sr-only"> (se abre en otra pestaña)</span>
                    </a>
                  </>
                ) : null}
                . También puedes acudir directamente al taller en horario de atención.
              </p>
            </>
          ) : (
            <>
              <Subtitle className="text-2xl font-bold tracking-tight text-card-foreground">
                Cómo pedir tu cotización
              </Subtitle>
              <p className="mt-2 text-sm text-muted-foreground">
                Te toma menos de dos minutos desde tu celular.
              </p>
              <ol className="mt-6 space-y-4">
                {steps.map((text, index) => (
                  <li key={text} className="flex items-start gap-3.5 rounded-xl bg-muted/65 p-4">
                    <span
                      className="type-figure inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground"
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                    <span className="text-sm leading-relaxed text-foreground sm:text-[0.9375rem]">{text}</span>
                  </li>
                ))}
              </ol>

              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  href="/cotiza#formulario"
                  className="inline-flex min-h-touch items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-bold text-primary-foreground shadow-md transition-all hover:bg-primary/90 hover:shadow-lg sm:text-base"
                >
                  Llenar el formulario
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href={QUOTE_MAIL}
                  className="inline-flex min-h-touch items-center gap-2 rounded-full border border-border-strong bg-card px-5 py-3 text-sm font-bold text-foreground transition-colors hover:bg-accent"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  Enviar por correo
                </a>
                {contact.whatsappUrl ? (
                  <a
                    href={contact.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-touch items-center gap-2 rounded-full border border-border-strong bg-card px-5 py-3 text-sm font-bold text-foreground transition-colors hover:bg-accent"
                  >
                    WhatsApp
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">(se abre en otra pestaña)</span>
                  </a>
                ) : null}
              </div>

              <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
                También puedes venir al taller en horario de atención. Al enviarnos tus datos aceptas nuestro{' '}
                <Link href="/legal/privacidad" className="font-semibold text-foreground underline underline-offset-4">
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
