
import React from 'react';
import { useFormContext } from 'react-hook-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField, FormItem, FormControl } from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { TICKET_LAYOUT_LIMITS } from '@/lib/workshop/config';

const [MIN_LOGO_WIDTH, MAX_LOGO_WIDTH] = TICKET_LAYOUT_LIMITS.logoWidth;
const [MIN_BLANK_LINES, MAX_BLANK_LINES] = TICKET_LAYOUT_LIMITS.blankLinesTop;

interface HeaderLogoCardProps {
  defaultLogoWidth: number;
}

export const HeaderLogoCard: React.FC<HeaderLogoCardProps> = ({ defaultLogoWidth }) => {
  const { control } = useFormContext();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Encabezado y Logo</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pt-6">
        <FormField
          control={control}
          name="blankLinesTop"
          render={({ field }) => (
            <FormItem>
              <Label className="mb-2 block">Líneas en Blanco (Arriba)</Label>
              <FormControl>
                <Input type="number" min={MIN_BLANK_LINES} max={MAX_BLANK_LINES} {...field} value={field.value ?? 0} />
              </FormControl>
            </FormItem>
          )}
        />
        <p className="text-[0.8rem] text-muted-foreground">El logo del ticket es el del taller: se cambia en Opciones › Mi Taller.</p>
        <FormField
          control={control}
          name="logoWidth"
          render={({ field }) => (
            <FormItem>
              <Label className="mb-2 block">Ancho del Logo: {field.value ?? defaultLogoWidth}px</Label>
              <FormControl>
                <Slider
                  value={[field.value ?? defaultLogoWidth]}
                  onValueChange={(value) => field.onChange(value[0])}
                  min={MIN_LOGO_WIDTH}
                  max={MAX_LOGO_WIDTH}
                  step={5}
                />
              </FormControl>
            </FormItem>
          )}
        />
      </CardContent>
    </Card>
  );
};
