// src/components/shared/ServiceSheetContent.tsx
// Hoja de la orden que ve el cliente en /s/[id] (Corte 12). Recibe solo la vista en lista blanca de la copia pública
// (PublicServiceView) y la configuración del taller que leyó el servidor: no abre Firestore ni descarga íconos de
// terceros. Las acciones (agendar, confirmar, cancelar, firmar) las hace la página y vuelve a pedir la orden.
// Línea visual A clara (D11, Corte 16); impresa en carta sale en blanco y negro (PRINT_SHEET).
"use client";

import React, { useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Camera,
  CheckCircle,
  ClipboardCheck,
  FileJson,
  FileText,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  Receipt,
  Signature,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FacebookIcon, InstagramIcon } from "@/components/shared/social-icons";
import { StageRail } from "@/components/orders/stage-rail";
import { PromiseMeter } from "@/components/orders/promise";
import { BUSINESS, PROMO, formatPhoneDisplay, normalizePhone, toWaMe } from "@/lib/constants/business";
import {
  DEPOSIT_TERMS,
  MECHANICAL_INTAKE_CONDITIONS,
  WARRANTY_CONDITIONS,
  bodyworkIntakeConditions,
  type LegalClauses,
} from "@/lib/constants/legal-text";
import {
  BODYWORK_STAGES,
  BODY_PANELS,
  getBodyPanel,
  getBodyworkStage,
  getTreatment,
  legacyStageFor,
  serviceLineOf,
  stageNumber,
} from "@/lib/bodywork";
import {
  BODYWORK_PHASE_LABELS,
  DEPOSIT_RATE,
  bodyworkPhase,
  depositAmountFor,
  depositShown,
  type BodyworkPhase,
} from "@/lib/bodywork-flow";
import { formatMx, isDayKey, parseAnyDate } from "@/lib/date-mx";
import { round2, splitIva } from "@/lib/money";
import { INVOICE_POLICY_TEXT } from "@/lib/billing/policy";
import type {
  PublicPhotoReport,
  PublicWorkshop,
  PublicSafetyInspection,
  PublicSafetyPoint,
  PublicServiceItem,
  PublicServiceView,
} from "@/lib/public-service";
import { displayServiceFolio } from "@/lib/service-folio";
import { promiseStatus } from "@/lib/service-promise";
import { capitalizeWords, cn, formatCurrency, formatNumber, getStatusInfo, normalizeDataUrl } from "@/lib/utils";
import { workshopMapsUrl } from "@/lib/workshop/config";


export type SignatureType = "reception" | "delivery";

/** Fecha y hora de un campo ISO de la orden, en hora de CDMX (igual en el servidor y en el navegador). */
const formatInstant = (value: string | undefined, pattern: string): string | null => {
  const date = parseAnyDate(value);
  return date ? formatMx(date, pattern) : null;
};

const DATE_LONG = "d 'de' MMMM 'de' yyyy";
// Espacio duro: «50 %» no se parte en dos renglones.
const DEPOSIT_PERCENT = `${Math.round(DEPOSIT_RATE * 100)}\u00a0%`;

// Impresión en carta, en blanco y negro. globals.css solo deja ver `.printable-content` al imprimir.
const PRINT_SHEET =
  "printable-content print:bg-white print:text-black print:**:text-black! print:**:bg-transparent! print:**:bg-none! print:**:shadow-none! print:**:border-neutral-300!";

// Tarjetas planas de la línea A (sin sombra).
const CARD = "rounded-lg border bg-card text-card-foreground";
// Botones de acción del portal: 44 px en móvil (se tocan con el dedo), 40 px desde sm.
const TOUCH_ACTION = "w-full min-h-touch sm:w-auto sm:min-h-0";

// El estado de la promesa depende de la hora del navegador: se calcula solo después de hidratar, para que el HTML del
// servidor y el primer render del cliente sean iguales.
const subscribeNothing = () => () => {};
const useHydrated = (): boolean =>
  useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );

/** El total de la hoja: la suma de las partidas, o el total de la orden si no trae partidas. */
const orderTotal = (service: PublicServiceView): number => {
  const items = service.serviceItems ?? [];
  return items.length > 0 ? items.reduce((acc, it) => acc + (it.sellingPrice ?? 0), 0) : service.totalCost ?? 0;
};

/**
 * Fase de carrocería de la copia pública (D30–D33); null en mecánica. Una cita sin anticipo es de valoración: así la
 * tratan las acciones del portal (cancelarla regresa a cotización), también las citas de antes del Corte 21.
 */
function publicPhase(service: PublicServiceView): BodyworkPhase | null {
  const record = { ...service };
  const phase = bodyworkPhase(record);
  if (phase && service.status === "Agendado" && depositShown(record) <= 0) return "valuation";
  return phase;
}

const isIntakePhase = (phase: BodyworkPhase | null): boolean => phase === "intake_proposed" || phase === "intake_confirmed";

// next/image solo optimiza los dominios de next.config (Firebase Storage); con otro dominio lanza un error y tumbaría
// todo el portal. Una foto o un logo de otro origen se pinta tal cual.
const OPTIMIZED_IMAGE_HOSTS = new Set(["firebasestorage.googleapis.com"]);
const skipOptimizer = (src: string): boolean => {
  if (src.startsWith("/") && !src.startsWith("//")) return false;
  try {
    return !OPTIMIZED_IMAGE_HOSTS.has(new URL(src).hostname);
  } catch {
    return true;
  }
};

const extractPlate = (s?: string | null) => {
  const t = (s ?? "").trim();
  if (!t) return null;
  // Una placa mexicana mezcla letras y dígitos: sin esa condición, el modelo o el color al final («Nissan Versa»,
  // «… · Blanco») se leería como placa.
  const m = t.toUpperCase().match(/(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])([A-Z0-9-]{5,10})$/);
  return m?.[1] ?? null;
};

const splitIdentifier = (identifier?: string) => {
  const plate = extractPlate(identifier);
  if (!identifier || !plate) return { title: identifier?.trim() ?? "", plate: null as string | null };
  const title = identifier.replace(new RegExp(`${plate}$`, "i"), "").replace(/[\s–—-]+$/, "").trim();
  return { title, plate };
};

/** Encabezado de la hoja: taller y folio arriba; el vehículo como título, con cliente y placas debajo. */
function SheetHeader({
  service,
  workshop,
  showMechanical,
}: {
  service: PublicServiceView;
  workshop: PublicWorkshop;
  showMechanical: boolean;
}) {
  const createdAt = formatInstant(service.serviceDate, "dd 'de' MMMM 'de' yyyy");
  const customerName = capitalizeWords(service.customerName);
  const { title, plate } = splitIdentifier(service.vehicleIdentifier);
  const mileage = showMechanical && typeof service.mileage === "number" ? service.mileage : null;

  return (
    <header className="space-y-5 sm:space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="relative h-12 w-36 shrink-0 sm:h-15 sm:w-45 print:grayscale">
          {workshop.logoUrl ? (
            <Image
              src={workshop.logoUrl}
              unoptimized={skipOptimizer(workshop.logoUrl)}
              alt={`Logotipo de ${workshop.name}`}
              fill
              style={{ objectFit: "contain", objectPosition: "left" }}
              sizes="180px"
              priority
            />
          ) : (
            <p className="text-xl font-bold leading-tight tracking-tight">{workshop.name}</p>
          )}
        </div>
        <div className="flex min-w-0 flex-col items-end text-right">
          <p className="type-eyebrow">Orden de servicio</p>
          <p className="type-figure mt-0.5 text-xl sm:text-2xl">{displayServiceFolio(service)}</p>
          {createdAt && <p className="mt-1 text-xs text-muted-foreground">{createdAt}</p>}
        </div>
      </div>
      <div>
        <h1 className="type-display break-words text-2xl sm:text-3xl">{title || "Tu orden"}</h1>
        <p className="mt-1.5 flex flex-wrap gap-x-2 text-sm text-muted-foreground sm:text-base">
          <span className="font-medium text-foreground">{customerName || "Cliente"}</span>
          <span aria-hidden>·</span>
          <span>{plate ? `Placas ${plate}` : "Sin placas"}</span>
          {mileage !== null && (
            <>
              <span aria-hidden>·</span>
              <span className="tabular-nums">{formatNumber(mileage)} km</span>
            </>
          )}
        </p>
      </div>
    </header>
  );
}

/** Cómo se pinta el estado: un ícono en su tono suave; nunca un fondo de color en toda la tarjeta. */
type StatusTone = "neutral" | "waiting" | "success" | "info" | "destructive";

const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  waiting: "bg-warning-soft text-warning",
  success: "bg-success-soft text-success",
  info: "bg-info-soft text-info",
  destructive: "bg-destructive-soft text-destructive",
};

type StatusCardInfo = {
  title: string;
  description: string | null;
  badge: { text: string; variant: NonNullable<BadgeProps["variant"]> } | null;
  tone: StatusTone;
  icon: LucideIcon;
};

function statusCardInfo(service: PublicServiceView, isBodywork: boolean, phase: BodyworkPhase | null): StatusCardInfo {
  const status = service.status ?? "";
  const appointment = formatInstant(service.appointmentDateTime, "EEEE dd 'de' MMMM 'de' yyyy 'a las' HH:mm 'hrs.'");
  const reception = formatInstant(service.receptionDateTime, "dd 'de' MMMM 'de' yyyy, HH:mm 'hrs.'");
  const delivery = formatInstant(service.deliveryDateTime, "dd 'de' MMMM 'de' yyyy, HH:mm 'hrs.'");

  if (status === "Cancelado" || (status === "Agendado" && service.appointmentStatus === "Cancelada")) {
    return {
      title: "Cancelado",
      description: "Esta orden o su cita fue cancelada.",
      badge: { text: "Cancelado", variant: "destructive" },
      tone: "destructive",
      icon: Ban,
    };
  }
  if (status === "Agendado") {
    const confirmed = service.appointmentStatus === "Confirmada";
    const tone = {
      tone: (confirmed ? "success" : "waiting") as StatusTone,
      icon: confirmed ? CalendarCheck : CalendarClock,
    };
    if (isIntakePhase(phase)) {
      return {
        title: BODYWORK_PHASE_LABELS[confirmed ? "intake_confirmed" : "intake_proposed"],
        description: appointment
          ? `${confirmed ? "Fecha de ingreso" : "Fecha de ingreso propuesta"}: ${appointment}`
          : "El taller te propondrá la fecha de ingreso.",
        badge: confirmed ? { text: "Confirmado", variant: "success" } : { text: "Por confirmar", variant: "waiting" },
        ...tone,
      };
    }
    const kind = phase === "valuation" ? " de valoración" : "";
    return {
      title: confirmed ? `Cita${kind} confirmada` : `Cita${kind} por confirmar`,
      description: appointment ?? "Fecha y hora por confirmar",
      badge: confirmed ? { text: "Confirmada", variant: "success" } : { text: "Pendiente", variant: "waiting" },
      ...tone,
    };
  }
  if (status === "Autorizado" && isBodywork) {
    return {
      title: BODYWORK_PHASE_LABELS.authorized,
      description: "Te propondremos aquí la fecha de ingreso de tu vehículo para que la confirmes.",
      badge: { text: "Autorizada", variant: "success" },
      tone: "info",
      icon: Package,
    };
  }
  if (status === "En Taller") {
    const inShop = getStatusInfo("En Taller", service.subStatus, isBodywork ? service.bodyworkStage : null);
    return {
      title: "Tu vehículo está en el taller",
      description: reception ? `Ingresó el ${reception}` : null,
      badge: isBodywork ? null : { text: inShop.label, variant: inShop.color },
      tone: "info",
      icon: Wrench,
    };
  }
  if (status === "Entregado") {
    return {
      title: "Vehículo entregado",
      description: [reception && `Ingresó: ${reception}`, delivery && `Entregado: ${delivery}`].filter(Boolean).join(" · ") || null,
      badge: { text: "Entregado", variant: "success" },
      tone: "success",
      icon: CheckCircle,
    };
  }
  return {
    title: "Cotización",
    description: null,
    badge: null,
    tone: "neutral",
    icon: FileText,
  };
}

// Bloques dentro de la tarjeta de estado, separados por una línea.
const STATUS_SECTION = "mt-5 border-t pt-5";

/** Etapas de carrocería (D27): el texto «Etapa N de 10» y la línea de las diez etapas. */
function BodyworkProgress({ stageId }: { stageId: string }) {
  const current = stageNumber(stageId);
  const stage = getBodyworkStage(stageId);
  if (!stage || current === 0) return null;
  return (
    <div className={STATUS_SECTION}>
      <p className="text-sm font-semibold">
        Etapa {current} de {BODYWORK_STAGES.length}: {stage.label}
      </p>
      <StageRail stageId={stageId} className="mt-3" />
    </div>
  );
}

/** Fecha compromiso (D8): se fija cuando el vehículo ingresa al taller; el aviso repite los días hábiles con que se calculó. */
function PromiseNotice({ service, closedDates }: { service: PublicServiceView; closedDates?: readonly string[] }) {
  const hydrated = useHydrated();
  if (!isDayKey(service.promisedDeliveryDate)) return null;
  const days = service.promisedBusinessDays ?? PROMO.maxBusinessDays;
  const status = hydrated ? promiseStatus(service, new Date(), { closures: closedDates }) : null;
  return (
    <PromiseMeter
      className={STATUS_SECTION}
      dateKey={service.promisedDeliveryDate}
      businessDays={days}
      status={status}
      note={`${days} días hábiles desde el ingreso de tu vehículo.`}
    />
  );
}

/** Anticipo y saldo de una orden autorizada que aún no ingresa (D30), con la regla de devolución (D31). */
function DepositNotice({ service }: { service: PublicServiceView }) {
  const deposit = depositShown({ ...service });
  if (deposit <= 0) return null;
  const paidAt = formatInstant(service.depositPaidAt, DATE_LONG);
  return (
    <div className={STATUS_SECTION}>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 sm:gap-6 print:grid-cols-2">
        <div>
          <dt className="type-eyebrow">Anticipo recibido</dt>
          <dd className="mt-1">
            <span className="type-figure text-xl">{formatCurrency(deposit)}</span>
            {paidAt && <span className="block text-xs text-muted-foreground">({paidAt})</span>}
          </dd>
        </div>
        <div>
          <dt className="type-eyebrow">Saldo al entregar</dt>
          <dd className="type-figure mt-1 text-xl">{formatCurrency(round2(orderTotal(service) - deposit))}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-subtle-foreground">{DEPOSIT_TERMS.short}</p>
    </div>
  );
}

/** H10: en una orden cancelada con anticipo, informa al cliente si se devolvió o quedó retenido (D31). */
function CancelledDepositNotice({ service }: { service: PublicServiceView }) {
  const deposit = depositShown({ ...service });
  if (service.status !== "Cancelado" || deposit <= 0 || !service.depositOutcome) return null;
  const refunded = service.depositOutcome === "refunded";
  return (
    <div className={STATUS_SECTION}>
      <p className="type-eyebrow">Anticipo</p>
      <p className="mt-1 text-sm font-semibold text-foreground">
        {refunded
          ? `Anticipo de ${formatCurrency(deposit)}: devuelto.`
          : `Anticipo de ${formatCurrency(deposit)}: retenido.`}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {refunded
          ? "La cancelación ocurrió antes de pedir la pintura o se anuló la orden completa, por lo que el anticipo corresponde a devolución."
          : "Al cancelar, la pintura del vehículo ya se había mandado preparar, por lo que el anticipo queda retenido conforme a las condiciones del servicio."}
      </p>
    </div>
  );
}

/** Cotización y valoración de carrocería: lo que se deja de anticipo en la valoración (D30), estimado sobre el total. */
function DepositEstimate({ service, className }: { service: PublicServiceView; className?: string }) {
  const estimate = depositAmountFor(orderTotal(service));
  return (
    <div className={className}>
      <p className="text-sm font-semibold">Revisamos color y piezas; se deja anticipo del {DEPOSIT_PERCENT}.</p>
      {estimate > 0 && (
        <dl className="mt-2 flex flex-wrap items-baseline gap-x-3 text-sm">
          <dt className="text-muted-foreground">Anticipo estimado:</dt>
          <dd className="type-figure text-lg">{formatCurrency(estimate)}</dd>
        </dl>
      )}
      <p className="mt-2 text-xs leading-relaxed text-subtle-foreground">{DEPOSIT_TERMS.short}</p>
    </div>
  );
}

function StatusCard({
  service,
  isBodywork,
  phase,
  showMechanical,
  closedDates,
  isBusy,
  onConfirmClick,
  onCancelAppointment,
  onScheduleClick,
  children,
}: {
  service: PublicServiceView;
  isBodywork: boolean;
  phase: BodyworkPhase | null;
  showMechanical: boolean;
  closedDates?: readonly string[];
  isBusy: boolean;
  onConfirmClick?: () => void;
  onCancelAppointment?: () => void;
  onScheduleClick?: () => void;
  /** Lo que la hoja agrega al pie de la tarjeta (la invitación a agendar de una cotización). */
  children?: React.ReactNode;
}) {
  const info = statusCardInfo(service, isBodywork, phase);
  const status = service.status ?? "";
  const isScheduled = status === "Agendado" && service.appointmentStatus !== "Cancelada";
  const isPending = isScheduled && service.appointmentStatus !== "Confirmada";
  const isIntake = isIntakePhase(phase);
  // D32: la fecha de ingreso la propone el taller; el cliente solo mueve su cita de valoración.
  const onReschedule = isScheduled && phase === "valuation" ? onScheduleClick : undefined;
  const stageId = isBodywork && status === "En Taller" ? service.bodyworkStage ?? legacyStageFor(status, service.subStatus) : null;
  const showPromise = status === "En Taller" || status === "Entregado";
  const showDeposit = status === "Autorizado" || (isScheduled && isIntake);
  const nextServiceDate = showMechanical && status === "Entregado" ? formatInstant(service.nextServiceInfo?.date, "dd 'de' MMMM 'de' yyyy") : null;
  const nextServiceMileage = service.nextServiceInfo?.mileage;
  const StatusIcon = info.icon;

  return (
    <>
      <section aria-labelledby="estado-orden" className={cn(CARD, "p-4 sm:p-5 print:break-inside-avoid")}>
        <div className="flex items-start gap-3 sm:gap-4">
          <span
            className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", STATUS_TONE_CLASSES[info.tone])}
            aria-hidden
          >
            <StatusIcon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="type-eyebrow">Estado de tu orden</p>
              {info.badge && <Badge variant={info.badge.variant}>{info.badge.text}</Badge>}
            </div>
            <h2 id="estado-orden" className="mt-1 text-xl font-bold leading-tight tracking-tight sm:text-2xl">
              {info.title}
            </h2>
            {info.description && (
              <p className="mt-1 text-sm text-muted-foreground first-letter:uppercase sm:text-base">{info.description}</p>
            )}
          </div>
        </div>
        {stageId && <BodyworkProgress stageId={stageId} />}
        {showPromise && <PromiseNotice service={service} closedDates={closedDates} />}
        {isBodywork && showDeposit && <DepositNotice service={service} />}
        {status === "Cancelado" && <CancelledDepositNotice service={service} />}
        {isScheduled && phase === "valuation" && <DepositEstimate service={service} className={STATUS_SECTION} />}
        {isScheduled && (onCancelAppointment || onReschedule || (isPending && onConfirmClick)) && (
          <div className={cn(STATUS_SECTION, "flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end print:hidden")}>
            {onCancelAppointment &&
              (isIntake ? (
                <ConfirmDialog
                  triggerButton={
                    <Button variant="destructive" disabled={isBusy} className={TOUCH_ACTION}>
                      <Ban className="mr-2 h-4 w-4" aria-hidden />
                      Rechazar esta fecha
                    </Button>
                  }
                  title="¿Rechazar esta fecha de ingreso?"
                  description="El taller te propondrá otra fecha de ingreso. Tu orden sigue autorizada y tu anticipo se conserva."
                  confirmText="Sí, rechazar fecha"
                  cancelText="No, conservarla"
                  onConfirm={onCancelAppointment}
                  isLoading={isBusy}
                />
              ) : (
                <ConfirmDialog
                  triggerButton={
                    <Button variant="destructive" disabled={isBusy} className={TOUCH_ACTION}>
                      <Ban className="mr-2 h-4 w-4" aria-hidden />
                      Cancelar cita
                    </Button>
                  }
                  title="¿Cancelar tu cita?"
                  description="Tu orden vuelve a cotización. Puedes agendar otra cita cuando quieras."
                  confirmText="Sí, cancelar cita"
                  cancelText="No, conservarla"
                  onConfirm={onCancelAppointment}
                  isLoading={isBusy}
                />
              ))}
            {onReschedule && (
              <Button variant="outline" onClick={onReschedule} disabled={isBusy} className={TOUCH_ACTION}>
                <CalendarDays className="mr-2 h-4 w-4" aria-hidden />
                Cambiar fecha
              </Button>
            )}
            {isPending && onConfirmClick && (
              <Button onClick={onConfirmClick} disabled={isBusy} className={TOUCH_ACTION}>
                {isBusy ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <CheckCircle className="mr-2 h-4 w-4" aria-hidden />
                )}
                {isIntake ? "Confirmar ingreso" : "Confirmar mi cita"}
              </Button>
            )}
          </div>
        )}
        {children}
      </section>
      {nextServiceDate && (
        <section aria-labelledby="proximo-servicio" className={cn(CARD, "p-4 sm:p-5 print:break-inside-avoid")}>
          <h2 id="proximo-servicio" className="type-eyebrow flex items-center gap-1.5">
            <CalendarCheck className="h-4 w-4" aria-hidden />
            Próximo servicio
          </h2>
          <p className="mt-1.5 font-semibold">
            Fecha sugerida: {nextServiceDate}
            {typeof nextServiceMileage === "number" && (
              <span className="ml-1 font-normal text-muted-foreground">/ a los {formatNumber(nextServiceMileage)} km</span>
            )}
          </p>
        </section>
      )}
    </>
  );
}

function SheetFooter({ service, workshop }: { service: PublicServiceView; workshop: PublicWorkshop }) {
  const whatsappUrl = toWaMe(workshop.whatsapp);
  const phone = normalizePhone(workshop.phone) ? formatPhoneDisplay(workshop.phone) : null;
  const iconLinkClass =
    "inline-flex size-touch items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
  const textLinkClass =
    "inline-flex min-h-touch items-center font-medium text-muted-foreground transition-colors hover:text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded-sm";
  return (
    <footer className={cn(CARD, "p-4 sm:p-6 print:break-inside-avoid")}>
      <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-2 md:gap-8 print:grid-cols-2">
        <div className="flex flex-col items-center text-center">
          {service.serviceAdvisorSignatureDataUrl && (
            <div className="relative h-16 w-40 shrink-0">
              <Image
                src={normalizeDataUrl(service.serviceAdvisorSignatureDataUrl)}
                alt="Firma del asesor"
                fill
                style={{ objectFit: "contain" }}
                sizes="160px"
                unoptimized
              />
            </div>
          )}
          <div className="mt-2">
            <p className="text-sm font-bold leading-tight">{capitalizeWords(service.serviceAdvisorName) || "Asesor de servicio"}</p>
            <p className="text-xs text-muted-foreground">Asesor de servicio</p>
          </div>
        </div>
        <div className="text-center md:text-left print:text-left">
          {workshop.footerLine1 && <p className="text-base font-semibold sm:text-lg">{workshop.footerLine1}</p>}
          {workshop.footerLine2 && <p className="text-sm text-muted-foreground sm:text-base">{workshop.footerLine2}</p>}
          <address className="mt-3 text-sm not-italic leading-relaxed text-muted-foreground">
            <span className="block font-semibold text-foreground">{workshop.name}</span>
            {[workshop.addressLine1, workshop.addressLine2, workshop.cityState].filter(Boolean).join(", ")}
            {phone && (
              <span className="block">
                Tel.{" "}
                <a className="underline-offset-4 hover:text-foreground hover:underline" href={`tel:+${normalizePhone(workshop.phone)}`}>
                  {phone}
                </a>
              </span>
            )}
            <span className="block">{BUSINESS.hours.text}</span>
          </address>
          {whatsappUrl && (
            <Button asChild variant="outline" className={cn("mt-4 print:hidden", TOUCH_ACTION)}>
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="mr-2 h-4 w-4" aria-hidden />
                Contactar al asesor
              </a>
            </Button>
          )}
        </div>
      </div>
      <div className="mt-5 flex flex-col items-center justify-between gap-2 border-t pt-3 sm:flex-row print:hidden">
        <div className="flex items-center gap-1">
          <a href={workshopMapsUrl(workshop)} target="_blank" rel="noopener noreferrer" className={iconLinkClass} aria-label="Ubicación del taller en Google Maps">
            <MapPin className="h-5 w-5" aria-hidden />
          </a>
          {whatsappUrl && (
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className={iconLinkClass} aria-label="WhatsApp del taller">
              <MessageCircle className="h-5 w-5" aria-hidden />
            </a>
          )}
          {workshop.facebookUrl && (
            <a href={workshop.facebookUrl} target="_blank" rel="noopener noreferrer" className={iconLinkClass} aria-label="Facebook del taller">
              <FacebookIcon className="h-5 w-5" />
            </a>
          )}
          {workshop.instagramUrl && (
            <a href={workshop.instagramUrl} target="_blank" rel="noopener noreferrer" className={iconLinkClass} aria-label="Instagram del taller">
              <InstagramIcon className="h-5 w-5" />
            </a>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Link href="/legal/terminos" target="_blank" className={textLinkClass}>
            Términos
          </Link>
          <span className="text-subtle-foreground" aria-hidden>
            ·
          </span>
          <Link href="/legal/privacidad" target="_blank" className={textLinkClass}>
            Privacidad
          </Link>
        </div>
      </div>
    </footer>
  );
}

const SIGNATURE_CARD_COPY: Record<SignatureType, { title: string; body: string; action: string }> = {
  reception: {
    title: "Autorización pendiente",
    body: "Tu vehículo ya está en el taller. Firma la orden para autorizar los trabajos y que nuestro equipo pueda comenzar.",
    action: "Firmar y autorizar",
  },
  delivery: {
    title: "Conformidad de entrega pendiente",
    body: "Tu vehículo ya fue entregado. Firma de conformidad para cerrar tu orden y activar tu garantía.",
    action: "Firmar de conformidad",
  },
};

function SignatureActionCard({ type, onSignClick, disabled }: { type: SignatureType; onSignClick: () => void; disabled: boolean }) {
  const copy = SIGNATURE_CARD_COPY[type];
  return (
    <section
      aria-labelledby="firma-pendiente"
      className="rounded-lg border border-border-strong bg-card p-4 text-card-foreground sm:p-5 print:hidden"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="flex items-start gap-3 sm:gap-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground" aria-hidden>
            <Signature className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="type-eyebrow">Falta tu firma</p>
            <h2 id="firma-pendiente" className="mt-0.5 text-lg font-bold leading-tight">
              {copy.title}
            </h2>
            <p className="mt-1 max-w-md text-sm leading-snug text-muted-foreground">{copy.body}</p>
          </div>
        </div>
        <Button onClick={onSignClick} disabled={disabled} size="lg" className="w-full shrink-0 sm:w-auto">
          <Signature className="mr-2 h-5 w-5" aria-hidden />
          {copy.action}
        </Button>
      </div>
    </section>
  );
}

/** Cotización de carrocería: el cliente agenda su valoración (D33); ahí se revisan color y piezas y deja el anticipo. */
function QuoteInvitation({
  service,
  isBusy,
  onScheduleClick,
}: {
  service: PublicServiceView;
  isBusy: boolean;
  onScheduleClick?: () => void;
}) {
  return (
    <div className={STATUS_SECTION}>
      <h3 className="text-lg font-bold leading-tight">Agenda tu cita de valoración</h3>
      <DepositEstimate service={service} className="mt-2" />
      {onScheduleClick && (
        <Button onClick={onScheduleClick} disabled={isBusy} size="lg" className="mt-5 w-full sm:w-auto print:hidden">
          <CalendarDays className="mr-2 h-5 w-5" aria-hidden />
          Agendar valoración
        </Button>
      )}
    </div>
  );
}

interface ServiceSheetContentProps {
  service: PublicServiceView;
  workshop: PublicWorkshop;
  onScheduleClick?: () => void;
  onConfirmClick?: () => void;
  onCancelAppointment?: () => void;
  onShowTicketClick?: () => void;
  onSignClick?: (type: SignatureType) => void;
  /** Una acción del portal está en curso: se desactivan los botones. */
  isBusy?: boolean;
}

export function ServiceSheetContent({
  service,
  workshop,
  onScheduleClick,
  onConfirmClick,
  onCancelAppointment,
  onShowTicketClick,
  onSignClick,
  isBusy = false,
}: ServiceSheetContentProps) {
  const [activeTab, setActiveTab] = useState("order");
  const isBodywork = serviceLineOf(service) === "bodywork";
  const phase = publicPhase(service);
  // D13: kilometraje, revisión de seguridad y próximo servicio son de mecánica.
  const showMechanical = workshop.features.mecanica && !isBodywork;

  const status = service.status ?? "";
  const pendingSignature: SignatureType | null =
    status === "En Taller" && !service.customerSignatureReception
      ? "reception"
      : status === "Entregado" && !service.customerSignatureDelivery
        ? "delivery"
        : null;

  const tabs = useMemo(() => {
    const available = [
      {
        value: "order",
        label: "Orden de servicio",
        content: (
          <ServiceOrderTab
            service={service}
            workshop={workshop}
            isBodywork={isBodywork}
            onSignClick={onSignClick}
            isBusy={isBusy}
            onShowTicketClick={onShowTicketClick}
          />
        ),
      },
    ];
    if (showMechanical && service.safetyInspection && hasSafetyData(service.safetyInspection)) {
      available.push({
        value: "checklist",
        label: "Revisión de seguridad",
        content: <SafetyChecklistDisplay inspection={service.safetyInspection} />,
      });
    }
    if (service.photoReports && service.photoReports.length > 0) {
      available.push({
        value: "photoreport",
        label: "Fotos",
        content: <PhotoReportContent photoReports={service.photoReports} />,
      });
    }
    return available;
  }, [service, workshop, isBodywork, onSignClick, isBusy, onShowTicketClick, showMechanical]);

  return (
    <div className={cn("space-y-5 sm:space-y-6", PRINT_SHEET)}>
      <SheetHeader service={service} workshop={workshop} showMechanical={showMechanical} />
      {pendingSignature && onSignClick && (
        <SignatureActionCard type={pendingSignature} disabled={isBusy} onSignClick={() => onSignClick(pendingSignature)} />
      )}
      <StatusCard
        service={service}
        isBodywork={isBodywork}
        phase={phase}
        showMechanical={showMechanical}
        closedDates={workshop.closedDates}
        isBusy={isBusy}
        onConfirmClick={onConfirmClick}
        onCancelAppointment={onCancelAppointment}
        onScheduleClick={onScheduleClick}
      >
        {status === "Cotizacion" && isBodywork && <QuoteInvitation service={service} isBusy={isBusy} onScheduleClick={onScheduleClick} />}
        {status === "Cotizacion" && !isBodywork && onScheduleClick && (
          <div className={cn(STATUS_SECTION, "print:hidden")}>
            <Button onClick={onScheduleClick} disabled={isBusy} size="lg" className="w-full sm:w-auto">
              <CalendarDays className="mr-2 h-5 w-5" aria-hidden />
              Agendar cita
            </Button>
          </div>
        )}
      </StatusCard>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        {tabs.length > 1 && (
          <div className="mb-4 print:hidden">
            <TabsList className="scrollbar-hide w-full max-w-full justify-start overflow-x-auto sm:w-auto">
              {tabs.map((tab) => (
                <TabsTrigger key={tab.value} value={tab.value} className="flex-1 sm:flex-none">
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        )}
        {tabs.map((tab) => (
          <TabsContent key={tab.value} value={tab.value} className="mt-0">
            {tab.content}
          </TabsContent>
        ))}
      </Tabs>

      <SheetFooter service={service} workshop={workshop} />
    </div>
  );
}

/** Cómo se lee una partida: en carrocería, la pieza y su tratamiento; en mecánica, el trabajo. */
function itemLabels(item: PublicServiceItem): { title: string; detail: string | null } {
  const panel = getBodyPanel(item.panel);
  const treatment = getTreatment(item.treatment);
  if (panel || treatment) {
    // Igual que el ticket: la pieza del catálogo; en «Otra pieza», la descripción capturada.
    const title = (panel && panel.id !== "other" ? panel.label : null) ?? item.itemName ?? "Pieza";
    const details = [item.itemName, treatment?.label ?? item.name].filter((d): d is string => !!d && d !== title);
    return { title, detail: details.length > 0 ? details.join(" · ") : null };
  }
  const title = item.name ?? item.itemName ?? "Trabajo";
  return { title, detail: item.itemName && item.itemName !== title ? item.itemName : null };
}

function LegalList({ conditions, className }: { conditions: LegalClauses; className?: string }) {
  return (
    <ol className={cn("list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground", className)}>
      {conditions.clauses.map((clause) => (
        <li key={clause}>{clause}</li>
      ))}
    </ol>
  );
}

function SignatureBox({
  label,
  signature,
  alt,
  action,
  onSign,
  disabled,
}: {
  label: string;
  signature?: string;
  alt: string;
  action: string;
  onSign?: () => void;
  disabled: boolean;
}) {
  return (
    <div className="mt-6 rounded-lg border border-dashed border-border-strong p-4 text-center sm:p-5 print:break-inside-avoid">
      <p className="type-eyebrow mb-3">{label}</p>
      <div className="flex min-h-20 items-center justify-center">
        {signature ? (
          <Image src={normalizeDataUrl(signature)} alt={alt} width={180} height={90} style={{ objectFit: "contain" }} unoptimized />
        ) : onSign ? (
          <>
            <Button onClick={onSign} disabled={disabled} className={cn(TOUCH_ACTION, "print:hidden")}>
              <Signature className="mr-2 h-4 w-4" aria-hidden />
              {action}
            </Button>
            <p className="hidden text-sm font-medium text-subtle-foreground print:block">Firma pendiente</p>
          </>
        ) : (
          <p className="text-sm font-medium text-subtle-foreground">Firma pendiente</p>
        )}
      </div>
    </div>
  );
}

function ServiceOrderTab({
  service,
  workshop,
  isBodywork,
  onSignClick,
  isBusy,
  onShowTicketClick,
}: {
  service: PublicServiceView;
  workshop: PublicWorkshop;
  isBodywork: boolean;
  onSignClick?: (type: SignatureType) => void;
  isBusy: boolean;
  onShowTicketClick?: () => void;
}) {
  const [showBillingPolicies, setShowBillingPolicies] = useState(false);
  const items = useMemo(() => service.serviceItems ?? [], [service.serviceItems]);
  const hasPromo = items.some((item) => item.promoApplied);

  const { subTotal, taxAmount, totalCost } = useMemo(() => {
    const total = orderTotal(service);
    const { net, iva } = splitIva(total);
    return { subTotal: net, taxAmount: iva, totalCost: total };
  }, [service]);
  const deposit = depositShown({ ...service });
  const depositDate = formatInstant(service.depositPaidAt, DATE_LONG);

  const status = service.status ?? "";
  const showReceptionCard = status === "En Taller" || status === "Entregado";
  const isDelivered = status === "Entregado";
  const unitLabel = isBodywork ? ["pieza", "piezas"] : ["trabajo", "trabajos"];

  return (
    <div className="space-y-5 sm:space-y-6">
      <section aria-labelledby="desglose" className={cn(CARD, "overflow-hidden")}>
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-5 print:break-after-avoid">
          <h2 id="desglose" className="flex items-center gap-2 text-base font-bold">
            <Receipt className="h-5 w-5 text-subtle-foreground" aria-hidden />
            {isBodywork ? "Desglose por pieza" : "Desglose de trabajos"}
          </h2>
          <Badge variant="secondary" className="tabular-nums">
            {items.length} {items.length === 1 ? unitLabel[0] : unitLabel[1]}
          </Badge>
        </div>
        {items.length > 0 ? (
          <ul className="divide-y">
            {items.map((item, index) => {
              const { title, detail } = itemLabels(item);
              const price = item.sellingPrice ?? 0;
              const showListPrice = typeof item.listPrice === "number" && item.listPrice > price;
              return (
                <li
                  key={item.id ?? index}
                  className="flex flex-col gap-2 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:px-5 print:flex-row print:items-start print:justify-between print:break-inside-avoid"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{title}</p>
                    {(detail || item.promoApplied) && (
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {detail}
                        {detail && item.promoApplied && " · "}
                        {item.promoApplied && <span className="font-semibold text-brand-text">promo</span>}
                      </p>
                    )}
                  </div>
                  <div className="flex items-baseline gap-2 whitespace-nowrap sm:flex-col sm:items-end sm:gap-0 print:flex-col print:items-end print:gap-0">
                    {showListPrice && (
                      <p className="text-sm tabular-nums text-subtle-foreground line-through">
                        <span className="sr-only">Precio sin promoción: </span>
                        {formatCurrency(item.listPrice ?? 0)}
                      </p>
                    )}
                    <p className="type-figure text-xl">{formatCurrency(price)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="px-4 py-10 text-center sm:px-5">
            <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-muted" aria-hidden>
              <FileJson className="h-6 w-6 text-subtle-foreground" />
            </span>
            <p className="font-medium text-muted-foreground">Aún no hay {unitLabel[1]} en tu orden.</p>
          </div>
        )}
        {hasPromo && (
          <p className="px-4 pb-4 text-xs leading-relaxed text-subtle-foreground sm:px-5">
            Promoción: {formatCurrency(PROMO.pricePerPanelMXN)} por {PROMO.unit}, IVA incluido. {PROMO.conditions.join(" ")}
          </p>
        )}
        <div className="border-t px-4 py-4 sm:px-5 print:break-inside-avoid">
          <dl className="ml-auto w-full space-y-1.5 text-sm sm:max-w-sm print:max-w-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="tabular-nums">{formatCurrency(subTotal)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">IVA (16%)</dt>
              <dd className="tabular-nums">{formatCurrency(taxAmount)}</dd>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-4 border-t pt-3">
              <dt className="font-bold">Total</dt>
              <dd className="type-figure text-2xl sm:text-3xl">{formatCurrency(totalCost)}</dd>
            </div>
          </dl>
          {/* En una cancelada no se muestra: la copia pública no sabe si el anticipo se devolvió o se retuvo (D31). */}
          {deposit > 0 && status !== "Cancelado" && (
            <dl className="ml-auto mt-3 w-full space-y-1.5 border-t pt-3 text-sm sm:max-w-sm print:max-w-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">Anticipo recibido{depositDate ? ` (${depositDate})` : ""}</dt>
                <dd className="whitespace-nowrap tabular-nums">{formatCurrency(deposit)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 font-bold">
                <dt>Saldo al entregar</dt>
                <dd className="whitespace-nowrap tabular-nums">{formatCurrency(round2(totalCost - deposit))}</dd>
              </div>
            </dl>
          )}
        </div>
        {isDelivered && (onShowTicketClick || workshop.features.facturacion) && (
          <div className="border-t px-4 py-4 sm:px-5 sm:py-5 print:hidden">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0 flex-1">
                <h3 className="flex items-center gap-2 font-bold">
                  <Receipt className="h-5 w-5 text-subtle-foreground" aria-hidden />
                  {workshop.features.facturacion ? "Comprobantes y facturación" : "Comprobante"}
                </h3>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {workshop.features.facturacion
                    ? "Consulta tu ticket o genera tu factura electrónica (CFDI)."
                    : "Consulta el ticket de tu servicio."}
                </p>
              </div>

              <div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
                {onShowTicketClick && (
                  <Button onClick={onShowTicketClick} variant="outline" className={TOUCH_ACTION}>
                    <Receipt className="mr-2 h-4 w-4" aria-hidden />
                    Ver ticket
                  </Button>
                )}
                {workshop.features.facturacion && (
                  <Button
                    onClick={() => setShowBillingPolicies(!showBillingPolicies)}
                    variant={showBillingPolicies ? "outline" : "default"}
                    aria-expanded={showBillingPolicies}
                    className={TOUCH_ACTION}
                  >
                    <FileJson className="mr-2 h-4 w-4" aria-hidden />
                    {showBillingPolicies ? "Ocultar facturación" : "Generar factura"}
                  </Button>
                )}
              </div>
            </div>

            {workshop.features.facturacion && showBillingPolicies && (
              <div className="mt-5 border-t pt-5">
                <div className="flex items-start gap-3 rounded-lg border border-warning/25 bg-warning-soft p-4">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden />
                  <div className="text-sm leading-relaxed text-foreground">
                    <p className="mb-1 text-xs font-bold uppercase tracking-wide text-warning">Políticas de facturación</p>
                    <p className="mb-2">{INVOICE_POLICY_TEXT.window}</p>
                    <p>{INVOICE_POLICY_TEXT.reissue}</p>
                  </div>
                </div>

                {/* D35: la orden se factura con el id de este enlace (en la vista pública `service.id` es el enlace). */}
                <div className="mt-4 flex justify-end">
                  <Button asChild size="lg" className="w-full sm:w-auto">
                    <Link href={`/facturar?orden=${encodeURIComponent(service.id)}`} target="_blank">
                      Ir al portal de facturación
                    </Link>
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {(showReceptionCard || isDelivered) && (
        <div className={cn("grid grid-cols-1 gap-5 sm:gap-6", isDelivered && "md:grid-cols-2")}>
          {showReceptionCard && (
            <section aria-labelledby="ingreso-vehiculo" className={cn(CARD, "flex flex-col p-4 sm:p-5")}>
              <h2 id="ingreso-vehiculo" className="text-lg font-bold leading-tight">
                Ingreso del vehículo al taller
              </h2>
              <div className="mt-4 flex-1 space-y-5">
                <ReceptionDetails service={service} />
                <div className="border-t pt-5">
                  <h3 className="text-sm font-semibold">Condiciones de ingreso</h3>
                  <LegalList
                    className="mt-2"
                    conditions={isBodywork ? bodyworkIntakeConditions({ promo: hasPromo, deposit: deposit > 0 }) : MECHANICAL_INTAKE_CONDITIONS}
                  />
                  <SignatureBox
                    label="Firma de autorización (recepción)"
                    signature={service.customerSignatureReception}
                    alt="Firma de recepción"
                    action="Firmar recepción"
                    onSign={onSignClick ? () => onSignClick("reception") : undefined}
                    disabled={isBusy}
                  />
                </div>
              </div>
            </section>
          )}

          {isDelivered && (
            <section aria-labelledby="salida-conformidad" className={cn(CARD, "flex flex-col p-4 sm:p-5")}>
              <h2 id="salida-conformidad" className="text-lg font-bold leading-tight">
                Salida y conformidad
              </h2>
              <div className="mt-4 flex flex-1 flex-col justify-between space-y-5">
                <div>
                  <h3 className="text-sm font-semibold">{WARRANTY_CONDITIONS.title}</h3>
                  <LegalList className="mt-2" conditions={WARRANTY_CONDITIONS} />
                </div>
                <SignatureBox
                  label="Firma de conformidad (entrega)"
                  signature={service.customerSignatureDelivery}
                  alt="Firma de entrega"
                  action="Firmar conformidad"
                  onSign={onSignClick ? () => onSignClick("delivery") : undefined}
                  disabled={isBusy}
                />
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

// El editor guarda el nivel como octavos ('0'…'8'); las órdenes viejas, con su etiqueta ('Vacío', '1/8'…'Lleno').
const FUEL_LEVEL_LABELS = ["Vacío", "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8", "Lleno"] as const;

function fuelLevelInfo(raw: unknown): { label: string; percentage: number } | null {
  const value = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  const eighths = /^[0-8]$/.test(value) ? Number(value) : FUEL_LEVEL_LABELS.findIndex((label) => label === value);
  if (eighths < 0) return null;
  return { label: FUEL_LEVEL_LABELS[eighths], percentage: (eighths / 8) * 100 };
}

function ReceptionDetails({ service }: { service: PublicServiceView }) {
  const fuel = fuelLevelInfo(service.fuelLevel);
  const fuelPercentage = fuel?.percentage ?? 0;
  // Reserva en rojo de error, poco tanque en ámbar y suficiente en verde; la etiqueta de texto va siempre debajo.
  const fuelColor = fuelPercentage <= 25 ? "bg-destructive" : fuelPercentage <= 87.5 ? "bg-warning" : "bg-success";
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 print:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Condiciones del vehículo</h3>
          <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted-foreground">{service.vehicleConditions || "No especificado"}</p>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Pertenencias del cliente</h3>
          <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted-foreground">{service.customerItems || "No especificado"}</p>
        </div>
      </div>
      {fuel && (
        <div>
          <h3 className="text-sm font-semibold">Nivel de combustible</h3>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-border print:hidden" aria-hidden>
            <div className={cn("h-full rounded-full", fuelColor)} style={{ width: `${fuelPercentage}%` }} />
          </div>
          <p className="mt-1 text-center text-xs tabular-nums text-muted-foreground">{fuel.label}</p>
        </div>
      )}
    </>
  );
}

const safetyPointOf = (inspection: PublicSafetyInspection, key: string): PublicSafetyPoint | undefined => {
  const value = inspection[key];
  return value && typeof value === "object" ? value : undefined;
};

const textOf = (inspection: PublicSafetyInspection, key: string): string | undefined => {
  const value = inspection[key];
  return typeof value === "string" ? value : undefined;
};

function hasSafetyData(inspection: PublicSafetyInspection): boolean {
  return Object.keys(inspection).some((key) => {
    const status = safetyPointOf(inspection, key)?.status;
    return !!status && status !== "na";
  });
}

const SAFETY_GROUPS = [
  {
    title: "LUCES",
    items: [
      { name: "luces_altas_bajas_niebla", label: "ALTAS, BAJAS Y NIEBLA" },
      { name: "luces_cuartos", label: "CUARTOS" },
      { name: "luces_direccionales", label: "DIRECCIONALES" },
      { name: "luces_frenos_reversa", label: "FRENOS Y REVERSA" },
      { name: "luces_interiores", label: "INTERIORES" },
    ],
  },
  {
    title: "NIVELES Y FUGAS",
    items: [
      { name: "fugas_refrigerante", label: "REFRIGERANTE" },
      { name: "fugas_limpiaparabrisas", label: "LIMPIAPARABRISAS" },
      { name: "fugas_frenos_embrague", label: "FRENOS Y EMBRAGUE" },
      { name: "fugas_transmision", label: "TRANSMISIÓN" },
      { name: "fugas_direccion_hidraulica", label: "DIRECCIÓN HIDRÁULICA" },
    ],
  },
  {
    title: "CARROCERÍA",
    items: [
      { name: "carroceria_cristales_espejos", label: "CRISTALES/ESPEJOS" },
      { name: "carroceria_puertas_cofre", label: "PUERTAS/COFRE/CAJUELA" },
      { name: "carroceria_asientos_tablero", label: "ASIENTOS/TABLERO" },
      { name: "carroceria_plumas", label: "PLUMAS LIMPIAPARABRISAS" },
    ],
  },
  {
    title: "SUSPENSIÓN",
    items: [
      { name: "suspension_rotulas", label: "RÓTULAS" },
      { name: "suspension_amortiguadores", label: "AMORTIGUADORES" },
      { name: "suspension_caja_direccion", label: "CAJA DE DIRECCIÓN" },
      { name: "suspension_terminales", label: "TERMINALES" },
    ],
  },
  {
    title: "LLANTAS",
    items: [
      { name: "llantas_delanteras_traseras", label: "DELANTERAS/TRASERAS" },
      { name: "llantas_refaccion", label: "REFACCIÓN" },
    ],
  },
  {
    title: "FRENOS",
    items: [
      { name: "frenos_discos_delanteros", label: "FRENOS DELANTEROS" },
      { name: "frenos_discos_traseros", label: "FRENOS TRASEROS" },
    ],
  },
  {
    title: "OTROS",
    items: [
      { name: "otros_tuberia_escape", label: "SISTEMA DE ESCAPE" },
      { name: "otros_soportes_motor", label: "SOPORTES DE MOTOR" },
      { name: "otros_claxon", label: "CLAXON" },
      { name: "otros_inspeccion_sdb", label: "INSPECCIÓN SDB" },
    ],
  },
] as const;

const SAFETY_STATUS_INFO: Record<string, { label: string; color: string; textColor: string }> = {
  ok: { label: "Bien", color: "bg-success", textColor: "text-success" },
  atencion: { label: "Atención", color: "bg-warning", textColor: "text-warning" },
  inmediata: { label: "Inmediata", color: "bg-destructive", textColor: "text-destructive" },
  na: { label: "N/A", color: "bg-border-strong", textColor: "text-subtle-foreground" },
};

function SafetyStatus({ status }: { status?: string }) {
  const info = SAFETY_STATUS_INFO[status ?? "na"] ?? SAFETY_STATUS_INFO.na;
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className={cn("h-3 w-3 rounded-full", info.color)} aria-hidden />
      <span className={cn("text-xs font-semibold", info.textColor)}>{info.label}</span>
    </div>
  );
}

function SafetyChecklistDisplay({ inspection }: { inspection: PublicSafetyInspection }) {
  const notes = textOf(inspection, "inspectionNotes");
  const technicianSignature = textOf(inspection, "technicianSignature");
  return (
    <section aria-labelledby="revision-seguridad" className={cn(CARD, "overflow-hidden")}>
      <div className="border-b px-4 py-3 sm:px-5">
        <h2 id="revision-seguridad" className="flex items-center gap-2 text-base font-bold">
          <ClipboardCheck className="h-5 w-5 text-subtle-foreground" aria-hidden />
          Revisión de puntos de seguridad
        </h2>
      </div>
      <div className="space-y-6 p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
          {SAFETY_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-2 border-b-2 border-foreground pb-1 text-sm font-bold tracking-wide">{group.title}</h3>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const point = safetyPointOf(inspection, item.name);
                  return (
                    <div key={item.name} className="border-b border-dashed py-2 last:border-none">
                      <div className="flex items-center justify-between text-sm">
                        <span className="pr-4">{item.label}</span>
                        <SafetyStatus status={point?.status} />
                      </div>
                      {point?.notes && (
                        <p className="mt-1 border-l-2 border-border pl-2 text-xs text-muted-foreground">Nota: {point.notes}</p>
                      )}
                      {point?.photos && point.photos.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {point.photos.map((photo, i) => (
                            <div key={`${photo}-${i}`} className="relative h-16 w-16 overflow-hidden rounded-sm border bg-muted">
                              <Image src={photo} alt={`${item.label}, foto ${i + 1}`} fill sizes="64px" style={{ objectFit: "cover" }} unoptimized={skipOptimizer(photo)} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div>
          <h3 className="text-sm font-semibold">Observaciones generales</h3>
          <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{notes || "Sin observaciones."}</p>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Firma del técnico</h3>
          <div className="mt-1 flex h-24 items-center justify-center rounded-md border bg-muted p-2">
            {technicianSignature ? (
              <Image src={normalizeDataUrl(technicianSignature)} alt="Firma del técnico" width={200} height={80} style={{ objectFit: "contain" }} unoptimized />
            ) : (
              <span className="text-xs text-subtle-foreground">Sin firma</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const PHOTO_CATEGORY_LABELS: Record<string, string> = {
  reception: "Recepción",
  service: "Servicio",
  before: "Antes",
  after: "Después",
};

function PhotoGrid({ photos, altPrefix }: { photos: string[]; altPrefix: string }) {
  return (
    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
      {photos.map((photo, i) => (
        <div key={`${photo}-${i}`} className="relative aspect-square overflow-hidden rounded-md bg-muted">
          <Image
            src={photo}
            alt={`${altPrefix}, foto ${i + 1}`}
            fill
            sizes="(max-width: 640px) 50vw, 25vw"
            style={{ objectFit: "cover" }}
            unoptimized={skipOptimizer(photo)}
          />
        </div>
      ))}
    </div>
  );
}

function PhotoReportContent({ photoReports }: { photoReports: PublicPhotoReport[] }) {
  // Carrocería: el antes y el después de cada pieza, juntos y en el orden del catálogo.
  // Varias partidas «Otra pieza» llevan su `itemId` y su nombre en el título del reporte.
  const byPanel = new Map<string, { panel: string; label: string; before: string[]; after: string[] }>();
  const others: { title: string; description?: string; photos: string[] }[] = [];
  for (const report of photoReports) {
    const title = report.title ?? PHOTO_CATEGORY_LABELS[report.category ?? ""] ?? "Fotos";
    if (report.panel && (report.category === "before" || report.category === "after")) {
      const key = report.itemId ? `${report.panel}:${report.itemId}` : report.panel;
      const label = (report.itemId ? title.split(" · ")[0] : null) || (getBodyPanel(report.panel)?.label ?? "Pieza");
      const group = byPanel.get(key) ?? { panel: report.panel, label, before: [], after: [] };
      group[report.category].push(...report.photos);
      byPanel.set(key, group);
    } else {
      others.push({ title, description: report.description, photos: report.photos });
    }
  }
  const panelOrder = (id: string) => {
    const index = BODY_PANELS.findIndex((panel) => panel.id === id);
    return index < 0 ? BODY_PANELS.length : index;
  };
  const panels = [...byPanel.entries()].sort(([, a], [, b]) => panelOrder(a.panel) - panelOrder(b.panel));

  return (
    <section aria-labelledby="reporte-fotografico" className={cn(CARD, "overflow-hidden")}>
      <div className="border-b px-4 py-3 sm:px-5">
        <h2 id="reporte-fotografico" className="flex items-center gap-2 text-base font-bold">
          <Camera className="h-5 w-5 text-subtle-foreground" aria-hidden />
          Reporte fotográfico
        </h2>
      </div>
      <div className="space-y-6 p-4 sm:p-5">
        {panels.map(([key, group]) => (
          <section key={key} aria-label={group.label}>
            <h3 className="font-semibold">{group.label}</h3>
            <div className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-2">
              {(["before", "after"] as const).map((moment) => (
                <div key={moment}>
                  <p className="type-eyebrow">{PHOTO_CATEGORY_LABELS[moment]}</p>
                  {group[moment].length > 0 ? (
                    <PhotoGrid photos={group[moment]} altPrefix={`${group.label}, ${PHOTO_CATEGORY_LABELS[moment].toLowerCase()}`} />
                  ) : (
                    <p className="mt-2 text-sm text-subtle-foreground">Sin fotos.</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
        {others.map((report, index) => (
          <section key={`${report.title}-${index}`} aria-label={report.title}>
            <h3 className="font-semibold">{report.title}</h3>
            {report.description && <p className="text-sm text-muted-foreground">{report.description}</p>}
            <PhotoGrid photos={report.photos} altPrefix={report.title} />
          </section>
        ))}
      </div>
    </section>
  );
}
