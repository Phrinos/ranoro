// src/app/(app)/servicios/components/tabs/tab-bodywork.tsx
"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import { useFormContext } from "react-hook-form";
import { CalendarClock, CheckCircle2, History, Loader2, Paintbrush, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { BODYWORK_STAGES, getBodyPanel, getBodyworkStage, stageNumber } from "@/lib/bodywork";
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
import { PROMISE_TONE_CLASSES, type BodyworkOrderMeta } from "../cards/bodywork-summary";

const LONG_DAY = "EEEE d 'de' MMMM 'de' yyyy";
const MAX_PHOTOS_PER_SIDE = 10;

const formatInstant = (iso: unknown): string => {
  const d = parseAnyDate(iso);
  return d ? formatMx(d, "dd/MM/yyyy HH:mm") : "";
};

export interface TabBodyworkProps {
  meta: BodyworkOrderMeta;
  isReadOnly?: boolean;
  /** Asesor o administrador: registra la autorización y mueve la fecha con motivo. El Técnico solo la ve. */
  canManagePromise: boolean;
  onFixPromise?: () => Promise<void>;
  onReschedulePromise?: (input: { extraBusinessDays: number; reason: string }) => Promise<void>;
}

export function TabBodywork({ meta, isReadOnly, canManagePromise, onFixPromise, onReschedulePromise }: TabBodyworkProps) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-7 space-y-6">
        <StageCard meta={meta} isReadOnly={isReadOnly} />
        <PanelPhotos isReadOnly={isReadOnly} />
      </div>
      <div className="xl:col-span-5">
        <PromiseCard
          meta={meta}
          canManage={canManagePromise && !isReadOnly}
          onFixPromise={onFixPromise}
          onReschedulePromise={onReschedulePromise}
        />
      </div>
    </div>
  );
}

// ── Etapa ────────────────────────────────────────────────────────────────────

function StageCard({ meta, isReadOnly }: { meta: BodyworkOrderMeta; isReadOnly?: boolean }) {
  const { watch, setValue } = useFormContext<ServiceFormValues>();
  const stageId = watch("bodyworkStage");
  const status = watch("status");
  const current = stageNumber(stageId);
  const inShop = status === "En Taller";
  const locked = status === "Entregado" || status === "Cancelado";
  const log = [...(meta.stageLog ?? [])].reverse();

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Paintbrush className="h-5 w-5 text-primary" aria-hidden /> Etapa del trabajo
        </CardTitle>
        <CardDescription>
          {inShop
            ? "Muévela conforme avanza el vehículo; cada cambio queda en la bitácora con quién y cuándo."
            : locked
              ? "La orden ya está cerrada."
              : "La etapa arranca en Recepción cuando el vehículo pasa a «En Taller»."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="grid grid-cols-5 sm:grid-cols-10 gap-1" aria-label="Avance de la orden">
          {BODYWORK_STAGES.map((stage, i) => {
            const n = i + 1;
            const done = current > 0 && n < current;
            const active = n === current;
            return (
              <li key={stage.id} className="flex flex-col items-center gap-1 text-center" aria-current={active ? "step" : undefined}>
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold",
                    active && "bg-primary text-primary-foreground border-primary",
                    done && "bg-primary/15 text-primary border-primary/40",
                    !active && !done && "bg-muted text-muted-foreground"
                  )}
                >
                  {done ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : n}
                </span>
                <span className={cn("text-[10px] leading-tight", active ? "font-bold text-foreground" : "text-muted-foreground")}>
                  {stage.label}
                </span>
              </li>
            );
          })}
        </ol>

        {inShop && !isReadOnly && (
          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
            <div className="flex-1 space-y-1">
              <Label htmlFor="bodywork-stage-select">Etapa actual</Label>
              <Select
                value={stageId ?? ""}
                onValueChange={(v) => setValue("bodyworkStage", v as ServiceFormValues["bodyworkStage"], { shouldDirty: true })}
              >
                <SelectTrigger id="bodywork-stage-select" className="bg-card">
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
            {current > 0 && current < BODYWORK_STAGES.length && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setValue("bodyworkStage", BODYWORK_STAGES[current].id as ServiceFormValues["bodyworkStage"], { shouldDirty: true })
                }
              >
                Pasar a {BODYWORK_STAGES[current].label}
              </Button>
            )}
          </div>
        )}

        <div>
          <h4 className="flex items-center gap-1.5 text-sm font-semibold mb-2">
            <History className="h-4 w-4 text-muted-foreground" aria-hidden /> Bitácora de etapas
          </h4>
          {log.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aún no hay movimientos.</p>
          ) : (
            <ul className="space-y-1 text-sm max-h-56 overflow-y-auto pr-1">
              {log.map((entry, i) => (
                <li key={`${entry.at}-${i}`} className="flex flex-wrap justify-between gap-x-3 border-b border-border/40 py-1 last:border-0">
                  <span className="font-medium">
                    {stageNumber(entry.stage)}. {getBodyworkStage(entry.stage)?.label ?? entry.stage}
                  </span>
                  <span className="text-muted-foreground">
                    {formatInstant(entry.at)}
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
}: {
  meta: BodyworkOrderMeta;
  canManage: boolean;
  onFixPromise?: () => Promise<void>;
  onReschedulePromise?: (input: { extraBusinessDays: number; reason: string }) => Promise<void>;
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

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <CalendarClock className="h-5 w-5 text-primary" aria-hidden /> Fecha compromiso
        </CardTitle>
        <CardDescription>
          {PROMISE_BUSINESS_DAYS} días hábiles (lunes a sábado, sin festivos de ley ni días de cierre) desde que el cliente
          autoriza. Queda fija; solo se mueve con motivo.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {hasPromise(meta) ? (
          <>
            <div className="space-y-1">
              <p className="text-xl font-black first-letter:uppercase">{formatDayKey(meta.promisedDeliveryDate as string, LONG_DAY)}</p>
              {promise && (
                <span className={cn("inline-block rounded-md border px-2 py-0.5 text-sm font-semibold", PROMISE_TONE_CLASSES[promise.tone])}>
                  {promise.label}
                </span>
              )}
              {meta.promiseStartedAt && (
                <p className="text-xs text-muted-foreground">
                  Autorizada el {formatInstant(meta.promiseStartedAt)}
                  {meta.promisedBusinessDays ? ` · ${meta.promisedBusinessDays} días hábiles` : ""}
                </p>
              )}
            </div>
            {canManage && !closed && onReschedulePromise && (
              <Button type="button" variant="outline" onClick={() => setDialogOpen(true)}>
                Cambiar fecha con motivo
              </Button>
            )}
          </>
        ) : status === "Cotizacion" || !status ? (
          <p className="text-sm text-muted-foreground">
            Se fija cuando el cliente autoriza la cotización: al guardar la orden como «Agendado» o «En Taller».
          </p>
        ) : closed ? (
          <p className="text-sm text-muted-foreground">Esta orden no tiene fecha compromiso.</p>
        ) : (
          <div className="space-y-2">
            <p className="text-sm">
              Esta orden se autorizó sin registrar la fecha compromiso.
              {fixPreview && <> Si registras la autorización hoy, quedaría el <strong>{formatDayKey(fixPreview, LONG_DAY)}</strong>.</>}
            </p>
            {canManage && onFixPromise && (
              <Button type="button" onClick={() => void handleFix()} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Registrar autorización hoy
              </Button>
            )}
          </div>
        )}

        {log.length > 0 && (
          <div>
            <h4 className="flex items-center gap-1.5 text-sm font-semibold mb-2">
              <History className="h-4 w-4 text-muted-foreground" aria-hidden /> Cambios de fecha
            </h4>
            <ul className="space-y-2 text-sm">
              {log.map((entry, i) => (
                <li key={`${entry.at}-${i}`} className="rounded-md border border-border/50 p-2">
                  <p className="font-medium">
                    {entry.previousDate && isDayKey(entry.previousDate) ? formatDayKey(entry.previousDate, "dd/MM/yyyy") : "—"} →{" "}
                    {entry.newDate ? `${formatDayKey(entry.newDate, "dd/MM/yyyy")} (+${entry.extraBusinessDays})` : "retirada"}
                  </p>
                  <p className="text-muted-foreground">{entry.reason}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatInstant(entry.at)}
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

function PanelPhotos({ isReadOnly }: { isReadOnly?: boolean }) {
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
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Fotos antes y después por pieza</CardTitle>
        <CardDescription>El daño al recibir y el acabado al terminar, pieza por pieza.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {sections.length === 0 ? (
          <p className="text-sm text-muted-foreground">Agrega las piezas en la pestaña «Piezas» para documentar sus fotos.</p>
        ) : (
          sections.map((section) => (
            <section key={section.key} className="rounded-lg border border-border/60 p-3" aria-label={section.label}>
              <h4 className="font-semibold mb-2">{section.label}</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(["before", "after"] as const).map((side) => {
                  const photos = photosOf(section, side);
                  return (
                    <div key={side} className="space-y-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{SIDE_LABELS[side]}</p>
                      {photos.length > 0 ? (
                        <div className="grid grid-cols-3 gap-1.5">
                          {photos.map((url) => (
                            <div key={url} className="relative aspect-square overflow-hidden rounded-md bg-muted">
                              <a href={url} target="_blank" rel="noreferrer" className="block h-full w-full">
                                <Image src={url} alt={`${section.label}, ${SIDE_LABELS[side].toLowerCase()}`} fill sizes="160px" style={{ objectFit: "cover" }} />
                              </a>
                              {!isReadOnly && (
                                <button
                                  type="button"
                                  onClick={() => removePhoto(section, side, url)}
                                  className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white hover:bg-black/80"
                                  aria-label={`Quitar foto de ${section.label} (${SIDE_LABELS[side].toLowerCase()})`}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">Sin fotos.</p>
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
