import type { Metadata } from 'next';
import { Mail } from 'lucide-react';
import { Wordmark } from '@/components/brand/wordmark';
import { INVOICE_MESSAGES } from '@/lib/billing/policy';
import { BUSINESS } from '@/lib/constants/business';
import { isSafePublicId } from '@/lib/server/public-service';
import { getWorkshopConfig } from '@/lib/workshop/server';
import { FacturarPortal } from './components/facturar-portal';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 60) ?? '';
}

function sanitizeTotal(raw: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const total = Number(raw);
  return Number.isFinite(total) && total >= 0 ? total : null;
}

// Portal transaccional con datos de clientes: no tiene caso indexarlo, esté o no pausado.
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: 'Facturación en línea',
    description: 'Genera la factura (CFDI) de tu servicio desde el enlace de tu orden, o la de tu compra con el folio y el monto de tu ticket.',
    alternates: { canonical: '/facturar' },
    robots: { index: false, follow: false },
  };
}

export default async function FacturarPage({ searchParams }: { searchParams: SearchParams }) {
  const [config, params] = await Promise.all([getWorkshopConfig(), searchParams]);
  // D35: la orden llega con el id de su enlace /s/… (botón «Ir al portal de facturación»); el servidor lo vuelve a validar.
  const link = firstParam(params.orden);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-12">
      <header className="mb-8 flex flex-col items-center gap-4 text-center">
        <Wordmark className="h-5 text-foreground" title="Ranoro" />
        <h1 className="type-display text-2xl text-foreground sm:text-3xl">Facturación en línea</h1>
      </header>

      {config.features.facturacion ? (
        <FacturarPortal
          initialLink={isSafePublicId(link) ? link : null}
          initialFolio={firstParam(params.folio)}
          initialTotal={sanitizeTotal(firstParam(params.total))}
        />
      ) : (
        <section className="rounded-lg border border-border bg-card p-6 text-center shadow-xs" aria-labelledby="paused-title">
          <h2 id="paused-title" className="text-lg font-semibold text-foreground">
            {INVOICE_MESSAGES.paused}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Pide tu factura directamente en el taller o escríbenos por correo.
          </p>
          <a
            href={`mailto:${BUSINESS.email}`}
            className="mt-4 inline-flex min-h-touch items-center gap-2 text-sm font-semibold text-foreground underline underline-offset-4"
          >
            <Mail className="size-4" aria-hidden="true" />
            {BUSINESS.email}
          </a>
        </section>
      )}
    </main>
  );
}
