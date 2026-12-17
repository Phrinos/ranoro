'use client';

import { useEffect, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  billingCustomerSchema,
  normalizeRfc,
  type BillingCustomer,
  type BillingCustomerInput,
} from '@/lib/billing/customer-schema';
import { TAX_REGIMES, cfdiUsesForRegime, detectarTipoPersona } from '@/lib/sat-catalogs';

const EMPTY_VALUES: BillingCustomerInput = { rfc: '', name: '', email: '', address: { zip: '' }, taxSystem: '', cfdiUse: '' };

interface BillingFormProps {
  onSubmit: (values: BillingCustomer) => void;
  /** Lo capturado antes, para volver del diálogo de confirmación sin perderlo. */
  initialValues?: BillingCustomerInput;
  /** Errores por campo que devolvió el servidor (claves con punto, p. ej. `address.zip`). */
  serverErrors?: Record<string, string>;
  submitting?: boolean;
}

export function BillingForm({ onSubmit, initialValues, serverErrors, submitting = false }: BillingFormProps) {
  const form = useForm<BillingCustomerInput, unknown, BillingCustomer>({
    resolver: zodResolver(billingCustomerSchema),
    defaultValues: initialValues ?? EMPTY_VALUES,
  });
  const { control, setValue, getValues, setError } = form;

  const rfc = useWatch({ control, name: 'rfc' });
  const taxSystem = useWatch({ control, name: 'taxSystem' });
  const persona = detectarTipoPersona(normalizeRfc(rfc));

  const regimes = useMemo(
    () => TAX_REGIMES.filter((r) => (persona === 'fisica' ? r.fisica : persona === 'moral' ? r.moral : true)),
    [persona],
  );
  const cfdiUses = useMemo(() => cfdiUsesForRegime(taxSystem), [taxSystem]);

  useEffect(() => {
    if (taxSystem && !regimes.some((r) => r.code === taxSystem)) {
      setValue('taxSystem', '');
      setValue('cfdiUse', '');
    }
  }, [regimes, taxSystem, setValue]);

  useEffect(() => {
    const current = getValues('cfdiUse');
    if (current && !cfdiUses.some((u) => u.code === current)) setValue('cfdiUse', '');
  }, [cfdiUses, getValues, setValue]);

  useEffect(() => {
    if (!serverErrors) return;
    for (const [path, message] of Object.entries(serverErrors)) {
      if (path === 'rfc' || path === 'name' || path === 'email' || path === 'address.zip' || path === 'taxSystem' || path === 'cfdiUse') {
        setError(path, { type: 'server', message });
      }
    }
  }, [serverErrors, setError]);

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <FormField
          control={control}
          name="rfc"
          render={({ field }) => (
            <FormItem>
              <FormLabel>RFC</FormLabel>
              <FormControl>
                <Input {...field} containerClassName="uppercase" maxLength={13} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XAXX010101000" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Nombre o razón social</FormLabel>
              <FormControl>
                <Input {...field} containerClassName="uppercase" maxLength={254} autoComplete="organization" autoCapitalize="characters" />
              </FormControl>
              <FormDescription>
                Tal como aparece en tu Constancia de Situación Fiscal, sin el régimen societario (por ejemplo, sin &quot;S.A. de C.V.&quot;).
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="address.zip"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Código postal fiscal</FormLabel>
              <FormControl>
                <Input {...field} inputMode="numeric" maxLength={5} autoComplete="postal-code" placeholder="34000" />
              </FormControl>
              <FormDescription>El del domicilio fiscal.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="taxSystem"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Régimen fiscal</FormLabel>
              <Select value={field.value} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger ref={field.ref} onBlur={field.onBlur}>
                    <SelectValue placeholder="Elige tu régimen" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {regimes.map((r) => (
                    <SelectItem key={r.code} value={r.code}>
                      {r.code} - {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="cfdiUse"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Uso del CFDI</FormLabel>
              <Select value={field.value} onValueChange={field.onChange} disabled={!taxSystem}>
                <FormControl>
                  <SelectTrigger ref={field.ref} onBlur={field.onBlur}>
                    <SelectValue placeholder={taxSystem ? 'Elige el uso' : 'Primero elige tu régimen'} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {cfdiUses.map((u) => (
                    <SelectItem key={u.code} value={u.code}>
                      {u.code} - {u.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Correo electrónico</FormLabel>
              <FormControl>
                <Input {...field} type="email" autoComplete="email" inputMode="email" />
              </FormControl>
              <FormDescription>Ahí te enviamos el PDF y el XML de tu factura.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <Button type="submit" size="lg" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
          Revisar y facturar
        </Button>
      </form>
    </Form>
  );
}
