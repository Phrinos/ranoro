// src/app/(app)/servicios/components/dialogs/propose-intake-dialog.tsx
"use client";

// «Proponer ingreso» (D32): el taller elige día y ronda (los mismos días hábiles y rondas del portal, en hora de CDMX);
// el servidor vuelve a validar el instante con los cierres del taller.
import React, { useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NewCalendar, type CalendarValue } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import {
  MAX_APPOINTMENT_DAYS_AHEAD,
  appointmentInstant,
  availableSlots,
  firstAvailableDay,
  slotLabel,
} from "@/lib/appointment-slots";
import { dayKeyFromPickerDate, formatDayKey, mxDayKey, pickerDateFromDayKey, shiftDayKey } from "@/lib/date-mx";
import { PROMISE_BUSINESS_DAYS } from "@/lib/service-promise";
import { BUSINESS } from "@/lib/constants/business";

interface ProposeIntakeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cierres del taller ('yyyy-MM-dd') además de domingos y festivos de ley. */
  closedDates: readonly string[];
  /** true si la propuesta quedó registrada: entonces se cierra el diálogo. */
  onConfirm: (scheduledAt: Date) => Promise<boolean>;
}

export function ProposeIntakeDialog({ open, onOpenChange, closedDates, onConfirm }: ProposeIntakeDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      {open && (
        <ProposeIntakeForm
          closedDates={closedDates}
          busy={busy}
          setBusy={setBusy}
          onClose={() => onOpenChange(false)}
          onConfirm={onConfirm}
        />
      )}
    </Dialog>
  );
}

/** Se monta en cada apertura: «ahora» y el primer día libre se calculan una vez. */
function ProposeIntakeForm({
  closedDates,
  busy,
  setBusy,
  onClose,
  onConfirm,
}: {
  closedDates: readonly string[];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onClose: () => void;
  onConfirm: (scheduledAt: Date) => Promise<boolean>;
}) {
  const [now] = useState(() => new Date());
  const options = useMemo(() => ({ now, closures: closedDates }), [now, closedDates]);
  const [selectedDay, setSelectedDay] = useState<string | null>(() => firstAvailableDay(options));
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  // `busy` llega en el siguiente render: un doble clic rápido propondría dos veces sin este candado.
  const submittingRef = useRef(false);

  const todayKey = mxDayKey(now);
  const slots = useMemo(() => (selectedDay ? availableSlots(selectedDay, options) : []), [selectedDay, options]);

  const handleDateChange = (value: CalendarValue) => {
    const date = Array.isArray(value) ? value[0] : value;
    if (!date) return;
    setSelectedDay(dayKeyFromPickerDate(date));
    setSelectedTime(null);
  };

  const submit = async () => {
    if (!selectedDay || !selectedTime || submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    try {
      if (await onConfirm(appointmentInstant(selectedDay, selectedTime))) onClose();
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto p-0 sm:max-w-md">
      <DialogHeader className="p-6 pb-4">
        <DialogTitle>Proponer ingreso</DialogTitle>
        <DialogDescription>
          Elige el día y la ronda en que el vehículo entra al taller (horario: {BUSINESS.hours.text}). El cliente la confirma
          o la rechaza en su portal. Los {PROMISE_BUSINESS_DAYS} días hábiles cuentan desde que el vehículo ingresa.
        </DialogDescription>
      </DialogHeader>
      <div className="px-6 space-y-4">
        <div className="flex justify-center">
          <NewCalendar
            locale="es-MX"
            onChange={handleDateChange}
            value={selectedDay ? pickerDateFromDayKey(selectedDay) : null}
            minDate={pickerDateFromDayKey(todayKey)}
            maxDate={pickerDateFromDayKey(shiftDayKey(todayKey, MAX_APPOINTMENT_DAYS_AHEAD))}
            tileDisabled={({ date, view }) => view === "month" && availableSlots(dayKeyFromPickerDate(date), options).length === 0}
          />
        </div>

        {selectedDay ? (
          <div>
            <p className="text-sm font-medium text-center mb-2 first-letter:uppercase">{formatDayKey(selectedDay, "EEEE d 'de' MMMM")}</p>
            {slots.length > 0 ? (
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="Rondas disponibles">
                {slots.map((time) => (
                  <Button
                    key={time}
                    type="button"
                    variant={selectedTime === time ? "default" : "outline"}
                    onClick={() => setSelectedTime(time)}
                    aria-pressed={selectedTime === time}
                    disabled={busy}
                    className="w-full"
                  >
                    {slotLabel(time)}
                  </Button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-center text-muted-foreground">Ese día ya no hay rondas disponibles.</p>
            )}
          </div>
        ) : (
          <p className="text-sm text-center text-muted-foreground">No hay días disponibles para proponer el ingreso.</p>
        )}
      </div>
      <DialogFooter className="p-6 pt-4 border-t">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Cancelar
        </Button>
        <Button type="button" onClick={() => void submit()} disabled={!selectedDay || !selectedTime || busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
          Proponer ingreso
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
