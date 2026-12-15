"use client";

// Selector de cita del portal /s/[id]: días hábiles del taller y rondas del horario de D4, en hora de CDMX. La Server
// Action vuelve a validar todo con checkAppointmentInstant (el navegador puede tener otra zona u otra hora).
import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { NewCalendar, type CalendarValue } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import {
  MAX_APPOINTMENT_DAYS_AHEAD,
  appointmentInstant,
  availableSlots,
  firstAvailableDay,
  slotLabel,
} from "@/lib/appointment-slots";
import { dayKeyFromPickerDate, formatDayKey, mxDayKey, pickerDateFromDayKey, shiftDayKey } from "@/lib/date-mx";
import { BUSINESS } from "@/lib/constants/business";

interface AppointmentSchedulerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cierres del taller ('yyyy-MM-dd') además de domingos y festivos de ley. */
  closedDates?: readonly string[];
  /** true si la cita quedó registrada: entonces se cierra el diálogo. */
  onConfirm: (scheduledAt: Date) => Promise<boolean>;
  /** Carrocería: la cita que agenda el cliente es la de valoración (D33). */
  title?: string;
  intro?: string;
}

export function AppointmentScheduler({
  open,
  onOpenChange,
  closedDates = [],
  onConfirm,
  title = "Agendar cita",
  intro = "Elige el día y la hora en que traerás tu vehículo.",
}: AppointmentSchedulerProps) {
  // El diálogo se monta al abrirse: «ahora» y el primer día libre se calculan una vez por apertura.
  const [now] = useState(() => new Date());
  const options = useMemo(() => ({ now, closures: closedDates }), [now, closedDates]);
  const [selectedDay, setSelectedDay] = useState<string | null>(() => firstAvailableDay(options));
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const todayKey = mxDayKey(now);
  const slots = useMemo(() => (selectedDay ? availableSlots(selectedDay, options) : []), [selectedDay, options]);

  const handleDateChange = (value: CalendarValue) => {
    const date = Array.isArray(value) ? value[0] : value;
    if (!date) return;
    setSelectedDay(dayKeyFromPickerDate(date));
    setSelectedTime(null);
  };

  const handleSubmit = async () => {
    if (!selectedDay || !selectedTime) return;
    setIsSubmitting(true);
    try {
      if (await onConfirm(appointmentInstant(selectedDay, selectedTime))) onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-dvh flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="border-b p-4 pr-12 text-left sm:p-6 sm:pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {intro} Horario del taller: {BUSINESS.hours.text}.
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:px-6">
          <div className="flex justify-center">
            <NewCalendar
              locale="es-MX"
              onChange={handleDateChange}
              value={selectedDay ? pickerDateFromDayKey(selectedDay) : null}
              minDate={pickerDateFromDayKey(todayKey)}
              maxDate={pickerDateFromDayKey(shiftDayKey(todayKey, MAX_APPOINTMENT_DAYS_AHEAD))}
              tileDisabled={({ date, view }) =>
                view === "month" && availableSlots(dayKeyFromPickerDate(date), options).length === 0
              }
            />
          </div>

          {selectedDay ? (
            <div>
              <p className="mb-2 text-center text-sm font-semibold first-letter:uppercase">
                {formatDayKey(selectedDay, "EEEE d 'de' MMMM")}
              </p>
              {slots.length > 0 ? (
                <div className="grid grid-cols-3 gap-2">
                  {slots.map((time) => (
                    <Button
                      key={time}
                      type="button"
                      variant={selectedTime === time ? "default" : "outline"}
                      onClick={() => setSelectedTime(time)}
                      aria-pressed={selectedTime === time}
                      className="min-h-touch w-full tabular-nums sm:min-h-0"
                    >
                      {slotLabel(time)}
                    </Button>
                  ))}
                </div>
              ) : (
                <p className="text-center text-sm text-muted-foreground">Ese día ya no hay horarios disponibles.</p>
              )}
            </div>
          ) : (
            <p className="text-center text-sm text-muted-foreground">No hay días disponibles para agendar.</p>
          )}
        </div>
        <DialogFooter className="gap-2 border-t p-4 sm:gap-0 sm:px-6">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting} className="min-h-touch sm:min-h-0">
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!selectedDay || !selectedTime || isSubmitting} className="min-h-touch sm:min-h-0">
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
            Confirmar cita
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
