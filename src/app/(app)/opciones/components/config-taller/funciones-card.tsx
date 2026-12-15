import React from 'react';
import { useFormContext } from 'react-hook-form';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { FormField, FormItem, FormLabel, FormControl, FormDescription } from '@/components/ui/form';
import { Switch } from '@/components/ui/switch';
import { ToggleRight } from 'lucide-react';
import type { WorkshopProfileFormValues } from '@/lib/workshop/forms';

const FEATURES: Array<{ name: 'features.mecanica' | 'features.facturacion'; label: string; description: string }> = [
  {
    name: 'features.mecanica',
    label: 'Mecánica',
    description: 'Muestra lo mecánico (checklist, kilometraje, próximo servicio y lista de precios). Apagada, el taller opera solo enderezado y pintura; nada se borra.',
  },
  {
    name: 'features.facturacion',
    label: 'Facturación',
    description: 'Permite timbrar CFDI. Enciéndela solo cuando el domicilio fiscal esté actualizado en el SAT y en Facturapi.',
  },
];

export const FuncionesCard: React.FC = () => {
  const { control } = useFormContext<WorkshopProfileFormValues>();

  return (
    <Card className="overflow-hidden border-border/50 shadow-xs">
      <CardHeader className="bg-linear-to-r from-muted/50 to-muted/10 border-b border-border/50 pb-6">
        <CardTitle className="text-xl flex items-center gap-2">
          <ToggleRight className="h-5 w-5 text-primary" />
          Funciones
        </CardTitle>
        <CardDescription>Enciende o apaga módulos completos del sistema.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 pt-6">
        {FEATURES.map((feature) => (
          <FormField
            key={feature.name}
            control={control}
            name={feature.name}
            render={({ field }) => (
              <FormItem className="flex items-start justify-between gap-4 space-y-0">
                <div className="space-y-1">
                  <FormLabel className="text-sm font-semibold">{feature.label}</FormLabel>
                  <FormDescription className="text-xs">{feature.description}</FormDescription>
                </div>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} aria-label={feature.label} />
                </FormControl>
              </FormItem>
            )}
          />
        ))}
      </CardContent>
    </Card>
  );
};
