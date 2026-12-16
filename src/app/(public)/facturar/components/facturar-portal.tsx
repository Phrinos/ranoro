'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, CheckCircle2, FlaskConical, Loader2, Mail, Search } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { billingCustomerSchema, type BillingCustomer, type BillingCustomerInput } from '@/lib/billing/customer-schema';
import { INVOICE_POLICY_TEXT } from '@/lib/billing/policy';
import type { CreateInvoiceResult, PublicTicketSummary, TicketQuery } from '@/lib/billing/portal';
import { BUSINESS } from '@/lib/constants/business';
import { formatMx, parseAnyDate } from '@/lib/date-mx';
import { formatMXN } from '@/lib/money';
import { taxRegimeLabels } from '@/lib/sat-catalogs';
import { createInvoiceAction, findTicketAction } from '../actions';
import { BillingForm } from './billing-form';

const searchSchema = z.object({
  folio: z.string().trim().min(1, 'Escribe el folio de tu ticket.').max(60, 'El folio es demasiado largo.'),
  total: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Escribe el monto con IVA, por ejemplo 2000 o 2000.50.'),
});
type SearchValues = z.infer<typeof searchSchema>;

type Step = 'search' | 'ticket' | 'done';
/** D35: la orden solo desde el enlace de su portal; el folio tecleado busca solo ventas de mostrador. */
type Mode = 'link' | 'folio';
type DoneResult = Extract<CreateInvoiceResult, { success: true }>;

interface FacturarPortalProps {
  /** Id del enlace /s/… con el que llegó el cliente (lo valida otra vez el servidor). */
  initialLink: string | null;
  initialFolio: string;
  initialTotal: number | null;
}

const KIND_LABEL: Record<PublicTicketSummary['kind'], string> = {
  service: 'Orden de servicio',
  sale: 'Venta en mostrador',
};

function formatTicketDate(iso: string | null): string {
  const date = iso ? parseAnyDate(iso) : null;
  return date ? formatMx(date, "d 'de' MMMM 'de' yyyy, HH:mm 'h'") : 'Sin fecha';
}

export function FacturarPortal({ initialLink, initialFolio, initialTotal }: FacturarPortalProps) {
  const [mode, setMode] = useState<Mode>(initialLink ? 'link' : 'folio');
  const [step, setStep] = useState<Step>('search');
  const [ticket, setTicket] = useState<PublicTicketSummary | null>(null);
  // Con lo que se buscó: el servidor vuelve a buscar con eso al timbrar (nunca con el folio del resumen).
  const [query, setQuery] = useState<TicketQuery | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string> | undefined>();
  const [pending, setPending] = useState<BillingCustomer | null>(null);
  const [draft, setDraft] = useState<BillingCustomerInput | undefined>();
  const [done, setDone] = useState<DoneResult | null>(null);
  const [searching, startSearch] = useTransition();
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const searchForm = useForm<SearchValues>({
    resolver: zodResolver(searchSchema),
    defaultValues: { folio: initialFolio, total: initialTotal === null ? '' : String(initialTotal) },
  });

  useEffect(() => {
    if (step !== 'search') headingRef.current?.focus();
  }, [step]);

  function onSearch(values: SearchValues) {
    search({ folio: values.folio.trim(), total: Number(values.total) });
  }

  function search(searched: TicketQuery) {
    setSearchError(null);
    startSearch(async () => {
      try {
        const result = await findTicketAction(searched);
        if (result.success) {
          setTicket(result.ticket);
          setQuery(searched);
          setStep('ticket');
        } else {
          setSearchError(result.error);
        }
      } catch {
        setSearchError('No pudimos completar la búsqueda. Inténtalo de nuevo en unos minutos.');
      }
    });
  }

  async function confirm() {
    if (!ticket || !query || !pending || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setCreateError(null);
    setFieldErrors(undefined);
    try {
      const result = await createInvoiceAction(pending, query);
      if (result.success) {
        setDone(result);
        setStep('done');
      } else {
        setCreateError(result.error);
        setFieldErrors(result.fieldErrors);
      }
    } catch {
      setCreateError('No pudimos completar la solicitud. Inténtalo de nuevo en unos minutos.');
    } finally {
      setPending(null);
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function switchMode(next: Mode) {
    setSearchError(null);
    setMode(next);
  }

  function reset() {
    setTicket(null);
    setQuery(null);
    setDone(null);
    setDraft(undefined);
    setCreateError(null);
    setFieldErrors(undefined);
    setStep('search');
  }

  if (step === 'done' && done && pending === null) {
    return <ResultCard result={done} email={draft?.email ?? ''} onReset={reset} headingRef={headingRef} />;
  }

  if (step === 'ticket' && ticket) {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle ref={headingRef} tabIndex={-1} className="text-lg outline-hidden">
              Resumen de tu ticket
            </CardTitle>
            <CardDescription>{KIND_LABEL[ticket.kind]}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-muted-foreground">Folio</dt>
              <dd className="text-right font-medium text-foreground">{ticket.folio}</dd>
              <dt className="text-muted-foreground">Fecha</dt>
              <dd className="text-right font-medium text-foreground">{formatTicketDate(ticket.date)}</dd>
            </dl>
            <ul className="divide-y divide-border rounded-md border border-border">
              {ticket.lines.map((line, index) => (
                <li key={`${index}-${line.description}`} className="flex justify-between gap-4 px-3 py-2 text-sm">
                  <span className="text-foreground">{line.description}</span>
                  <span className="shrink-0 tabular-nums text-foreground">{formatMXN(line.amount)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-4 bg-muted px-3 py-2 text-sm font-semibold">
                <span>Total</span>
                <span className="tabular-nums">{formatMXN(ticket.total)}</span>
              </li>
            </ul>
            {ticket.invoiced ? (
              <Alert variant="info">
                <AlertTriangle className="size-4" aria-hidden="true" />
                <AlertTitle>Este ticket ya tiene factura</AlertTitle>
                <AlertDescription>
                  Si no la recibiste, escríbenos a{' '}
                  <a className="font-semibold underline underline-offset-4" href={`mailto:${BUSINESS.email}`}>
                    {BUSINESS.email}
                  </a>
                  .
                </AlertDescription>
              </Alert>
            ) : (
              <div className="space-y-2 text-xs text-muted-foreground">
                <p>{INVOICE_POLICY_TEXT.window}</p>
                <p>{INVOICE_POLICY_TEXT.reissue}</p>
              </div>
            )}
            <Button type="button" variant="outline" onClick={reset}>
              {mode === 'link' ? 'Volver' : 'Buscar otro ticket'}
            </Button>
          </CardContent>
        </Card>

        {ticket.invoiced ? null : (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Datos fiscales</CardTitle>
              <CardDescription>Captúralos como aparecen en tu Constancia de Situación Fiscal.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div aria-live="polite">
                {createError ? (
                  <Alert variant="destructive">
                    <AlertTriangle className="size-4" aria-hidden="true" />
                    <AlertTitle>No se pudo facturar</AlertTitle>
                    <AlertDescription>{createError}</AlertDescription>
                  </Alert>
                ) : null}
              </div>
              <BillingForm
                initialValues={draft}
                serverErrors={fieldErrors}
                submitting={submitting}
                onSubmit={(values) => {
                  setDraft(values);
                  setCreateError(null);
                  setFieldErrors(undefined);
                  setPending(values);
                }}
              />
            </CardContent>
          </Card>
        )}

        <ConfirmDialog
          values={pending}
          submitting={submitting}
          onCancel={() => setPending(null)}
          onConfirm={confirm}
        />
      </div>
    );
  }

  const searchAlert = (
    <div aria-live="polite">
      {searchError ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>No pudimos continuar</AlertTitle>
          <AlertDescription>{searchError}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
  const searchIcon = searching ? (
    <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
  ) : (
    <Search className="mr-2 size-4" aria-hidden="true" />
  );

  if (mode === 'link' && initialLink) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Factura de tu orden de servicio</CardTitle>
          <CardDescription>Llegaste desde el enlace de tu orden. Revisa el resumen y después captura tus datos fiscales.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {searchAlert}
          <Button type="button" size="lg" className="w-full" disabled={searching} onClick={() => search({ link: initialLink })}>
            {searchIcon}
            Ver mi orden
          </Button>
          <Button type="button" variant="link" className="w-full" onClick={() => switchMode('folio')}>
            ¿Quieres facturar una compra de mostrador?
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Busca tu compra de mostrador</CardTitle>
        <CardDescription>Escribe el folio y el total con IVA tal como aparecen en tu ticket de venta.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {searchAlert}
        <Form {...searchForm}>
          <form onSubmit={searchForm.handleSubmit(onSearch)} className="space-y-4" noValidate>
            <FormField
              control={searchForm.control}
              name="folio"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Folio</FormLabel>
                  <FormControl>
                    <Input {...field} maxLength={60} autoComplete="off" autoCapitalize="characters" containerClassName="uppercase" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={searchForm.control}
              name="total"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Total con IVA (MXN)</FormLabel>
                  <FormControl>
                    <Input {...field} inputMode="decimal" autoComplete="off" placeholder="2000.00" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" size="lg" className="w-full" disabled={searching}>
              {searchIcon}
              Buscar ticket
            </Button>
          </form>
        </Form>
        <p className="text-xs text-muted-foreground">
          ¿Es una orden de servicio del taller? Se factura desde el enlace de tu orden, con el botón «Generar factura». Si no
          tienes el enlace, pídelo al taller.
        </p>
        {initialLink ? (
          <Button type="button" variant="link" className="w-full" onClick={() => switchMode('link')}>
            Volver a mi orden
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ConfirmDialog({
  values,
  submitting,
  onCancel,
  onConfirm,
}: {
  values: BillingCustomer | null;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const parsed = values ? billingCustomerSchema.safeParse(values) : null;
  const shown = parsed?.success ? parsed.data : values;

  return (
    <AlertDialog open={values !== null} onOpenChange={(open) => (!open && !submitting ? onCancel() : undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Confirma tus datos fiscales</AlertDialogTitle>
          <AlertDialogDescription>Esto es lo que se va a timbrar. Revísalo con cuidado.</AlertDialogDescription>
        </AlertDialogHeader>
        {shown ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">RFC</dt>
            <dd className="break-all font-medium text-foreground">{shown.rfc}</dd>
            <dt className="text-muted-foreground">Razón social</dt>
            <dd className="font-medium text-foreground">{shown.name}</dd>
            <dt className="text-muted-foreground">Régimen</dt>
            <dd className="font-medium text-foreground">
              {taxRegimeLabels[shown.taxSystem] ?? shown.taxSystem}
            </dd>
            <dt className="text-muted-foreground">Uso del CFDI</dt>
            <dd className="font-medium text-foreground">{shown.cfdiUse}</dd>
            <dt className="text-muted-foreground">Código postal</dt>
            <dd className="font-medium text-foreground">{shown.address.zip}</dd>
            <dt className="text-muted-foreground">Correo</dt>
            <dd className="break-all font-medium text-foreground">{shown.email}</dd>
          </dl>
        ) : null}
        <p className="text-xs text-muted-foreground">Si hay datos erróneos: {INVOICE_POLICY_TEXT.reissue}</p>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Corregir datos</AlertDialogCancel>
          <Button type="button" onClick={onConfirm} disabled={submitting}>
            {submitting ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
            Confirmar y facturar
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ResultCard({
  result,
  email,
  onReset,
  headingRef,
}: {
  result: DoneResult;
  email: string;
  onReset: () => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle ref={headingRef} tabIndex={-1} className="flex items-center gap-2 text-lg outline-hidden">
          <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
          {result.pending ? 'Tu factura está en proceso' : result.alreadyInvoiced ? 'Este ticket ya estaba facturado' : 'Tu factura está lista'}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4" aria-live="polite">
        {result.testMode ? (
          <Alert variant="warning">
            <FlaskConical className="size-4" aria-hidden="true" />
            <AlertTitle>Factura de prueba</AlertTitle>
            <AlertDescription>Factura de prueba, sin validez fiscal.</AlertDescription>
          </Alert>
        ) : null}
        {result.emailSent ? (
          <Alert variant="success">
            <Mail className="size-4" aria-hidden="true" />
            <AlertDescription>Te enviamos el PDF y el XML a {email}.</AlertDescription>
          </Alert>
        ) : (
          <Alert variant="warning">
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertDescription>
              {result.pending
                ? 'El SAT todavía no termina de timbrar tu factura. Te la enviaremos por correo cuando quede lista; si no te llega, escríbenos a '
                : result.alreadyInvoiced
                  ? 'Si no recibiste el PDF y el XML, escríbenos a '
                  : 'La factura quedó timbrada pero no pudimos enviarla por correo; escríbenos a '}
              <a className="font-semibold underline underline-offset-4" href={`mailto:${BUSINESS.email}`}>
                {BUSINESS.email}
              </a>
              .
            </AlertDescription>
          </Alert>
        )}
        <Button type="button" variant="outline" onClick={onReset}>
          Facturar otro ticket
        </Button>
      </CardContent>
    </Card>
  );
}
