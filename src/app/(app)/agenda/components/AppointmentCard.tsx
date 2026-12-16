"use client";

import React from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { Appointment } from "@/types";
import { Clock, User, Edit, Trash2, CheckCircle, XCircle, AlertCircle, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMx } from "@/lib/date-mx";
import { APPOINTMENT_KIND_LABELS, type AppointmentKind } from "@/lib/bodywork-flow";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import type { AppointmentEntry, ServiceEntry } from "../lib/agenda-entries";
import { TEMPORAL_VEHICLE_ID } from "../lib/agenda-entries";

const STATUS_CONFIG: Record<
  Appointment["status"],
  { label: string; icon: React.ElementType; badge: string; card: string }
> = {
  Pendiente: {
    label: "Pendiente",
    icon: AlertCircle,
    badge: "bg-warning-soft text-warning border-warning/30",
    card: "bg-warning-soft/80 border-warning/30 hover:border-warning/50",
  },
  Confirmada: {
    label: "Confirmada",
    icon: CheckCircle,
    badge: "bg-success-soft text-success border-success/30",
    card: "bg-success-soft/80 border-success/30 hover:border-success/50",
  },
  Cancelada: {
    label: "Cancelada",
    icon: XCircle,
    badge: "bg-destructive-soft text-destructive border-destructive/30",
    card: "bg-muted border-border",
  },
  Completada: {
    label: "Completada",
    icon: CheckCircle,
    badge: "bg-info-soft text-info border-info/30",
    card: "bg-info-soft/80 border-info/30 hover:border-info/50",
  },
  "No se presentó": {
    label: "No se presentó",
    icon: XCircle,
    badge: "bg-muted text-muted-foreground border-border-strong",
    card: "bg-muted border-border",
  },
};

const SERVICE_STATUS_BADGE: Record<string, string> = {
  "Sin Confirmar": "bg-warning-soft text-warning border-warning/30",
  Confirmada: "bg-success-soft text-success border-success/30",
  Cancelada: "bg-destructive-soft text-destructive border-destructive/30",
};

const KIND_CLASSES: Record<AppointmentKind, string> = {
  valuation: "bg-violet-soft text-violet border-violet/30",
  intake: "bg-info-soft text-info border-info/30",
};

/** «Valoración» o «Ingreso» (Corte 21): confirmar cuenta igual para las dos. */
function KindTag({ kind }: { kind: AppointmentKind }) {
  return (
    <span className={cn("inline-flex w-fit items-center text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md border", KIND_CLASSES[kind])}>
      {APPOINTMENT_KIND_LABELS[kind]}
    </span>
  );
}

const ACTIONS_CLASS =
  "flex items-center gap-0.5 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity";

function CardShell({
  dimmed,
  className,
  children,
}: {
  dimmed: boolean;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <Card
      className={cn(
        "border shadow-xs hover:shadow-md transition-all rounded-xl relative group w-full",
        className,
        dimmed && "opacity-60 grayscale-[0.5]"
      )}
    >
      <div className="p-3.5 flex flex-col gap-2.5">{children}</div>
    </Card>
  );
}

function VehicleHeader({
  plate,
  vehicleLabel,
  time,
  badge,
}: {
  plate: string;
  vehicleLabel: string;
  time: string;
  badge: React.ReactNode;
}) {
  return (
    <div className="flex justify-between items-start gap-2">
      <div className="flex flex-col min-w-0">
        <span className="type-figure text-[17px] text-foreground leading-none">{plate || "Sin placa"}</span>
        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-1 truncate">
          {vehicleLabel || "Vehículo"}
        </span>
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        {badge}
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
          <Clock className="h-3 w-3" aria-hidden />
          {time} hrs
        </span>
      </div>
    </div>
  );
}

function OwnerRow({ name, phone }: { name: string; phone: string }) {
  if (!name) return null;
  return (
    <div className="flex items-center gap-2 text-[11px] text-muted-foreground font-semibold bg-muted/50 p-1.5 rounded-md border border-border">
      <User className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden />
      <span className="truncate">{name}</span>
      {phone && (
        <>
          <span className="text-border-strong">•</span>
          <span>{phone}</span>
        </>
      )}
    </div>
  );
}

interface AppointmentCardProps {
  entry: AppointmentEntry;
  canManage: boolean;
  canDelete: boolean;
  busy: boolean;
  onEdit: () => void;
  onConfirm: () => void;
  onCancel: () => Promise<void>;
  onDelete: () => Promise<void>;
}

export function AppointmentCard({ entry, canManage, canDelete, busy, onEdit, onConfirm, onCancel, onDelete }: AppointmentCardProps) {
  const appointment = entry.appointment;
  const config = STATUS_CONFIG[appointment.status] ?? STATUS_CONFIG.Pendiente;
  const StatusIcon = config.icon;
  const isTemporal = appointment.vehicleId === TEMPORAL_VEHICLE_ID;
  const isOpen = appointment.status === "Pendiente" || appointment.status === "Confirmada";
  // La orden que nació de esta cita se abre (AUTH-05); si la cita trae cotización, se trabaja sobre ella.
  const linkedId = appointment.relatedServiceId || appointment.relatedQuoteId;
  const startHref = isTemporal
    ? `/vehiculos`
    : linkedId
      ? `/servicios/${encodeURIComponent(linkedId)}`
      : `/servicios/nuevo?vehicleId=${encodeURIComponent(appointment.vehicleId)}&appointmentId=${encodeURIComponent(appointment.id)}`;
  const startLabel = isTemporal ? "Crear Auto" : appointment.relatedServiceId ? "Ver orden" : "Iniciar";
  const what = `la cita de ${entry.plate || "este vehículo"} del ${formatMx(entry.instant, "EEEE d 'de' MMMM 'a las' HH:mm")}`;

  return (
    <CardShell dimmed={!entry.occupies} className={config.card}>
      <VehicleHeader
        plate={entry.plate}
        vehicleLabel={entry.vehicleLabel}
        time={entry.time}
        badge={
          <span className={cn("inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border", config.badge)}>
            <StatusIcon className="h-3 w-3" aria-hidden />
            {config.label}
          </span>
        }
      />
      <OwnerRow name={entry.ownerName} phone={entry.phone} />

      <div className="mt-1 flex items-end justify-between border-t border-border pt-2.5 gap-2">
        <div className="flex-1 min-w-0">
          <div className="mb-1">
            <KindTag kind={entry.appointmentKind} />
          </div>
          {appointment.serviceTypeLabels && appointment.serviceTypeLabels.length > 0 && (
            <p className="text-[10px] font-bold text-primary uppercase tracking-wider mb-0.5 truncate">
              {appointment.serviceTypeLabels[0]}
            </p>
          )}
          <p className="text-[11px] text-muted-foreground leading-tight line-clamp-1 italic font-medium">
            {entry.notes || "Sin detalles"}
          </p>
        </div>

        <div className={ACTIONS_CLASS}>
          {isOpen && (
            <Button asChild variant="default" size="sm" className="h-control px-2.5 md:h-7 text-[10px] uppercase font-bold tracking-wider mr-1">
              <Link href={startHref}>{startLabel}</Link>
            </Button>
          )}
          {canManage && appointment.status === "Pendiente" && (
            <Button variant="ghost" size="icon" className="size-control md:size-7 text-success hover:bg-success-soft" onClick={onConfirm} disabled={busy} title="Confirmar" aria-label="Confirmar cita">
              <CheckCircle className="h-4 w-4" />
            </Button>
          )}
          {canManage && appointment.status !== "Cancelada" && (
            <ConfirmDialog
              triggerButton={
                <Button variant="ghost" size="icon" className="size-control md:size-7 text-destructive hover:bg-destructive-soft" disabled={busy} title="Cancelar" aria-label="Cancelar cita">
                  <XCircle className="h-4 w-4" />
                </Button>
              }
              title="¿Cancelar la cita?"
              description={`Se cancelará ${what}. Dejará de ocupar lugar en la agenda.`}
              confirmText="Cancelar cita"
              cancelText="Volver"
              onConfirm={onCancel}
            />
          )}
          {canManage && (
            <Button variant="ghost" size="icon" className="size-control md:size-7 text-muted-foreground hover:text-primary hover:bg-primary/10" onClick={onEdit} disabled={busy} title="Editar" aria-label="Editar cita">
              <Edit className="h-4 w-4" />
            </Button>
          )}
          {canDelete && (
            <ConfirmDialog
              triggerButton={
                <Button variant="ghost" size="icon" className="size-control md:size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10" disabled={busy} title="Eliminar" aria-label="Eliminar cita">
                  <Trash2 className="h-4 w-4" />
                </Button>
              }
              title="¿Eliminar la cita?"
              description={`Se borrará ${what}. No se puede deshacer.`}
              confirmText="Eliminar"
              cancelText="Volver"
              onConfirm={onDelete}
            />
          )}
        </div>
      </div>
    </CardShell>
  );
}

interface ScheduledServiceCardProps {
  entry: ServiceEntry;
  canManage: boolean;
  busy: boolean;
  onConfirm: () => void;
}

/** Orden en estado Agendado: el taller confirma la cita aquí; moverla o cancelarla se hace en la orden o en el portal. */
export function ScheduledServiceCard({ entry, canManage, busy, onConfirm }: ScheduledServiceCardProps) {
  const status = entry.appointmentStatus || "Agendada";
  return (
    <CardShell dimmed={!entry.occupies} className="bg-card border-info/30 hover:border-info/50">
      <VehicleHeader
        plate={entry.plate}
        vehicleLabel={entry.vehicleLabel}
        time={entry.time}
        badge={
          <span className={cn("inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border", SERVICE_STATUS_BADGE[status] ?? "bg-muted text-muted-foreground border-border-strong")}>
            {status}
          </span>
        }
      />
      <OwnerRow name={entry.ownerName} phone={entry.phone} />

      <div className="mt-1 flex items-center justify-between border-t border-border pt-2.5 gap-2">
        <div className="flex flex-col gap-1 min-w-0">
          <KindTag kind={entry.appointmentKind} />
          <p className="inline-flex items-center gap-1.5 text-[10px] font-bold text-info uppercase tracking-wider min-w-0">
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">Orden {entry.folio}</span>
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {canManage && entry.unconfirmed && entry.occupies && (
            <Button variant="ghost" size="icon" className="size-control md:size-7 text-success hover:bg-success-soft" onClick={onConfirm} disabled={busy} title="Confirmar" aria-label={`Confirmar la cita de la orden ${entry.folio}`}>
              <CheckCircle className="h-4 w-4" />
            </Button>
          )}
          <Button asChild variant="default" size="sm" className="h-control px-2.5 md:h-7 text-[10px] uppercase font-bold tracking-wider">
            <Link href={`/servicios/${encodeURIComponent(entry.service.id)}`}>Ver orden</Link>
          </Button>
        </div>
      </div>
    </CardShell>
  );
}
