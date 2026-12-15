
import React from 'react';
import { useFormContext } from 'react-hook-form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField, FormItem, FormLabel, FormControl } from '@/components/ui/form';
import { Checkbox } from '@/components/ui/checkbox';
import { Slider } from '@/components/ui/slider';
import { Bold } from 'lucide-react';
import type { TicketSettings } from '@/lib/workshop/config';

type IdentityLine = 'name' | 'addressLine1' | 'addressLine2' | 'cityState' | 'phone';

const LINES: Array<{ key: IdentityLine; label: string; prefix?: string }> = [
  { key: 'name', label: 'Nombre del taller' },
  { key: 'addressLine1', label: 'Calle y número' },
  { key: 'addressLine2', label: 'Colonia y C.P.' },
  { key: 'cityState', label: 'Ciudad y estado' },
  { key: 'phone', label: 'Teléfono', prefix: 'Tel: ' },
];

interface InformacionNegocioCardProps {
  identity: Pick<TicketSettings, IdentityLine>;
  defaultHeaderFontSize: number;
}

export const InformacionNegocioCard: React.FC<InformacionNegocioCardProps> = ({ identity, defaultHeaderFontSize }) => {
  const { control } = useFormContext();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Información del Negocio</CardTitle>
        <CardDescription>Sale de Opciones › Mi Taller. Aquí solo eliges qué líneas van en negritas; las vacías no se imprimen.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-6">
        {LINES.map(({ key, label, prefix }) => {
          const value = identity[key];
          return (
            <FormField
              key={key}
              control={control}
              name={`${key}Bold`}
              render={({ field }) => (
                <FormItem className="flex items-center justify-between gap-3 space-y-0 rounded-md border px-3 py-2">
                  <div className="min-w-0">
                    <FormLabel className="text-xs text-muted-foreground">{label}</FormLabel>
                    <p className={value ? 'truncate text-sm' : 'text-sm italic text-muted-foreground'}>
                      {value ? `${prefix ?? ''}${value}` : 'Sin capturar (no se imprime)'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5" title="Negrita">
                    <FormControl>
                      <Checkbox checked={field.value} onCheckedChange={field.onChange} aria-label={`Negrita en ${label}`} />
                    </FormControl>
                    <Bold className="h-4 w-4" />
                  </div>
                </FormItem>
              )}
            />
          );
        })}
        <FormField
          control={control}
          name="headerFontSize"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Tamaño Fuente (Encabezado): {field.value ?? defaultHeaderFontSize}px</FormLabel>
              <FormControl>
                <Slider
                  value={[field.value ?? defaultHeaderFontSize]}
                  onValueChange={(value) => field.onChange(value[0])}
                  min={8}
                  max={16}
                  step={1}
                />
              </FormControl>
            </FormItem>
          )}
        />
      </CardContent>
    </Card>
  );
};
