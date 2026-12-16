// src/app/(app)/servicios/components/cards/pre-intake-card.tsx
"use client";

// «Antes del ingreso» (Corte 21, D30–D32): anticipo, pintura, piezas de reemplazo y la propuesta de ingreso de una orden
// de carrocería. Todo se decide con la orden GUARDADA (`record`); las piezas se marcan en el formulario y se guardan
// con el autoguardado. En En Taller, Entregado o Cancelado solo queda el resumen del anticipo (y, si se canceló, el motivo).
import React, { useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { AlertTriangle, CalendarCheck, ClipboardCheck, CloudOff, Loader2, Paintbrush, Package, Receipt, Save, Wallet, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { formatCurrency } from "@/lib/utils";
import { formatMx, parseAnyDate } from "@/lib/date-mx";
import { toNumber } from "@/lib/money";
import { getBodyPanel } from "@/lib/bodywork";
import {
  BODYWORK_PHASE_LABELS,
  SUPPLY_STATUSES,
  SUPPLY_STATUS_LABELS,
  appointmentKindOf,
  balanceDue,
  bodyworkPhase,
  canProposeIntake,
  depositAmountFor,
  depositPaid,
  depositPaymentsOf,
  hasDeposit,
  intakeBlockers,
  isReplacementItem,
  paintOf,
  supplyStatusOf,
  type SupplyStatus,
} from "@/lib/bodywork-flow";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import type { PaintSupplyChange } from "@/lib/services/service.service";
import type { ServiceRecord } from "@/types";
import type { ServiceFormValues } from "@/schemas/service-form";
import { DepositDialog, type DepositRequest } from "../dialogs/deposit-dialog";
import { ProposeIntakeDialog } from "../dialogs/propose-intake-dialog";

/** Estados en los que la orden aún no ingresa y la tarjeta se puede operar. */
const PRE_INTAKE_STATUSES: ReadonlySet<string> = new Set(["Cotizacion", "Agendado", "Autorizado"]);

const formatInstant = (iso: unknown, pattern = "dd/MM/yyyy HH:mm"): string => {
  const d = parseAnyDate(iso);
  return d ? formatMx(d, pattern) : "";
};

export interface PreIntakeActions {
  /** Guardado explícito sin salir de la orden (la misma fila de guardados del editor). */
  onSaveNow: () => Promise<void>;
  onRegisterDeposit: (request: DepositRequest) => Promise<boolean>;
  onPaintChange: (change: PaintSupplyChange) => Promise<boolean>;
  onProposeIntake: (scheduledAt: Date) => Promise<boolean>;
  /** `shown`: la orden como estaba al abrir la confirmación; si el cliente respondió después, no se retira. */
  onWithdrawIntake: (shown: ServiceRecord) => Promise<void>;
  /** Abre el ticket de la orden; con anticipo y sin entregar, el ticket es el recibo del anticipo. */
  onShowReceipt: () => void;
}

interface PreIntakeCardProps extends PreIntakeActions {
  /** La orden como está en Firestore. */
  record: ServiceRecord;
  isReadOnly: boolean;
  /** abilities.charge: cobra el anticipo. */
  canCharge: boolean;
  /** Asesor o administrador (no el Técnico): pintura, piezas y la propuesta de ingreso. */
  canManage: boolean;
  hasUnsavedChanges: boolean;
  isSaving: boolean;
}

export function PreIntakeCard(props: PreIntakeCardProps) {
  const { record } = props;
  const status = typeof record.status === "string" ? record.status : "";
  const operable = PRE_INTAKE_STATUSES.has(status);
  const phase = bodyworkPhase(record);

  return (
    <Card>
      <CardHeader className="p-4 pb-3 sm:p-5 sm:pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <ClipboardCheck className="h-5 w-5 text-muted-foreground" aria-hidden /> Antes del ingreso
          </CardTitle>
          {phase && (
            <Badge variant="outline" className="text-xs">
              {BODYWORK_PHASE_LABELS[phase]}
            </Badge>
          )}
        </div>
        <CardDescription>
          {operable
            ? "Anticipo del 50 %, pintura y piezas de reemplazo. Con todo en el taller se propone el ingreso; los 7 días hábiles cuentan desde que el vehículo ingresa."
            : status === "Cancelado"
              ? "Cancelación y resumen del anticipo de la orden."
              : "Resumen del anticipo de la orden."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0 sm:p-5 sm:pt-0">
        {operable ? (
          <OperableView {...props} />
        ) : (
          <>
            {status === "Cancelado" && <CancellationNote record={record} />}
            <DepositSummary record={record} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ── Cancelación ──────────────────────────────────────────────────────────────

function CancellationNote({ record }: { record: ServiceRecord }) {
  const textOf = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const reason = textOf(record.cancellationReason);
  const by = textOf(record.cancelledByName);
  const when = formatInstant(record.cancellationTimestamp);
  const who = [when && `el ${when}`, by && `por ${by}`].filter(Boolean).join(" ");
  return (
    <div role="note" aria-label="Cancelación de la orden" className="space-y-1 rounded-md border border-destructive/30 bg-destructive-soft p-3 text-sm">
      <p className="flex items-center gap-1.5 font-semibold text-destructive">
        <XCircle className="h-4 w-4 shrink-0" aria-hidden /> Orden cancelada{who ? ` ${who}` : ""}
      </p>
      <p className="text-foreground">
        <span className="text-muted-foreground">Motivo: </span>
        {reason || "Sin motivo registrado."}
      </p>
    </div>
  );
}

// ── Resumen (En Taller, Entregado, Cancelado) ────────────────────────────────

function DepositSummary({ record }: { record: ServiceRecord }) {
  const deposit = depositPaid(record);
  if (!(deposit > 0)) return <p className="text-sm text-muted-foreground">Esta orden no tiene anticipo registrado.</p>;
  const method = depositPaymentsOf(record.payments)[0]?.method;
  const balance = balanceDue(record);
  const retained = toNumber(record.retainedDeposit);
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
      <SummaryItem
        label="Anticipo"
        value={formatCurrency(deposit)}
        hint={[typeof method === "string" ? method : "", formatInstant(record.depositPaidAt, "dd/MM/yyyy")].filter(Boolean).join(" · ")}
      />
      <SummaryItem label="Total de la orden" value={formatCurrency(toNumber(record.totalCost))} />
      {record.status === "Cancelado" ? (
        <SummaryItem
          label={retained > 0 ? "Anticipo retenido" : "Anticipo"}
          value={retained > 0 ? formatCurrency(retained) : record.depositRefunded ? "Devuelto" : "—"}
          hint={retained > 0 ? "La pintura ya se había pedido: cuenta como ingreso del taller." : record.depositRefunded ? "Se devolvió con contra-asiento en caja." : undefined}
        />
      ) : (
        <SummaryItem
          label={record.status === "Entregado" ? "Saldo cobrado al entregar" : "Saldo por cobrar al entregar"}
          value={formatCurrency(balance)}
          hint={balance < 0 ? "El anticipo es mayor que el total: corrige las piezas antes de entregar." : undefined}
          warn={balance < 0}
        />
      )}
    </dl>
  );
}

function SummaryItem({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div className="space-y-1 rounded-md border bg-background p-3">
      <dt className="type-eyebrow">{label}</dt>
      <dd className="type-figure text-xl">{value}</dd>
      {hint && (
        <dd className={warn ? "flex items-start gap-1 text-xs font-medium text-warning" : "text-xs text-muted-foreground"}>
          {warn && <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />}
          {hint}
        </dd>
      )}
    </div>
  );
}

// ── Operable (Cotización, Agendado, Autorizado) ─────────────────────────────

function OperableView(props: PreIntakeCardProps) {
  const { isReadOnly, hasUnsavedChanges, isSaving, onSaveNow } = props;
  const pending = hasUnsavedChanges || isSaving;
  const [savingNow, setSavingNow] = useState(false);

  const saveNow = async () => {
    if (savingNow) return;
    setSavingNow(true);
    try {
      await onSaveNow();
    } finally {
      setSavingNow(false);
    }
  };

  return (
    <div className="space-y-4">
      {pending && !isReadOnly && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/25 bg-warning-soft px-3 py-2 text-sm text-warning">
          <span className="flex items-start gap-2">
            {isSaving ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden /> : <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
            <span>
            {isSaving
              ? "Guardando la orden…"
              : "Hay cambios sin guardar. El anticipo y la propuesta de ingreso se calculan con la orden guardada."}
            </span>
          </span>
          {!isSaving && (
            <Button type="button" size="sm" variant="outline" onClick={() => void saveNow()} disabled={savingNow}>
              {savingNow ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}
              Guardar cambios
            </Button>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <DepositSection {...props} pending={pending} />
        <PaintSection {...props} />
        <PartsSection {...props} />
      </div>
      <IntakeSection {...props} pending={pending} />
    </div>
  );
}

function Section({ icon: Icon, title, children }: { icon: React.ElementType; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-md border p-3 sm:p-4" aria-label={title}>
      <h4 className="flex items-center gap-1.5 text-sm font-semibold">
        <Icon className="h-4 w-4 text-muted-foreground" aria-hidden /> {title}
      </h4>
      {children}
    </section>
  );
}

function MoneyRow({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-2 text-sm">
      <span className={strong ? "font-semibold" : "text-muted-foreground"}>{label}</span>
      <span className={strong ? "font-bold tabular-nums text-foreground" : "font-medium tabular-nums"}>{formatCurrency(value)}</span>
    </div>
  );
}

// ── Anticipo ──────────────────────────────────────────────────────────────────

function DepositSection({
  record,
  isReadOnly,
  canCharge,
  pending,
  onRegisterDeposit,
  onShowReceipt,
}: PreIntakeCardProps & { pending: boolean }) {
  const [open, setOpen] = useState(false);
  const total = toNumber(record.totalCost);
  const paid = hasDeposit(record);
  const isValuation = record.status === "Agendado" && !paid && appointmentKindOf(record) === "valuation";

  if (paid) {
    const deposit = depositPaid(record);
    const balance = balanceDue(record);
    const method = depositPaymentsOf(record.payments)[0]?.method;
    return (
      <Section icon={Wallet} title="Anticipo">
        <div className="space-y-1">
          <MoneyRow label="Anticipo pagado" value={deposit} strong />
          <p className="text-xs text-muted-foreground">
            {[typeof method === "string" ? method : "", formatInstant(record.depositPaidAt)].filter(Boolean).join(" · ")}
          </p>
          <MoneyRow label="Total de la orden" value={total} />
          <MoneyRow label="Saldo al entregar" value={balance} strong />
          {balance < 0 && (
            <p className="flex items-start gap-1 text-xs font-medium text-warning">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
              El anticipo es mayor que el total: corrige las piezas antes de entregar.
            </p>
          )}
          {record.valuationDateTime && (
            <p className="text-xs text-muted-foreground">Valoración: {formatInstant(record.valuationDateTime)}</p>
          )}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onShowReceipt}>
          <Receipt className="mr-2 h-4 w-4" aria-hidden /> Ver recibo
        </Button>
      </Section>
    );
  }

  const amount = depositAmountFor(total);
  const noTotal = !(total > 0);
  return (
    <Section icon={Wallet} title="Anticipo">
      <div className="space-y-1">
        <MoneyRow label="Total guardado" value={total} />
        <MoneyRow label="Anticipo (50 %)" value={amount} strong />
        {isValuation && record.appointmentDateTime && (
          <p className="text-xs text-muted-foreground">
            Cita de valoración: {formatInstant(record.appointmentDateTime)}
            {record.appointmentStatus ? ` · ${record.appointmentStatus}` : ""}
          </p>
        )}
      </div>
      {noTotal && <p className="text-xs text-muted-foreground">Agrega las piezas con su precio y guarda la orden para calcular el anticipo.</p>}
      {!isReadOnly &&
        (canCharge ? (
          <Button type="button" onClick={() => setOpen(true)} disabled={pending || noTotal}>
            Registrar anticipo
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">Tu rol no puede cobrar anticipos.</p>
        ))}
      {canCharge && !isReadOnly && (
        <DepositDialog open={open} onOpenChange={setOpen} total={total} amount={amount} onConfirm={onRegisterDeposit} />
      )}
    </Section>
  );
}

// ── Pintura ───────────────────────────────────────────────────────────────────

function PaintSection({ record, isReadOnly, canManage, onPaintChange }: PreIntakeCardProps) {
  const paint = paintOf(record);
  const paid = hasDeposit(record);
  const canUndo = record.status === "Autorizado";
  const editable = canManage && !isReadOnly;
  const [busy, setBusy] = useState<"ordered" | "received" | null>(null);

  const change = async (key: "ordered" | "received", value: boolean) => {
    if (busy) return;
    setBusy(key);
    try {
      await onPaintChange({ [key]: value });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section icon={Paintbrush} title="Pintura">
      <PaintColorField key={paint.colorCode ?? ""} saved={paint.colorCode ?? ""} editable={editable} onSave={(colorCode) => onPaintChange({ colorCode })} />

      <div className="space-y-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {paint.orderedAt ? (
            <span>
              <span className="font-medium">Pedida</span> <span className="text-muted-foreground">el {formatInstant(paint.orderedAt)}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">Sin pedir</span>
          )}
          {editable && !paint.orderedAt && (
            <ConfirmDialog
              triggerButton={
                <Button type="button" size="sm" variant="outline" disabled={!paid || busy !== null}>
                  Marcar pintura pedida
                </Button>
              }
              title="¿Marcar la pintura como pedida?"
              description="Desde que se pide la pintura, si el cliente cancela, el anticipo ya no se devuelve."
              confirmText="Marcar pedida"
              cancelText="Volver"
              variant="default"
              onConfirm={() => change("ordered", true)}
            />
          )}
          {editable && paint.orderedAt && !paint.receivedAt && canUndo && (
            <Button type="button" size="sm" variant="ghost" onClick={() => void change("ordered", false)} disabled={busy !== null}>
              {busy === "ordered" && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              Deshacer
            </Button>
          )}
        </div>
        {editable && !paint.orderedAt && !paid && (
          <p className="text-xs text-muted-foreground">Registra el anticipo antes de pedir la pintura.</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          {paint.receivedAt ? (
            <span>
              <span className="font-medium">Recibida</span> <span className="text-muted-foreground">el {formatInstant(paint.receivedAt)}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">Sin recibir</span>
          )}
          {editable && paint.orderedAt && !paint.receivedAt && (
            <Button type="button" size="sm" variant="outline" onClick={() => void change("received", true)} disabled={busy !== null}>
              {busy === "received" && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              Marcar pintura recibida
            </Button>
          )}
          {editable && paint.receivedAt && canUndo && (
            <Button type="button" size="sm" variant="ghost" onClick={() => void change("received", false)} disabled={busy !== null}>
              {busy === "received" && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              Deshacer
            </Button>
          )}
        </div>
      </div>
    </Section>
  );
}

/** Se vuelve a montar cuando cambia el color guardado: lo escrito arranca siempre de lo que hay en Firestore. */
function PaintColorField({ saved, editable, onSave }: { saved: string; editable: boolean; onSave: (colorCode: string) => Promise<boolean> }) {
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  const changed = value.trim() !== saved;

  const save = async () => {
    if (!changed || busy) return;
    setBusy(true);
    try {
      await onSave(value.trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1">
      <Label htmlFor="paint-color-code">Código de color</Label>
      <div className="flex gap-2">
        <Input
          id="paint-color-code"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            }
          }}
          placeholder="Ej. NH-731P Negro cristal"
          maxLength={60}
          disabled={!editable || busy}
          autoComplete="off"
        />
        {editable && (
          <Button type="button" variant="outline" className="shrink-0" onClick={() => void save()} disabled={!changed || busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            Guardar
          </Button>
        )}
      </div>
    </div>
  );
}

// ── Piezas de reemplazo ───────────────────────────────────────────────────────

function PartsSection({ isReadOnly, canManage }: PreIntakeCardProps) {
  const { control, setValue } = useFormContext<ServiceFormValues>();
  const items = useWatch({ control, name: "serviceItems" });
  const parts = (items ?? []).flatMap((item, index) => (isReplacementItem(item) ? [{ item, index }] : []));
  const editable = canManage && !isReadOnly;

  return (
    <Section icon={Package} title="Piezas de reemplazo">
      {parts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Esta orden no lleva piezas de reemplazo.</p>
      ) : (
        <ul className="space-y-2">
          {parts.map(({ item, index }) => {
            const id = `supply-status-${index}`;
            const name = (typeof item.itemName === "string" && item.itemName.trim()) || getBodyPanel(item.panel)?.label || `Pieza #${index + 1}`;
            return (
              <li key={item.id ?? index} className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor={id} className="min-w-0 truncate font-normal">
                  {name}
                </Label>
                <Select
                  value={supplyStatusOf(item)}
                  onValueChange={(v) => setValue(`serviceItems.${index}.supplyStatus`, v as SupplyStatus, { shouldDirty: true })}
                  disabled={!editable}
                >
                  <SelectTrigger id={id} className="h-9 w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SUPPLY_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {SUPPLY_STATUS_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </li>
            );
          })}
        </ul>
      )}
      {parts.length > 0 && <p className="text-xs text-muted-foreground">El estado de cada pieza se guarda con la orden.</p>}
    </Section>
  );
}

// ── Ingreso ───────────────────────────────────────────────────────────────────

function IntakeSection({
  record,
  isReadOnly,
  canManage,
  pending,
  onProposeIntake,
  onWithdrawIntake,
}: PreIntakeCardProps & { pending: boolean }) {
  const { config } = useWorkshopConfig();
  const [open, setOpen] = useState(false);
  const [withdrawFrom, setWithdrawFrom] = useState<ServiceRecord | null>(null);
  const editable = canManage && !isReadOnly;
  const proposed = record.status === "Agendado" && hasDeposit(record);

  if (proposed) {
    const confirmed = record.appointmentStatus === "Confirmada";
    return (
      <Section icon={CalendarCheck} title="Ingreso al taller">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">
            Ingreso propuesto para el <strong>{formatInstant(record.appointmentDateTime, "EEEE d 'de' MMMM 'a las' HH:mm")}</strong>
          </p>
          <Badge variant={confirmed ? "success" : "waiting"}>{confirmed ? "Confirmada por el cliente" : "Sin confirmar"}</Badge>
        </div>
        {editable && (
          <ConfirmDialog
            open={withdrawFrom !== null}
            onOpenChange={(next) => setWithdrawFrom(next ? record : null)}
            triggerButton={
              <Button type="button" size="sm" variant="outline">
                Retirar propuesta de ingreso
              </Button>
            }
            title="¿Retirar la propuesta de ingreso?"
            description="La orden vuelve a «Autorizado» y la cita se quita de la agenda y del portal del cliente. Después puedes proponer otra fecha."
            confirmText="Retirar propuesta"
            cancelText="Volver"
            onConfirm={() => onWithdrawIntake(withdrawFrom ?? record)}
          />
        )}
      </Section>
    );
  }

  const ready = canProposeIntake(record);
  const blockers = ready ? [] : intakeBlockers(record);
  return (
    <Section icon={CalendarCheck} title="Ingreso al taller">
      <p className="text-sm text-muted-foreground">
        El taller propone la fecha de ingreso cuando la pintura y todas las piezas de reemplazo están en el taller; el cliente la
        confirma en su portal.
      </p>
      {!ready && (
        <div className="text-sm">
          <p className="font-medium">Para proponer el ingreso falta:</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      {ready && pending && (
        <p className="flex items-start gap-1.5 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Guarda los cambios de la orden antes de proponer el ingreso.
        </p>
      )}
      {editable && (
        <Button type="button" onClick={() => setOpen(true)} disabled={!ready || pending}>
          Proponer ingreso
        </Button>
      )}
      {editable && (
        <ProposeIntakeDialog open={open} onOpenChange={setOpen} closedDates={config.closedDates} onConfirm={onProposeIntake} />
      )}
    </Section>
  );
}
