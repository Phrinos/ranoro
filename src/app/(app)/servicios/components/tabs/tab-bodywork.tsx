// src/app/(app)/servicios/components/tabs/tab-bodywork.tsx
"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import { useFormContext } from "react-hook-form";
import { AlertTriangle, CalendarClock, History, Loader2, Paintbrush, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BODYWORK_STAGES, getBodyPanel, getBodyworkStage, stageNumber } from "@/lib/bodywork";
import { PromiseMeter } from "@/components/orders/promise";
import { addBusinessDaysMX } from "@/lib/business-days";
import { formatDayKey, formatMx, isDayKey, parseAnyDate } from "@/lib/date-mx";
import {
  MAX_EXTRA_BUSINESS_DAYS,
  MIN_RESCHEDULE_REASON,
  PROMISE_BUSINESS_DAYS,
  hasPromise,
  promiseStatus,
} from "@/lib/service-promise";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import type { PhotoCategory, ServiceFormValues } from "@/schemas/service-form";
import { PhotoUploader } from "../PhotoUploader";
import type { BodyworkOrderMeta } from "../cards/bodywork-summary";

const LONG_DAY = "EEEE d 'de' MMMM 'de' yyyy";
const SHORT_DAY = "EEE d 'de' MMM";
const MAX_PHOTOS_PER_SIDE = 10;

const formatInstant = (iso: unknown): string => {
  const d = parseAnyDate(iso);
  return d ? formatMx(d, "dd/MM/yyyy HH:mm") : "";
};

export interface TabBodyworkProps {
  meta: BodyworkOrderMeta;
  isReadOnly?: boolean;
  /** El Técnico agrega fotos pero no borra las existentes. */
  canDeletePhotos?: boolean;
  /** Asesor o administrador: registra el ingreso y mueve la fecha con motivo. El Técnico solo la ve. */
  canManagePromise: boolean;
  onFixPromise?: () => Promise<void>;
  onReschedulePromise?: (input: { extraBusinessDays: number; reason: string }) => Promise<void>;
}

export function TabBodywork({ meta, isReadOnly, canDeletePhotos = true, canManagePromise, onFixPromise, onReschedulePromise }: TabBodyworkProps) {
  return (
    // En móvil: etapa, fecha compromiso y fotos. Desde xl la fecha va a la derecha y ocupa las dos filas.
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12 xl:grid-rows-[auto_1fr]">
      <StageCard meta={meta} isReadOnly={isReadOnly} className="xl:col-span-7" />
      <PromiseCard
        meta={meta}
        canManage={canManagePromise && !isReadOnly}
        onFixPromise={onFixPromise}
        onReschedulePromise={onReschedulePromise}
        className="xl:col-span-5 xl:row-span-2"
      />
      <PanelPhotos isReadOnly={isReadOnly} canDeletePhotos={canDeletePhotos} className="xl:col-span-7" />
    </div>
  );
}

// ── Etapa ────────────────────────────────────────────────────────────────────

function StageCard({ meta, isReadOnly, className }: { meta: BodyworkOrderMeta; isReadOnly?: boolean; className?: string }) {
  const { watch, setValue, formState } = useFormContext<ServiceFormValues>();
  const stageId = watch("bodyworkStage");
  const status = watch("status");
  const current = stageNumber(stageId);
  // «Pasar a» avanza desde la etapa GUARDADA: un doble toque no debe brincar dos etapas.
  const savedStageId = formState.defaultValues?.bodyworkStage ?? null;
  const saved = stageNumber(savedStageId);
  const stagePending = (stageId ?? null) !== savedStageId;
  const inShop = status === "En Taller";
  const locked = status === "Entregado" || status === "Cancelado";
  const log = [...(meta.stageLog ?? [])].reverse();

  return (
    <Card className={className}>
      <CardHeader className="p-4 pb-3 sm:p-5 sm:pb-3">
        <CardTitle className="flex items-center gap-2">
          <Paintbrush className="h-5 w-5 text-muted-foreground" aria-hidden /> Etapa del trabajo
        </CardTitle>
        <CardDescription>
          {inShop
            ? "Muévela conforme avanza el vehículo; cada cambio queda en la bitácora con quién y cuándo."
            : locked
              ? "La orden ya está cerrada."
              : "La etapa arranca en Recepción cuando el vehículo pasa a «En Taller»."}
        </CardDescription>
      </CardHeader>
      {/* La línea de etapas ya va arriba de las pestañas (service-editor): aquí solo el selector y la bitácora. */}
      <CardContent className="space-y-5 p-4 pt-0 sm:p-5 sm:pt-0">
        {inShop && !isReadOnly && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="bodywork-stage-select">Etapa actual</Label>
              <Select
                value={stageId ?? ""}
                onValueChange={(v) => setValue("bodyworkStage", v as ServiceFormValues["bodyworkStage"], { shouldDirty: true })}
              >
                <SelectTrigger id="bodywork-stage-select" className="h-touch md:h-control">
                  <SelectValue placeholder="Recepción (al guardar)" />
                </SelectTrigger>
                <SelectContent>
                  {BODYWORK_STAGES.map((stage) => (
                    <SelectItem key={stage.id} value={stage.id}>
                      {stageNumber(stage.id)}. {stage.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {stagePending && current > 0 ? (
              <p className="text-sm text-muted-foreground sm:pb-2.5" role="status">
                Guarda para registrar «{BODYWORK_STAGES[current - 1].label}».
              </p>
            ) : (
              saved > 0 && saved < BODYWORK_STAGES.length && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-touch md:h-control"
                  onClick={() =>
                    setValue("bodyworkStage", BODYWORK_STAGES[saved].id as ServiceFormValues["bodyworkStage"], { shouldDirty: true })
                  }
                >
                  Pasar a {BODYWORK_STAGES[saved].label}
                </Button>
              )
            )}
          </div>
        )}

        <div className="space-y-2">
          <h4 className="type-eyebrow flex items-center gap-1.5">
            <History className="h-3.5 w-3.5" aria-hidden /> Bitácora de etapas
          </h4>
          {log.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aún no hay movimientos.</p>
          ) : (
            <ul className="max-h-56 divide-y divide-border overflow-y-auto pr-1 text-sm">
              {log.map((entry, i) => (
                <li key={`${entry.at}-${i}`} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 py-2 first:pt-0">
                  <span className="font-medium text-foreground">
                    <span className="tabular-nums">{stageNumber(entry.stage)}.</span> {getBodyworkStage(entry.stage)?.label ?? entry.stage}
                  </span>
                  <span className="text-subtle-foreground">
                    <span className="tabular-nums">{formatInstant(entry.at)}</span>
                    {entry.byName ? ` · ${entry.byName}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ── Fecha compromiso ─────────────────────────────────────────────────────────

function PromiseCard({
  meta,
  canManage,
  onFixPromise,
  onReschedulePromise,
  className,
}: {
  meta: BodyworkOrderMeta;
  canManage: boolean;
  onFixPromise?: () => Promise<void>;
  onReschedulePromise?: (input: { extraBusinessDays: number; reason: string }) => Promise<void>;
  className?: string;
}) {
  const { watch } = useFormContext<ServiceFormValues>();
  const { config } = useWorkshopConfig();
  const closures = config.closedDates;
  const formStatus = watch("status");
  const status = meta.status ?? formStatus;
  const closed = status === "Entregado" || status === "Cancelado";
  const promise = promiseStatus({ ...meta, status }, new Date(), { closures });
  const [busy, setBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const log = [...(meta.promiseLog ?? [])].reverse();

  const fixPreview = useMemo(() => {
    try {
      return addBusinessDaysMX(new Date(), PROMISE_BUSINESS_DAYS, { closures });
    } catch {
      return null;
    }
  }, [closures]);

  const handleFix = async () => {
    if (!onFixPromise) return;
    setBusy(true);
    try {
      await onFixPromise();
    } finally {
      setBusy(false);
    }
  };

  const rule = `${PROMISE_BUSINESS_DAYS} días hábiles (lunes a sábado, sin festivos de ley ni días de cierre) desde que el vehículo ingresa al taller. Queda fija; solo se mueve con motivo.`;
  const startedAt = parseAnyDate(meta.promiseStartedAt);

  return (
    <Card className={className}>
      <CardContent className="space-y-4 p-4 sm:p-5">
        <h3 className="sr-only">Fecha compromiso</h3>
        {hasPromise(meta) ? (
          <>
            <PromiseMeter
              dateKey={meta.promisedDeliveryDate as string}
              startedLabel={startedAt ? `Ingresó el ${formatMx(startedAt, SHORT_DAY)}, ${formatMx(startedAt, "HH:mm")}` : null}
              businessDays={meta.promisedBusinessDays}
              status={promise}
              note={rule}
            />
            {canManage && !closed && onReschedulePromise && (
              <Button type="button" variant="outline" className="h-touch w-full sm:w-auto md:h-control" onClick={() => setDialogOpen(true)}>
                <CalendarClock className="mr-2 h-4 w-4" aria-hidden />
                Cambiar fecha con motivo
              </Button>
            )}
          </>
        ) : (
          <div className="space-y-3">
            <p className="type-eyebrow">Fecha compromiso</p>
            {closed ? (
              <p className="text-sm text-muted-foreground">Esta orden no tiene fecha compromiso.</p>
            ) : status !== "En Taller" ? (
              <p className="text-sm text-muted-foreground">
                Se fija cuando el vehículo ingresa al taller: al guardar la orden como «En Taller».
              </p>
            ) : (
              <>
                <div className="flex gap-2 rounded-lg border border-warning/25 bg-warning-soft p-3 text-sm text-foreground">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                  <p>
                    Esta orden ingresó sin registrar la fecha compromiso.
                    {fixPreview && <> Si registras el ingreso hoy, quedaría el <strong>{formatDayKey(fixPreview, LONG_DAY)}</strong>.</>}
                  </p>
                </div>
                {canManage && onFixPromise && (
                  <Button type="button" className="h-touch w-full sm:w-auto md:h-control" onClick={() => void handleFix()} disabled={busy}>
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                    Registrar ingreso hoy
                  </Button>
                )}
              </>
            )}
            <p className="text-xs text-subtle-foreground">{rule}</p>
          </div>
        )}

        {log.length > 0 && (
          <div className="space-y-2 border-t pt-4">
            <h4 className="type-eyebrow flex items-center gap-1.5">
              <History className="h-3.5 w-3.5" aria-hidden /> Cambios de fecha
            </h4>
            <ul className="space-y-2 text-sm">
              {log.map((entry, i) => (
                <li key={`${entry.at}-${i}`} className="space-y-0.5 rounded-md border p-3">
                  <p className="font-medium tabular-nums text-foreground">
                    {entry.previousDate && isDayKey(entry.previousDate) ? formatDayKey(entry.previousDate, "dd/MM/yyyy") : "—"}{" "}
                    <span aria-hidden>→</span>
                    <span className="sr-only">a</span>{" "}
                    {entry.newDate ? `${formatDayKey(entry.newDate, "dd/MM/yyyy")} (+${entry.extraBusinessDays})` : "retirada"}
                  </p>
                  <p className="text-muted-foreground">{entry.reason}</p>
                  <p className="text-xs text-subtle-foreground">
                    <span className="tabular-nums">{formatInstant(entry.at)}</span>
                    {entry.byName ? ` · ${entry.byName}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>

      {hasPromise(meta) && onReschedulePromise && (
        <RescheduleDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          current={meta.promisedDeliveryDate as string}
          closures={closures}
          onConfirm={onReschedulePromise}
        />
      )}
    </Card>
  );
}

function RescheduleDialog({
  open,
  onOpenChange,
  current,
  closures,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: string;
  closures: string[];
  onConfirm: (input: { extraBusinessDays: number; reason: string }) => Promise<void>;
}) {
  const [days, setDays] = useState("1");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const extra = Number(days);
  const validDays = Number.isInteger(extra) && extra >= 1 && extra <= MAX_EXTRA_BUSINESS_DAYS;
  const validReason = reason.trim().length >= MIN_RESCHEDULE_REASON;

  const preview = useMemo(() => {
    if (!validDays) return null;
    try {
      return addBusinessDaysMX(current, extra, { closures });
    } catch {
      return null;
    }
  }, [current, extra, validDays, closures]);

  const submit = async () => {
    if (!validDays || !validReason) return;
    setSaving(true);
    try {
      await onConfirm({ extraBusinessDays: extra, reason: reason.trim() });
      onOpenChange(false);
      setDays("1");
      setReason("");
    } catch {
      // El aviso lo da quien llama; el diálogo queda abierto para corregir.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cambiar la fecha compromiso</DialogTitle>
          <DialogDescription>
            Hoy está para el {formatDayKey(current, LONG_DAY)}. Se suman días hábiles a esa fecha y el cambio queda registrado con
            su motivo.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="reschedule-days">Días hábiles a sumar</Label>
            <Input
              id="reschedule-days"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_EXTRA_BUSINESS_DAYS}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              aria-invalid={!validDays}
            />
            {!validDays && <p className="text-xs text-destructive">De 1 a {MAX_EXTRA_BUSINESS_DAYS} días.</p>}
            {preview && (
              <p className="text-sm">
                Nueva fecha: <strong className="inline-block first-letter:uppercase">{formatDayKey(preview, LONG_DAY)}</strong>
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="reschedule-reason">Motivo</Label>
            <Textarea
              id="reschedule-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. La refacción de la aseguradora llega el jueves."
              aria-invalid={reason.length > 0 && !validReason}
            />
            {reason.length > 0 && !validReason && (
              <p className="text-xs text-destructive">Escribe el motivo (al menos {MIN_RESCHEDULE_REASON} letras).</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={saving || !validDays || !validReason}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Guardar nueva fecha
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Fotos antes y después por pieza ──────────────────────────────────────────

type PhotoReport = NonNullable<ServiceFormValues["photoReports"]>[number];
type PanelSide = Extract<PhotoCategory, "before" | "after">;

const SIDE_LABELS: Record<PanelSide, string> = { before: "Antes", after: "Después" };
const OTHER_PANEL = "other";

type PanelSection = { key: string; panel: string; itemId: string | null; label: string };

function PanelPhotos({ isReadOnly, canDeletePhotos = true, className }: { isReadOnly?: boolean; canDeletePhotos?: boolean; className?: string }) {
  const { watch, getValues, setValue } = useFormContext<ServiceFormValues>();
  const serviceId = watch("id") ?? "";
  const items = watch("serviceItems");
  const reports = watch("photoReports");

  // Una sección por pieza del catálogo; «Otra pieza» puede repetirse, así que cada partida lleva la suya.
  const sections = useMemo(() => {
    const seen = new Set<string>();
    const out: PanelSection[] = [];
    for (const item of items ?? []) {
      const panel = item?.panel;
      if (!panel) continue;
      const itemId = panel === OTHER_PANEL ? item.id ?? null : null;
      const key = itemId ? `${panel}:${itemId}` : panel;
      if (seen.has(key)) continue;
      seen.add(key);
      const catalogLabel = getBodyPanel(panel)?.label ?? panel;
      const label = itemId && item.itemName?.trim() ? item.itemName.trim() : catalogLabel;
      out.push({ key, panel, itemId, label });
    }
    return out;
  }, [items]);

  const belongsTo = (report: PhotoReport | undefined, section: PanelSection, side: PanelSide): boolean =>
    report?.category === side &&
    report?.panel === section.panel &&
    (section.itemId === null || (report.itemId ?? null) === section.itemId);

  const photosOf = (section: PanelSection, side: PanelSide): string[] =>
    (reports ?? [])
      .filter((r) => belongsTo(r, section, side))
      .flatMap((r) => (Array.isArray(r.photos) ? r.photos : []));

  const addPhoto = (section: PanelSection, side: PanelSide, url: string) => {
    const current = [...((getValues("photoReports") ?? []) as PhotoReport[])];
    const index = current.findIndex((r) => belongsTo(r, section, side));
    if (index >= 0) {
      current[index] = { ...current[index], photos: [...(current[index].photos ?? []), url] };
    } else {
      current.push({
        category: side,
        panel: section.panel as PhotoReport["panel"],
        ...(section.itemId ? { itemId: section.itemId } : {}),
        title: `${section.label} · ${SIDE_LABELS[side].toLowerCase()}`,
        description: "",
        photos: [url],
      });
    }
    setValue("photoReports", current, { shouldDirty: true });
  };

  const removePhoto = (section: PanelSection, side: PanelSide, url: string) => {
    const current = ((getValues("photoReports") ?? []) as PhotoReport[]).map((r) =>
      belongsTo(r, section, side) ? { ...r, photos: (r.photos ?? []).filter((p) => p !== url) } : r
    );
    setValue(
      "photoReports",
      current.filter((r) => !(belongsTo(r, section, side) && (r.photos ?? []).length === 0)),
      { shouldDirty: true }
    );
  };

  return (
    <Card className={className}>
      <CardHeader className="p-4 pb-3 sm:p-5 sm:pb-3">
        <CardTitle>Fotos antes y después por pieza</CardTitle>
        <CardDescription>El daño al recibir y el acabado al terminar, pieza por pieza.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0 sm:p-5 sm:pt-0">
        {sections.length === 0 ? (
          <p className="text-sm text-muted-foreground">Agrega las piezas en la pestaña «Piezas» para documentar sus fotos.</p>
        ) : (
          sections.map((section) => (
            <section key={section.key} className="rounded-lg border p-3 sm:p-4" aria-label={section.label}>
              <h4 className="mb-3 break-words text-base font-bold leading-snug">{section.label}</h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {(["before", "after"] as const).map((side) => {
                  const photos = photosOf(section, side);
                  const sideLabel = SIDE_LABELS[side];
                  return (
                    <div
                      key={side}
                      role="group"
                      aria-label={`${sideLabel}: ${photos.length} ${photos.length === 1 ? "foto" : "fotos"}`}
                      className="space-y-2"
                    >
                      {photos.length > 0 ? (
                        <ul className="grid grid-cols-3 gap-2">
                          {photos.map((url, index) => (
                            <li key={url} className="relative aspect-4/3 overflow-hidden rounded-md bg-muted">
                              <a
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="block h-full w-full rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                              >
                                <Image src={url} alt={`${section.label}, ${sideLabel.toLowerCase()}`} fill sizes="160px" style={{ objectFit: "cover" }} />
                              </a>
                              {index === 0 && (
                                <span
                                  aria-hidden
                                  className="pointer-events-none absolute bottom-1 left-1 rounded-sm bg-card/90 px-1.5 py-0.5 text-xs font-medium text-foreground"
                                >
                                  {sideLabel} · <span className="tabular-nums">{photos.length}</span>
                                </span>
                              )}
                              {!isReadOnly && canDeletePhotos && (
                                <button
                                  type="button"
                                  onClick={() => removePhoto(section, side, url)}
                                  className="absolute right-1 top-1 flex size-10 items-center justify-center rounded-full border bg-card/90 text-foreground shadow-xs transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                                  aria-label={`Quitar foto de ${section.label} (${sideLabel.toLowerCase()})`}
                                >
                                  <X className="h-4 w-4" aria-hidden />
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="flex h-24 items-center justify-center rounded-md border border-dashed border-border-strong text-xs text-subtle-foreground">
                          {sideLabel}
                        </div>
                      )}
                      {!isReadOnly && (
                        <PhotoUploader
                          serviceId={serviceId}
                          photosLength={photos.length}
                          maxPhotos={MAX_PHOTOS_PER_SIDE}
                          onUploadComplete={(_target, url) => addPhoto(section, side, url)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </CardContent>
    </Card>
  );
}
