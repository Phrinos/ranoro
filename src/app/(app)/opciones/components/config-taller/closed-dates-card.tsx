import React, { useState } from 'react';
import { CalendarOff, Loader2, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { useToast } from '@/hooks/use-toast';
import { isBusinessDayMX } from '@/lib/business-days';
import { useAuthContext } from '@/lib/contexts/auth-context';
import { dayKeyFromPickerDate, formatDayKey, mxDayKey } from '@/lib/date-mx';
import { PROMISE_BUSINESS_DAYS } from '@/lib/service-promise';
import { cn } from '@/lib/utils';
import { fetchWorkshopConfig, saveWorkshopClosures } from '@/lib/workshop/client';
import { useWorkshopConfig } from '@/lib/workshop/use-workshop-config';

const LONG_DAY = "EEEE d 'de' MMMM 'de' yyyy";
const SHORT_DAY = "d 'de' MMMM 'de' yyyy";

/** Días de cierre del taller (D8): se guardan aparte del perfil, cada alta o baja en el momento. */
export const ClosedDatesCard: React.FC = () => {
  const { toast } = useToast();
  const { currentUser } = useAuthContext();
  const canSave = currentUser?.role === 'Superadministrador';
  const { config } = useWorkshopConfig();
  const [picked, setPicked] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const today = mxDayKey();

  const persist = async (next: (current: readonly string[]) => string[], done: string): Promise<boolean> => {
    if (!canSave || !currentUser) {
      toast({ title: 'Sin permiso', description: 'Solo el Superadministrador puede cambiar los días de cierre.', variant: 'destructive' });
      return false;
    }
    setSaving(true);
    try {
      // Sobre la lista recién leída: otro equipo pudo cambiarla desde que se abrió esta pantalla.
      const fresh = await fetchWorkshopConfig();
      await saveWorkshopClosures(next(fresh.closedDates), { id: currentUser.id, name: currentUser.name });
      toast({ title: done });
      return true;
    } catch (error) {
      console.error('No se pudieron guardar los días de cierre:', error instanceof Error ? error.message : String(error));
      toast({ title: 'No se guardó', description: 'Los días de cierre quedaron como estaban. Intenta de nuevo.', variant: 'destructive' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addPicked = async () => {
    if (!picked) return;
    const day = dayKeyFromPickerDate(picked);
    if (config.closedDates.includes(day)) {
      toast({ title: 'Ese día ya está en la lista.' });
      return;
    }
    if (!isBusinessDayMX(day)) {
      toast({ title: 'Ese día ya no cuenta', description: 'Los domingos y los festivos de ley nunca cuentan como días hábiles.' });
      return;
    }
    if (await persist((current) => [...current, day], `Se agregó el ${formatDayKey(day, SHORT_DAY)}.`)) setPicked(null);
  };

  const remove = (day: string) => {
    void persist((current) => current.filter((d) => d !== day), `Se quitó el ${formatDayKey(day, SHORT_DAY)}.`);
  };

  return (
    <Card className="overflow-hidden border-border/50 shadow-xs">
      <CardHeader className="bg-linear-to-r from-muted/50 to-muted/10 border-b border-border/50 pb-6">
        <CardTitle className="text-xl flex items-center gap-2">
          <CalendarOff className="h-5 w-5 text-primary" />
          Días de cierre
        </CardTitle>
        <CardDescription>
          Días en que el taller no abre, además de los domingos y los festivos de ley. No cuentan para la fecha compromiso
          de {PROMISE_BUSINESS_DAYS} días hábiles de las órdenes que ingresen al taller después; las fechas ya fijadas no cambian.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-6">
        <div className="flex items-center gap-2">
          <DatePicker date={picked} onDateChange={(d) => setPicked(d ?? null)} className="flex-1" />
          <Button type="button" variant="outline" className="gap-1" onClick={() => void addPicked()} disabled={!canSave || !picked || saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Agregar
          </Button>
        </div>
        {config.closedDates.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin días de cierre capturados.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {config.closedDates.map((day) => {
              const past = day < today;
              return (
                <li key={day} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className={cn('first-letter:uppercase', past && 'text-muted-foreground')}>
                    {formatDayKey(day, LONG_DAY)}
                    {past ? ' · ya pasó' : ''}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    onClick={() => remove(day)}
                    disabled={!canSave || saving}
                    aria-label={`Quitar el ${formatDayKey(day, SHORT_DAY)}`}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
};
