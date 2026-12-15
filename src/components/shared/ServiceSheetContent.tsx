// src/components/shared/ServiceSheetContent.tsx
// Hoja de la orden que ve el cliente en /s/[id] (Corte 12). Recibe solo la vista en lista blanca de la copia pública
// (PublicServiceView) y la configuración del taller que leyó el servidor: no abre Firestore ni descarga íconos de
// terceros. Las acciones (agendar, confirmar, cancelar, firmar) las hace la página y vuelve a pedir la orden.
"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CalendarCheck,
  CalendarDays,
  Car as CarIcon,
  CheckCircle,
  Circle,
  FileJson,
  Loader2,
  MapPin,
  MessageCircle,
  Receipt,
  Signature,
  User,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FacebookIcon, InstagramIcon } from "@/components/shared/social-icons";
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
import { formatDayKey, formatMx, isDayKey, parseAnyDate } from "@/lib/date-mx";
import { round2, splitIva } from "@/lib/money";
import type {
  PublicPhotoReport,
  PublicWorkshop,
  PublicSafetyInspection,
  PublicSafetyPoint,
  PublicServiceItem,
  PublicServiceView,
} from "@/lib/public-service";
import { displayServiceFolio } from "@/lib/service-folio";
import { capitalizeWords, cn, formatCurrency, formatNumber, getStatusInfo, normalizeDataUrl } from "@/lib/utils";
import { workshopMapsUrl } from "@/lib/workshop/config";


export type SignatureType = "reception" | "delivery";

/** Fecha y hora de un campo ISO de la orden, en hora de CDMX (igual en el servidor y en el navegador). */
const formatInstant = (value: string | undefined, pattern: string): string | null => {
  const date = parseAnyDate(value);
  return date ? formatMx(date, pattern) : null;
};

const DATE_LONG = "d 'de' MMMM 'de' yyyy";
const DEPOSIT_PERCENT = `${Math.round(DEPOSIT_RATE * 100)} %`;

// Impresión en carta, en blanco y negro. globals.css solo deja ver `.printable-content` al imprimir.
const PRINT_SHEET =
  "printable-content print:bg-white print:text-black print:**:text-black! print:**:bg-transparent! print:**:bg-none! print:**:shadow-none! print:**:border-neutral-300!";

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
  const m = t.toUpperCase().match(/([A-Z0-9-]{5,10})$/);
  return m?.[1] ?? null;
};

const splitIdentifier = (identifier?: string) => {
  const plate = extractPlate(identifier);
  if (!identifier || !plate) return { title: identifier?.trim() ?? "", plate: null as string | null };
  const title = identifier.replace(new RegExp(`${plate}$`, "i"), "").replace(/[\s–—-]+$/, "").trim();
  return { title, plate };
};

function SheetHeader({ service, workshop }: { service: PublicServiceView; workshop: PublicWorkshop }) {
  const createdAt = formatInstant(service.serviceDate, "dd 'de' MMMM 'de' yyyy");
  return (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
      <div className="relative w-[180px] h-[60px]">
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
          <div className="text-2xl font-black text-slate-800 tracking-tighter">{workshop.name}</div>
        )}
      </div>
      <div className="text-left sm:text-right bg-white px-4 py-2 rounded-xl shadow-xs border border-slate-100 flex flex-col items-start sm:items-end">
        <p className="text-xs uppercase tracking-widest text-slate-400 font-bold mb-0.5">Orden de servicio</p>
        <p className="font-black text-xl text-slate-800 leading-none">{displayServiceFolio(service)}</p>
        {createdAt && <p className="text-xs text-slate-500 mt-1.5 font-medium">{createdAt}</p>}
      </div>
    </div>
  );
}

function ClientInfo({ service, showMechanical }: { service: PublicServiceView; showMechanical: boolean }) {
  const customerName = capitalizeWords(service.customerName);
  const { title, plate } = splitIdentifier(service.vehicleIdentifier);
  const mileage = showMechanical && typeof service.mileage === "number" ? service.mileage : null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4">
      <div className="bg-white rounded-2xl p-5 shadow-xs border border-slate-100 flex items-start gap-4">
        <div className="bg-slate-50 p-3 rounded-full text-slate-400 shrink-0 border border-slate-100">
          <User className="w-6 h-6" aria-hidden />
        </div>
        <div className="flex-1">
          <p className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-0.5">Cliente</p>
          <p className="font-bold text-slate-800 text-lg leading-tight">{customerName || "Cliente"}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl p-5 shadow-xs border border-slate-100 flex items-start gap-4">
        <div className="bg-slate-50 p-3 rounded-full text-slate-400 shrink-0 border border-slate-100">
          <CarIcon className="w-6 h-6" aria-hidden />
        </div>
        <div className="flex-1">
          <p className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-0.5">Vehículo</p>
          <p className="font-bold text-slate-800 text-lg leading-tight">{title || "Vehículo"}</p>
          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
            <Badge variant="outline" className="text-xs font-semibold bg-slate-50 text-slate-600">
              {plate ?? "Sin placas"}
            </Badge>
            {mileage !== null && (
              <span className="text-xs font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded-md">
                {formatNumber(mileage)} km
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

type StatusCardInfo = {
  title: string;
  description: string | null;
  badge: { text: string; variant: NonNullable<BadgeProps["variant"]> } | null;
  cardClass: string;
  titleClass: string;
  descClass: string;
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
      cardClass: "bg-red-50 border-red-200",
      titleClass: "text-red-800",
      descClass: "text-red-700",
    };
  }
  if (status === "Agendado") {
    const confirmed = service.appointmentStatus === "Confirmada";
    const tone = {
      cardClass: confirmed ? "bg-green-50 border-green-200" : "bg-yellow-50 border-yellow-200",
      titleClass: confirmed ? "text-green-800" : "text-yellow-800",
      descClass: confirmed ? "text-green-700" : "text-yellow-700",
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
      cardClass: "bg-indigo-50 border-indigo-200",
      titleClass: "text-indigo-800",
      descClass: "text-indigo-700",
    };
  }
  if (status === "En Taller") {
    const inShop = getStatusInfo("En Taller", service.subStatus, isBodywork ? service.bodyworkStage : null);
    return {
      title: "Tu vehículo está en el taller",
      description: reception ? `Ingresó el ${reception}` : null,
      badge: isBodywork ? null : { text: inShop.label, variant: inShop.color },
      cardClass: "bg-blue-50 border-blue-200",
      titleClass: "text-blue-800",
      descClass: "text-blue-700",
    };
  }
  if (status === "Entregado") {
    return {
      title: "Vehículo entregado",
      description: [reception && `Ingresó: ${reception}`, delivery && `Entregado: ${delivery}`].filter(Boolean).join(" · ") || null,
      badge: { text: "Entregado", variant: "success" },
      cardClass: "bg-green-50 border-green-200",
      titleClass: "text-green-800",
      descClass: "text-green-700",
    };
  }
  return {
    title: "Cotización",
    description: null,
    badge: null,
    cardClass: "bg-muted/50",
    titleClass: "text-foreground",
    descClass: "text-muted-foreground",
  };
}

/** Línea de progreso de las etapas de carrocería (D27). */
function BodyworkProgress({ stageId }: { stageId: string }) {
  const current = stageNumber(stageId);
  const stage = getBodyworkStage(stageId);
  if (!stage || current === 0) return null;
  const total = BODYWORK_STAGES.length;
  return (
    <div className="mt-5 text-left">
      <p className="text-sm font-semibold text-blue-900">
        Etapa {current} de {total}: {stage.label}
      </p>
      <div
        className="mt-2 h-2 w-full rounded-full bg-blue-100 overflow-hidden print:hidden"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={current}
        aria-valuetext={`Etapa ${current} de ${total}: ${stage.label}`}
      >
        <div className="h-full bg-blue-600 transition-all" style={{ width: `${(current / total) * 100}%` }} />
      </div>
      <ol className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-x-3 gap-y-2">
        {BODYWORK_STAGES.map((s, index) => {
          const done = index + 1 < current;
          const active = index + 1 === current;
          return (
            <li
              key={s.id}
              className={cn(
                "flex items-center gap-1.5 text-xs",
                active ? "font-bold text-blue-900" : done ? "text-blue-800" : "text-slate-400",
              )}
              aria-current={active ? "step" : undefined}
            >
              {done ? (
                <CheckCircle className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden />
              ) : (
                <Circle className={cn("h-3.5 w-3.5 shrink-0", active ? "fill-blue-600 text-blue-600 print:fill-black" : "")} aria-hidden />
              )}
              {s.label}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Fecha compromiso (D8): se fija cuando el vehículo ingresa al taller; el aviso repite los días hábiles con que se calculó. */
function PromiseNotice({ service }: { service: PublicServiceView }) {
  if (!isDayKey(service.promisedDeliveryDate)) return null;
  const days = service.promisedBusinessDays ?? PROMO.maxBusinessDays;
  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-left">
      <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Fecha compromiso de entrega</p>
      <p className="mt-0.5 text-base font-bold text-slate-800 first-letter:uppercase">
        {formatDayKey(service.promisedDeliveryDate, "EEEE d 'de' MMMM 'de' yyyy")}
      </p>
      <p className="mt-0.5 text-xs text-slate-500">{days} días hábiles desde el ingreso de tu vehículo.</p>
    </div>
  );
}

/** Anticipo y saldo de una orden autorizada que aún no ingresa (D30), con la regla de devolución (D31). */
function DepositNotice({ service }: { service: PublicServiceView }) {
  const deposit = depositShown({ ...service });
  if (deposit <= 0) return null;
  const paidAt = formatInstant(service.depositPaidAt, DATE_LONG);
  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-left">
      <dl className="space-y-1 text-sm">
        <div className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-slate-600">Anticipo recibido</dt>
          <dd className="font-bold text-slate-800">
            {formatCurrency(deposit)}
            {paidAt && <span className="font-medium text-slate-500"> ({paidAt})</span>}
          </dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-slate-600">Saldo al entregar</dt>
          <dd className="font-bold text-slate-800">{formatCurrency(round2(orderTotal(service) - deposit))}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-slate-500 leading-relaxed">{DEPOSIT_TERMS.short}</p>
    </div>
  );
}

/** Cotización y valoración de carrocería: lo que se deja de anticipo en la valoración (D30), estimado sobre el total. */
function DepositEstimate({ service }: { service: PublicServiceView }) {
  const estimate = depositAmountFor(orderTotal(service));
  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-left">
      <p className="text-sm font-semibold text-slate-800">Revisamos color y piezas; se deja anticipo del {DEPOSIT_PERCENT}.</p>
      {estimate > 0 && (
        <p className="mt-1 text-sm text-slate-600">
          Anticipo estimado: <span className="font-bold text-slate-800">{formatCurrency(estimate)}</span>
        </p>
      )}
      <p className="mt-2 text-xs text-slate-500 leading-relaxed">{DEPOSIT_TERMS.short}</p>
    </div>
  );
}

function StatusCard({
  service,
  isBodywork,
  phase,
  showMechanical,
  isBusy,
  onConfirmClick,
  onCancelAppointment,
  onScheduleClick,
}: {
  service: PublicServiceView;
  isBodywork: boolean;
  phase: BodyworkPhase | null;
  showMechanical: boolean;
  isBusy: boolean;
  onConfirmClick?: () => void;
  onCancelAppointment?: () => void;
  onScheduleClick?: () => void;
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

  return (
    <>
      <div className={cn("rounded-2xl p-6 md:p-8 text-center shadow-xs border overflow-hidden relative print:break-inside-avoid", info.cardClass)}>
        <h2 className={cn("text-sm md:text-base font-black tracking-widest uppercase mb-1", info.titleClass)}>{info.title}</h2>
        {info.description && (
          <p className={cn("font-medium text-sm md:text-base first-letter:uppercase", info.descClass)}>{info.description}</p>
        )}
        {info.badge && (
          <div className="mt-4 inline-block">
            <Badge variant={info.badge.variant} className="text-sm px-4 py-1.5 shadow-xs">
              {info.badge.text}
            </Badge>
          </div>
        )}
        {stageId && <BodyworkProgress stageId={stageId} />}
        {showPromise && <PromiseNotice service={service} />}
        {isBodywork && showDeposit && <DepositNotice service={service} />}
        {isScheduled && phase === "valuation" && <DepositEstimate service={service} />}
      </div>
      {isScheduled && (onCancelAppointment || onReschedule || (isPending && onConfirmClick)) && (
        <div className="flex justify-center items-center gap-4 flex-wrap mt-6 print:hidden">
          {onCancelAppointment &&
            (isIntake ? (
              <ConfirmDialog
                triggerButton={
                  <Button variant="destructive" disabled={isBusy}>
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
                  <Button variant="destructive" disabled={isBusy}>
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
            <Button variant="outline" onClick={onReschedule} disabled={isBusy}>
              <CalendarDays className="mr-2 h-4 w-4" aria-hidden />
              Cambiar fecha
            </Button>
          )}
          {isPending && onConfirmClick && (
            <Button onClick={onConfirmClick} size="lg" disabled={isBusy} className="bg-green-600 hover:bg-green-700">
              {isBusy ? (
                <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <CheckCircle className="mr-2 h-5 w-5" aria-hidden />
              )}
              {isIntake ? "Confirmar ingreso" : "Confirmar mi cita"}
            </Button>
          )}
        </div>
      )}
      {nextServiceDate && (
        <div className="mt-4 bg-linear-to-r from-red-50 to-white border border-red-100 rounded-2xl p-5 text-center shadow-xs relative overflow-hidden">
          <div className="absolute top-0 left-0 w-1 bg-red-500 h-full" />
          <div className="flex items-center justify-center gap-2 text-red-600 mb-1">
            <CalendarCheck className="h-5 w-5" aria-hidden />
            <h3 className="font-bold tracking-widest text-sm md:text-base uppercase">Próximo servicio</h3>
          </div>
          <p className="text-slate-700 font-semibold mt-1">
            Fecha sugerida: {nextServiceDate}
            {typeof nextServiceMileage === "number" && (
              <span className="text-slate-500 ml-1">/ a los {formatNumber(nextServiceMileage)} km</span>
            )}
          </p>
        </div>
      )}
    </>
  );
}

function SheetFooter({ service, workshop }: { service: PublicServiceView; workshop: PublicWorkshop }) {
  const whatsappUrl = toWaMe(workshop.whatsapp);
  const phone = normalizePhone(workshop.phone) ? formatPhoneDisplay(workshop.phone) : null;
  const linkClass = "p-2 rounded-full text-slate-600 hover:bg-muted hover:text-slate-900";
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-3xl shadow-xs border border-slate-100 print:break-inside-avoid">
        <div className="p-6 md:p-8 grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-8 items-center">
          <div className="flex flex-col items-center text-center">
            {service.serviceAdvisorSignatureDataUrl && (
              <div className="relative w-40 h-16 shrink-0">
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
              <p className="font-bold text-sm leading-tight">{capitalizeWords(service.serviceAdvisorName) || "Asesor de servicio"}</p>
              <p className="text-xs text-muted-foreground">Asesor de servicio</p>
            </div>
          </div>
          <div className="text-center md:text-left">
            {workshop.footerLine1 && <p className="font-semibold text-lg">{workshop.footerLine1}</p>}
            {workshop.footerLine2 && <p className="text-muted-foreground">{workshop.footerLine2}</p>}
            <address className="mt-3 not-italic text-sm text-slate-600 leading-relaxed">
              <span className="block font-semibold text-slate-800">{workshop.name}</span>
              {[workshop.addressLine1, workshop.addressLine2, workshop.cityState].filter(Boolean).join(", ")}
              {phone && (
                <span className="block">
                  Tel. <a className="hover:underline" href={`tel:+${normalizePhone(workshop.phone)}`}>{phone}</a>
                </span>
              )}
              <span className="block">{BUSINESS.hours.text}</span>
            </address>
            {whatsappUrl && (
              <Button asChild variant="outline" className="mt-3 bg-white text-slate-700 hover:bg-slate-50 border-slate-200 rounded-full shadow-xs print:hidden">
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-5 w-5 mr-2 text-green-600" aria-hidden />
                  Contactar al asesor
                </a>
              </Button>
            )}
          </div>
        </div>
      </div>
      <div className="bg-white rounded-3xl shadow-xs border border-slate-100 print:hidden">
        <div className="p-6 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-2">
            <a href={workshopMapsUrl(workshop)} target="_blank" rel="noopener noreferrer" className={linkClass} aria-label="Ubicación del taller en Google Maps">
              <MapPin className="h-6 w-6" aria-hidden />
            </a>
            {whatsappUrl && (
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className={linkClass} aria-label="WhatsApp del taller">
                <MessageCircle className="h-6 w-6" aria-hidden />
              </a>
            )}
            {workshop.facebookUrl && (
              <a href={workshop.facebookUrl} target="_blank" rel="noopener noreferrer" className={linkClass} aria-label="Facebook del taller">
                <FacebookIcon className="h-6 w-6" />
              </a>
            )}
            {workshop.instagramUrl && (
              <a href={workshop.instagramUrl} target="_blank" rel="noopener noreferrer" className={linkClass} aria-label="Instagram del taller">
                <InstagramIcon className="h-6 w-6" />
              </a>
            )}
          </div>
          <div className="flex items-center gap-3 text-xs">
            <Link href="/legal/terminos" target="_blank" className="font-medium text-slate-500 hover:text-slate-800 transition-colors">
              Términos
            </Link>
            <span className="text-slate-300">•</span>
            <Link href="/legal/privacidad" target="_blank" className="font-medium text-slate-500 hover:text-slate-800 transition-colors">
              Privacidad
            </Link>
          </div>
        </div>
      </div>
    </div>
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
    <div className="bg-linear-to-r from-red-600 to-red-500 rounded-2xl shadow-md border-0 overflow-hidden mb-8 relative print:hidden">
      <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
        <Signature className="w-32 h-32 text-white transform rotate-12" aria-hidden />
      </div>
      <div className="p-6 md:p-8 flex flex-col sm:flex-row items-center justify-between gap-6 relative z-10">
        <div>
          <h4 className="text-white font-black text-lg mb-1">{copy.title}</h4>
          <p className="text-red-50 font-medium text-sm sm:text-base leading-snug max-w-md">{copy.body}</p>
        </div>
        <Button
          onClick={onSignClick}
          disabled={disabled}
          variant="secondary"
          size="lg"
          className="w-full sm:w-auto shrink-0 bg-white text-red-600 hover:bg-slate-50 rounded-xl font-bold shadow-xs"
        >
          <Signature className="mr-2 h-5 w-5" aria-hidden />
          {copy.action}
        </Button>
      </div>
    </div>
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
    <div className="bg-white rounded-2xl p-6 md:p-8 shadow-xs border border-slate-100 text-center print:break-inside-avoid">
      <h3 className="font-black text-lg text-slate-800">Agenda tu cita de valoración</h3>
      <DepositEstimate service={service} />
      {onScheduleClick && (
        <Button
          onClick={onScheduleClick}
          disabled={isBusy}
          size="lg"
          className="mt-6 bg-red-600 hover:bg-red-700 text-white rounded-full px-8 shadow-md print:hidden"
        >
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
    <div className={cn("space-y-6", PRINT_SHEET)}>
      {pendingSignature && onSignClick && (
        <SignatureActionCard type={pendingSignature} disabled={isBusy} onSignClick={() => onSignClick(pendingSignature)} />
      )}
      <SheetHeader service={service} workshop={workshop} />
      <ClientInfo service={service} showMechanical={showMechanical} />
      <StatusCard
        service={service}
        isBodywork={isBodywork}
        phase={phase}
        showMechanical={showMechanical}
        isBusy={isBusy}
        onConfirmClick={onConfirmClick}
        onCancelAppointment={onCancelAppointment}
        onScheduleClick={onScheduleClick}
      />
      {status === "Cotizacion" && isBodywork && <QuoteInvitation service={service} isBusy={isBusy} onScheduleClick={onScheduleClick} />}
      {status === "Cotizacion" && !isBodywork && onScheduleClick && (
        <div className="text-center mt-6 print:hidden">
          <Button onClick={onScheduleClick} disabled={isBusy} size="lg" className="bg-red-600 hover:bg-red-700 text-white rounded-full px-8 shadow-md">
            <CalendarDays className="mr-2 h-5 w-5" aria-hidden />
            Agendar cita
          </Button>
        </div>
      )}

      <div className="mt-10 overflow-visible">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          {tabs.length > 1 && (
            <div className="flex justify-center mb-8 print:hidden">
              <TabsList className="bg-slate-200/50 p-1.5 rounded-full inline-flex max-w-full overflow-x-auto scrollbar-hide shadow-inner border border-slate-200/50">
                {tabs.map((tab) => (
                  <TabsTrigger
                    key={tab.value}
                    value={tab.value}
                    className="rounded-full px-5 py-2 text-sm font-semibold text-slate-500 data-[state=active]:bg-red-600 data-[state=active]:text-white data-[state=active]:shadow-xs transition-all whitespace-nowrap"
                  >
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          )}
          {tabs.map((tab) => (
            <TabsContent key={tab.value} value={tab.value} className="mt-0 outline-hidden animate-in fade-in slide-in-from-bottom-4 duration-500">
              {tab.content}
            </TabsContent>
          ))}
        </Tabs>
      </div>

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

function LegalList({ conditions }: { conditions: LegalClauses }) {
  return (
    <ol className="list-decimal pl-4 space-y-1.5 text-xs text-slate-500 leading-relaxed">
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
    <div className="mt-8 text-center bg-slate-50 rounded-2xl p-6 border border-slate-100 print:break-inside-avoid">
      <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">{label}</p>
      <div className="flex items-center justify-center min-h-[80px]">
        {signature ? (
          <Image src={normalizeDataUrl(signature)} alt={alt} width={180} height={90} style={{ objectFit: "contain" }} unoptimized />
        ) : onSign ? (
          <>
            <Button onClick={onSign} disabled={disabled} className="bg-primary hover:bg-primary/90 text-white shadow-xs rounded-xl font-medium px-8 print:hidden">
              {action}
            </Button>
            <p className="hidden print:block text-sm font-medium text-slate-400">Firma pendiente</p>
          </>
        ) : (
          <p className="text-sm font-medium text-slate-400">Firma pendiente</p>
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
    <div className="space-y-6">
      <div className="bg-white rounded-3xl shadow-xs border border-slate-100 overflow-hidden">
        <div className="bg-slate-50 border-b border-slate-100 px-6 py-5 flex items-center justify-between print:break-after-avoid">
          <h3 className="font-bold text-slate-800 flex items-center gap-2">
            <Receipt className="w-5 h-5 text-slate-400" aria-hidden />
            {isBodywork ? "Desglose por pieza" : "Desglose de trabajos"}
          </h3>
          <Badge variant="outline" className="bg-white font-medium text-slate-500">
            {items.length} {items.length === 1 ? unitLabel[0] : unitLabel[1]}
          </Badge>
        </div>
        {items.length > 0 ? (
          <ul className="divide-y divide-slate-100">
            {items.map((item, index) => {
              const { title, detail } = itemLabels(item);
              const price = item.sellingPrice ?? 0;
              const showListPrice = typeof item.listPrice === "number" && item.listPrice > price;
              return (
                <li key={item.id ?? index} className="p-6 flex flex-col sm:flex-row print:flex-row justify-between items-start gap-4 print:break-inside-avoid">
                  <div className="flex-1">
                    <p className="font-bold text-slate-800">{title}</p>
                    {detail && <p className="text-sm text-slate-500 mt-0.5">{detail}</p>}
                    {item.promoApplied && (
                      <Badge variant="success" className="mt-2">
                        Promoción por pieza
                      </Badge>
                    )}
                  </div>
                  <div className="text-right whitespace-nowrap">
                    {showListPrice && (
                      <p className="text-sm text-slate-400 line-through">
                        <span className="sr-only">Precio sin promoción: </span>
                        {formatCurrency(item.listPrice ?? 0)}
                      </p>
                    )}
                    <p className="font-black text-xl text-slate-800">{formatCurrency(price)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="text-center py-12 px-6">
            <div className="bg-slate-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 border border-slate-100">
              <FileJson className="w-8 h-8 text-slate-300" aria-hidden />
            </div>
            <p className="text-slate-500 font-medium">Aún no hay {unitLabel[1]} en tu orden.</p>
          </div>
        )}
        {hasPromo && (
          <p className="px-6 pb-5 text-xs text-slate-500 leading-relaxed">
            Promoción: {formatCurrency(PROMO.pricePerPanelMXN)} por {PROMO.unit}, IVA incluido. {PROMO.conditions.join(" ")}
          </p>
        )}
        <div className="bg-slate-50 px-6 py-5 border-t border-slate-100 flex flex-col md:flex-row print:flex-row justify-between items-end md:items-center print:items-center gap-6">
          <div className="flex-1 w-full md:w-auto print:w-auto">
            <div className="space-y-1.5 text-sm w-full md:max-w-xs print:max-w-xs ml-auto md:ml-0 print:ml-0">
              <div className="flex justify-between items-center text-slate-500">
                <span>Subtotal:</span>
                <span className="font-semibold text-slate-700">{formatCurrency(subTotal)}</span>
              </div>
              <div className="flex justify-between items-center text-slate-500">
                <span>IVA (16%):</span>
                <span className="font-semibold text-slate-700">{formatCurrency(taxAmount)}</span>
              </div>
            </div>
          </div>
          <div className="text-right border-t border-slate-200 md:border-t-0 md:border-l md:pl-6 pt-4 md:pt-0 w-full md:w-auto print:border-t-0 print:border-l print:pl-6 print:pt-0 print:w-auto flex flex-col items-end">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">Total</span>
            <span className="font-black text-3xl text-red-600 leading-none">{formatCurrency(totalCost)}</span>
          </div>
        </div>
        {/* En una cancelada no se muestra: la copia pública no sabe si el anticipo se devolvió o se retuvo (D31). */}
        {deposit > 0 && status !== "Cancelado" && (
          <dl className="bg-white px-6 py-4 border-t border-slate-100 space-y-1.5 text-sm print:break-inside-avoid">
            <div className="flex justify-between gap-4 text-slate-600">
              <dt>Anticipo recibido{depositDate ? ` (${depositDate})` : ""}</dt>
              <dd className="font-semibold text-slate-700 whitespace-nowrap">{formatCurrency(deposit)}</dd>
            </div>
            <div className="flex justify-between gap-4 font-bold text-slate-800">
              <dt>{isDelivered ? "Saldo" : "Saldo al entregar"}</dt>
              <dd className="whitespace-nowrap">{formatCurrency(round2(totalCost - deposit))}</dd>
            </div>
          </dl>
        )}
        {isDelivered && (onShowTicketClick || workshop.features.facturacion) && (
          <div className="bg-white border-t border-slate-100 px-6 py-8 md:px-8 print:hidden">
            <div className="flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex-1 text-center md:text-left">
                <h4 className="font-bold text-lg text-slate-800 flex items-center justify-center md:justify-start gap-2 mb-1">
                  <Receipt className="h-5 w-5 text-primary" aria-hidden />
                  {workshop.features.facturacion ? "Comprobantes y facturación" : "Comprobante"}
                </h4>
                <p className="text-sm text-slate-500">
                  {workshop.features.facturacion
                    ? "Consulta tu ticket o genera tu factura electrónica (CFDI)."
                    : "Consulta el ticket de tu servicio."}
                </p>
              </div>

              <div className="w-full md:w-auto flex flex-col sm:flex-row gap-3">
                {onShowTicketClick && (
                  <Button onClick={onShowTicketClick} variant="outline" className="w-full sm:w-auto h-12 rounded-xl shadow-xs border-slate-200 hover:bg-slate-50 text-slate-700 font-bold">
                    <Receipt className="mr-2 h-4 w-4 text-slate-400" aria-hidden />
                    Ver ticket
                  </Button>
                )}
                {workshop.features.facturacion && (
                  <Button
                    onClick={() => setShowBillingPolicies(!showBillingPolicies)}
                    className={cn(
                      "w-full sm:w-auto h-12 rounded-xl shadow-md font-bold transition-all",
                      showBillingPolicies ? "bg-slate-100 text-slate-700 hover:bg-slate-200" : "bg-primary text-white hover:bg-primary/90",
                    )}
                  >
                    <FileJson className="mr-2 h-4 w-4" aria-hidden />
                    {showBillingPolicies ? "Ocultar facturación" : "Generar factura"}
                  </Button>
                )}
              </div>
            </div>

            {workshop.features.facturacion && showBillingPolicies && (
              <div className="mt-6 pt-6 border-t border-slate-100 animate-in fade-in slide-in-from-top-2 duration-300">
                <div className="bg-amber-50/80 rounded-2xl p-5 border border-amber-100 mb-5">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" aria-hidden />
                    <div className="text-sm leading-relaxed text-amber-900">
                      <p className="font-bold mb-1 tracking-wide uppercase text-[10px] text-amber-600">Políticas de facturación</p>
                      <p className="mb-2">
                        Tienes <strong>48 horas</strong> posteriores a la emisión de este ticket para facturar. Si es el último día del mes, debe generarse antes de las <strong>20:00 hrs</strong>.
                      </p>
                      <p>
                        Toda cancelación o re-emisión por errores en los datos conlleva un costo administrativo de <strong>$250.00 MXN</strong>.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button asChild size="lg" className="w-full sm:w-auto h-14 px-8 rounded-2xl shadow-md bg-green-600 hover:bg-green-700 text-white font-bold transition-all active:scale-[0.98]">
                    <Link href={`/facturar?folio=${encodeURIComponent(service.folio || service.id)}&total=${totalCost}`} target="_blank">
                      Ir al portal de facturación
                    </Link>
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className={cn("grid grid-cols-1 gap-6", isDelivered && "md:grid-cols-2")}>
        {showReceptionCard && (
          <div className="bg-white rounded-3xl shadow-xs border border-slate-100 p-6 md:p-8 flex flex-col">
            <h3 className="font-bold text-slate-800 text-lg mb-4">Ingreso del vehículo al taller</h3>
            <div className="space-y-6 flex-1">
              <ReceptionDetails service={service} />
              <div className="border-t border-slate-100 pt-6">
                <h4 className="font-semibold text-slate-700 mb-2">Condiciones de ingreso</h4>
                <LegalList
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
          </div>
        )}

        {isDelivered && (
          <div className="bg-white rounded-3xl shadow-xs border border-slate-100 p-6 md:p-8 flex flex-col">
            <h3 className="font-bold text-slate-800 text-lg mb-4">Salida y conformidad</h3>
            <div className="space-y-6 flex-1 flex flex-col justify-between">
              <div>
                <h4 className="font-semibold text-slate-700 mb-2">{WARRANTY_CONDITIONS.title}</h4>
                <LegalList conditions={WARRANTY_CONDITIONS} />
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
          </div>
        )}
      </div>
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
  const fuelColor =
    fuelPercentage <= 25 ? "bg-red-500" : fuelPercentage <= 50 ? "bg-orange-400" : fuelPercentage <= 87.5 ? "bg-yellow-400" : "bg-green-500";
  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <h4 className="font-semibold">Condiciones del vehículo</h4>
          <p className="text-sm text-muted-foreground whitespace-pre-wrap">{service.vehicleConditions || "No especificado"}</p>
        </div>
        <div>
          <h4 className="font-semibold">Pertenencias del cliente</h4>
          <p className="text-sm text-muted-foreground whitespace-pre-wrap">{service.customerItems || "No especificado"}</p>
        </div>
      </div>
      {fuel && (
        <div>
          <h4 className="font-semibold">Nivel de combustible</h4>
          <div className="h-2 w-full bg-gray-200 rounded-full overflow-hidden border border-gray-300 mt-2 print:hidden">
            <div className={cn("h-full transition-all", fuelColor)} style={{ width: `${fuelPercentage}%` }} />
          </div>
          <p className="text-center text-xs mt-1">{fuel.label}</p>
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
  ok: { label: "Bien", color: "bg-green-500", textColor: "text-green-700" },
  atencion: { label: "Atención", color: "bg-yellow-400", textColor: "text-yellow-700" },
  inmediata: { label: "Inmediata", color: "bg-red-500", textColor: "text-red-700" },
  na: { label: "N/A", color: "bg-gray-300", textColor: "text-gray-500" },
};

function SafetyStatus({ status }: { status?: string }) {
  const info = SAFETY_STATUS_INFO[status ?? "na"] ?? SAFETY_STATUS_INFO.na;
  return (
    <div className="flex items-center gap-2">
      <div className={cn("h-3 w-3 rounded-full", info.color)} />
      <span className={cn("text-xs font-semibold", info.textColor)}>{info.label}</span>
    </div>
  );
}

function SafetyChecklistDisplay({ inspection }: { inspection: PublicSafetyInspection }) {
  const notes = textOf(inspection, "inspectionNotes");
  const technicianSignature = textOf(inspection, "technicianSignature");
  return (
    <div className="bg-white rounded-3xl shadow-xs border border-slate-100 overflow-hidden">
      <div className="bg-slate-50 border-b border-slate-100 px-6 py-5">
        <h3 className="font-bold text-slate-800 flex items-center gap-2">
          <CheckCircle className="w-5 h-5 text-slate-400" aria-hidden />
          Revisión de puntos de seguridad
        </h3>
      </div>
      <div className="p-6 md:p-8 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
          {SAFETY_GROUPS.map((group) => (
            <div key={group.title}>
              <h4 className="font-bold text-base mb-2 border-b-2 border-primary pb-1">{group.title}</h4>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const point = safetyPointOf(inspection, item.name);
                  return (
                    <div key={item.name} className="py-2 border-b border-dashed last:border-none">
                      <div className="flex justify-between items-center text-sm">
                        <span className="pr-4">{item.label}</span>
                        <SafetyStatus status={point?.status} />
                      </div>
                      {point?.notes && (
                        <p className="text-xs text-muted-foreground mt-1 pl-2 border-l-2 border-slate-200">Nota: {point.notes}</p>
                      )}
                      {point?.photos && point.photos.length > 0 && (
                        <div className="mt-2 flex gap-2 flex-wrap">
                          {point.photos.map((photo, i) => (
                            <div key={`${photo}-${i}`} className="relative w-16 h-16 rounded border bg-slate-100">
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
          <h4 className="font-semibold">Observaciones generales</h4>
          <p className="text-sm text-muted-foreground mt-1 whitespace-pre-wrap">{notes || "Sin observaciones."}</p>
        </div>
        <div>
          <h4 className="font-semibold">Firma del técnico</h4>
          <div className="mt-1 p-2 h-24 border rounded-md bg-muted/50 flex items-center justify-center">
            {technicianSignature ? (
              <Image src={normalizeDataUrl(technicianSignature)} alt="Firma del técnico" width={200} height={80} style={{ objectFit: "contain" }} unoptimized />
            ) : (
              <span className="text-xs text-muted-foreground">Sin firma</span>
            )}
          </div>
        </div>
      </div>
    </div>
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
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 mt-2">
      {photos.map((photo, i) => (
        <div key={`${photo}-${i}`} className="relative aspect-square bg-muted rounded-sm overflow-hidden">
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
    <div className="bg-white rounded-3xl shadow-xs border border-slate-100 overflow-hidden">
      <div className="bg-slate-50 border-b border-slate-100 px-6 py-5">
        <h3 className="font-bold text-slate-800 flex items-center gap-2">
          <CheckCircle className="w-5 h-5 text-slate-400" aria-hidden />
          Reporte fotográfico
        </h3>
      </div>
      <div className="p-6 md:p-8 space-y-6">
        {panels.map(([key, group]) => (
          <section key={key} aria-label={group.label}>
            <h4 className="font-semibold text-slate-800">{group.label}</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
              {(["before", "after"] as const).map((moment) => (
                <div key={moment}>
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-400">{PHOTO_CATEGORY_LABELS[moment]}</p>
                  {group[moment].length > 0 ? (
                    <PhotoGrid photos={group[moment]} altPrefix={`${group.label}, ${PHOTO_CATEGORY_LABELS[moment].toLowerCase()}`} />
                  ) : (
                    <p className="text-sm text-slate-400 mt-2">Sin fotos.</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
        {others.map((report, index) => (
          <section key={`${report.title}-${index}`} aria-label={report.title}>
            <h4 className="font-semibold text-slate-800">{report.title}</h4>
            {report.description && <p className="text-sm text-slate-500">{report.description}</p>}
            <PhotoGrid photos={report.photos} altPrefix={report.title} />
          </section>
        ))}
      </div>
    </div>
  );
}
