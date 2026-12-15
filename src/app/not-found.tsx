import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '@/components/brand/wordmark';
import { CtaLink } from './(site)/_components/cta-link';

// Next agrega su propio `noindex` al 404; este reemplaza el `index, follow` que hereda del layout raíz.
export const metadata: Metadata = {
  title: 'Página no encontrada',
  robots: { index: false, follow: true },
};

/**
 * El 404 de todo el dominio (sitio y panel) con la cara del sitio. Va ligero a propósito: Next incrusta este árbol en
 * el payload de cada página, así que no lleva el encabezado ni el pie completos.
 */
export default function NotFound() {
  return (
    <div className="theme-site flex min-h-svh flex-col">
      <main className="mx-auto flex w-full max-w-[80rem] flex-1 flex-col justify-center px-5 py-16 md:px-10">
        <Link href="/" className="inline-flex min-h-touch w-fit items-center" aria-label="Ranoro, ir al inicio">
          <Wordmark variant="condensed" title="" className="h-7" />
        </Link>
        <p className="mt-12 text-xs font-medium tracking-[0.22em] text-brand-text uppercase md:text-[0.8125rem]">Error 404</p>
        <h1 className="mt-4 type-display text-5xl leading-[0.9] sm:text-7xl md:text-[6rem]">Página no encontrada.</h1>
        <p className="mt-6 max-w-xl text-lg text-muted-foreground">
          La página que buscas no existe o cambió de dirección. Vuelve al inicio o cotiza la reparación de tu auto.
        </p>
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <CtaLink href="/">Volver al inicio</CtaLink>
          <CtaLink href="/cotiza" variant="outline">
            Cotiza con fotos
          </CtaLink>
        </div>
      </main>
    </div>
  );
}
