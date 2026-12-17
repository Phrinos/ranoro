// src/lib/bodywork-flow.ts
// El camino de una orden de carrocería antes del ingreso (D8 reescrita, D30–D33; Corte 21):
//   Cotizacion → Agendado (valoración, opcional) → Autorizado (anticipo pagado; se piden pintura y piezas)
//   → Agendado (ingreso: lo propone el taller, lo confirma el cliente) → En Taller (arrancan los 7 días hábiles)
//   → Entregado.
// Puro (sin Firebase): lo usan saveService y las acciones de servicio en el cliente, las acciones del portal en el
// servidor, las pantallas y las pruebas. La mecánica (con el flag encendido) sigue su flujo de antes: nada de aquí la
// toca.
import { serviceLineOf } from './bodywork';
import { DEPOSIT } from './constants/business';
import { round2, toNumber } from './money';

/** D30: el anticipo es un porcentaje fijo del total de la orden (fuente: business.ts); el asesor no lo cambia. */
export const DEPOSIT_RATE = DEPOSIT.percent / 100;

/** Cómo se cobra el anticipo: dinero que entra a caja ese día (sin crédito ni plazos). */
export const DEPOSIT_PAYMENT_METHODS = ['Efectivo', 'Tarjeta', 'Transferencia'] as const;
export type DepositPaymentMethod = (typeof DEPOSIT_PAYMENT_METHODS)[number];

export const isDepositPaymentMethod = (v: unknown): v is DepositPaymentMethod =>
  (DEPOSIT_PAYMENT_METHODS as readonly unknown[]).includes(v);

/** La cita de la orden: se borran juntos al regresar a Autorizado (propuesta retirada o rechazada) o al cobrar el anticipo. */
export const APPOINTMENT_FIELDS = ['appointmentDateTime', 'appointmentStatus', 'appointmentKind'] as const;

export type AppointmentKind = 'valuation' | 'intake';
export const APPOINTMENT_KINDS = ['valuation', 'intake'] as const satisfies readonly AppointmentKind[];
export const APPOINTMENT_KIND_LABELS: Record<AppointmentKind, string> = {
  valuation: 'Valoración',
  intake: 'Ingreso',
};

/** Pieza de reemplazo (partida sin promoción, D7): de pedirla a tenerla en el taller. */
export type SupplyStatus = 'pendiente' | 'pedida' | 'recibida';
export const SUPPLY_STATUSES = ['pendiente', 'pedida', 'recibida'] as const satisfies readonly SupplyStatus[];
export const SUPPLY_STATUS_LABELS: Record<SupplyStatus, string> = {
  pendiente: 'Pendiente',
  pedida: 'Pedida',
  recibida: 'Recibida',
};

/** Partidas que necesitan una pieza nueva: las de tratamiento «Reemplazo de pieza». */
export const REPLACEMENT_TREATMENT = 'replacement';

/** La pintura de la orden: el color que se revisó en la valoración y cuándo se pidió y llegó (ISO). */
export interface PaintSupply {
  colorCode?: string | null;
  orderedAt?: string | null;
  receivedAt?: string | null;
}

type Loose = Record<string, unknown>;

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);

export const isBodyworkOrder = (record: Loose | null | undefined): boolean => serviceLineOf(record) === 'bodywork';

export function isAppointmentKind(v: unknown): v is AppointmentKind {
  return v === 'valuation' || v === 'intake';
}

/**
 * D33 / Corte 21: una cita sin tipo (las de antes de este corte, las de la agenda y toda la mecánica) se lee como de
 * ingreso, salvo la de una orden de carrocería sin anticipo: antes del anticipo solo existe la cita de valoración.
 */
export function appointmentKindOf(record: Loose | null | undefined): AppointmentKind {
  if (isAppointmentKind(record?.appointmentKind)) return record.appointmentKind;
  return isBodyworkOrder(record) && !(depositShown(record) > 0) ? 'valuation' : 'intake';
}

export function isSupplyStatus(v: unknown): v is SupplyStatus {
  return v === 'pendiente' || v === 'pedida' || v === 'recibida';
}

// ── Anticipo (D30) ────────────────────────────────────────────────────────────

/** 50 % del total, redondeado a centavos. */
export function depositAmountFor(total: unknown): number {
  return round2(Math.max(0, toNumber(total)) * DEPOSIT_RATE);
}

export const isDepositPayment = (p: unknown): boolean => isRecord(p) && p.kind === 'deposit';

/** Los pagos de la orden que son anticipo. */
export function depositPaymentsOf(payments: unknown): Loose[] {
  return Array.isArray(payments) ? (payments.filter(isDepositPayment) as Loose[]) : [];
}

/** Los pagos del cobro final (todo lo que no es anticipo), en su orden: sus ids de caja son `__pay_<i>`. */
export function balancePaymentsOf(payments: unknown): Loose[] {
  return Array.isArray(payments) ? (payments.filter((p) => isRecord(p) && !isDepositPayment(p)) as Loose[]) : [];
}

/**
 * Lo que el cliente ya dejó de anticipo: solo los pagos `kind: 'deposit'` (cada uno con su movimiento de caja). El
 * dinero y las puertas del ciclo se deciden con esto; `depositAmount` suelto no cuenta (lo escribe cualquiera con
 * acceso a la orden).
 */
export function depositPaid(record: Loose | null | undefined): number {
  return round2(depositPaymentsOf(record?.payments).reduce((s, p) => s + toNumber(p.amount), 0));
}

export const hasDeposit = (record: Loose | null | undefined): boolean => depositPaid(record) > 0;

/**
 * El anticipo que se MUESTRA: el de los pagos, o `depositAmount` en la copia pública (que no lleva pagos). Solo para
 * pantallas e impresos; nunca para cobrar, devolver ni abrir una puerta del ciclo.
 */
export function depositShown(record: Loose | null | undefined): number {
  const paid = depositPaid(record);
  return paid > 0 ? paid : round2(Math.max(0, toNumber(record?.depositAmount)));
}

/** Lo que falta por cobrar al entregar: total − anticipo (D30). Negativo si la orden bajó de precio tras el anticipo. */
export function balanceDue(record: Loose | null | undefined): number {
  return round2(toNumber(record?.totalCost) - depositPaid(record));
}

// ── Materiales ────────────────────────────────────────────────────────────────

export function paintOf(record: Loose | null | undefined): PaintSupply {
  const raw = isRecord(record?.paint) ? record.paint : {};
  return {
    colorCode: text(raw.colorCode) || null,
    orderedAt: text(raw.orderedAt) || null,
    receivedAt: text(raw.receivedAt) || null,
  };
}

/** D31: ¿ya se mandó hacer la pintura? Decide si el anticipo se devuelve al cancelar. */
export const paintOrderedAt = (record: Loose | null | undefined): string | null => paintOf(record).orderedAt ?? null;

export const paintReceived = (record: Loose | null | undefined): boolean => !!paintOf(record).receivedAt;

const itemsOf = (record: Loose | null | undefined): Loose[] =>
  Array.isArray(record?.serviceItems) ? (record.serviceItems.filter(isRecord) as Loose[]) : [];

export const isReplacementItem = (item: Loose | null | undefined): boolean => item?.treatment === REPLACEMENT_TREATMENT;

/** Estado de suministro de una partida de reemplazo; sin dato, pendiente. */
export const supplyStatusOf = (item: Loose | null | undefined): SupplyStatus =>
  isSupplyStatus(item?.supplyStatus) ? item.supplyStatus : 'pendiente';

export function replacementItems(record: Loose | null | undefined): Loose[] {
  return itemsOf(record).filter(isReplacementItem);
}

export const partsReady = (record: Loose | null | undefined): boolean =>
  replacementItems(record).every((item) => supplyStatusOf(item) === 'recibida');

export const materialsReady = (record: Loose | null | undefined): boolean => paintReceived(record) && partsReady(record);

/** Mínimo de caracteres del motivo al ingresar un vehículo por excepción sin pintura o piezas recibidas. */
export const MIN_INTAKE_OVERRIDE_REASON = 5;

/** Materiales pendientes antes del ingreso (pintura y/o piezas de reemplazo); vacío si ya llegó todo. */
export function missingMaterialsBlockers(record: Loose | null | undefined): string[] {
  const out: string[] = [];
  if (!paintReceived(record)) out.push('Falta recibir la pintura.');
  const pending = replacementItems(record).filter((item) => supplyStatusOf(item) !== 'recibida').length;
  if (pending > 0) out.push(pending === 1 ? 'Falta recibir 1 pieza de reemplazo.' : `Faltan recibir ${pending} piezas de reemplazo.`);
  return out;
}

/** Lo que falta para poder proponer el ingreso (D32), en palabras para el asesor; vacío si ya se puede. */
export function intakeBlockers(record: Loose | null | undefined): string[] {
  const out: string[] = [];
  if (!isBodyworkOrder(record)) return ['El ingreso con anticipo solo aplica a órdenes de carrocería.'];
  if (record?.status !== 'Autorizado') out.push('La orden debe estar en Autorizado (anticipo registrado y sin cita de ingreso).');
  if (!hasDeposit(record)) out.push('Falta registrar el anticipo.');
  out.push(...missingMaterialsBlockers(record));
  return out;
}

export const canProposeIntake = (record: Loose | null | undefined): boolean => intakeBlockers(record).length === 0;

// ── Fase visible (lista, editor y portal) ─────────────────────────────────────

export type BodyworkPhase =
  | 'quote'
  | 'valuation'
  | 'authorized'
  | 'materials_ready'
  | 'intake_proposed'
  | 'intake_confirmed'
  | 'in_shop'
  | 'delivered'
  | 'cancelled';

export const BODYWORK_PHASE_LABELS: Record<BodyworkPhase, string> = {
  quote: 'Cotización',
  valuation: 'Cita de valoración',
  authorized: 'Autorizada · preparando pintura y piezas',
  materials_ready: 'Pintura y piezas listas',
  intake_proposed: 'Ingreso propuesto',
  intake_confirmed: 'Ingreso confirmado',
  in_shop: 'En taller',
  delivered: 'Entregada',
  cancelled: 'Cancelada',
};

/** La fase del camino de una orden de carrocería; null en mecánica. */
export function bodyworkPhase(record: Loose | null | undefined): BodyworkPhase | null {
  if (!isBodyworkOrder(record)) return null;
  switch (record?.status) {
    case 'Entregado':
      return 'delivered';
    case 'Cancelado':
      return 'cancelled';
    case 'En Taller':
      return 'in_shop';
    case 'Autorizado':
      return materialsReady(record) ? 'materials_ready' : 'authorized';
    case 'Agendado':
      if (!(depositShown(record) > 0)) return 'valuation';
      return record?.appointmentStatus === 'Confirmada' ? 'intake_confirmed' : 'intake_proposed';
    default:
      return 'quote';
  }
}

// ── Transiciones de estado ────────────────────────────────────────────────────

/**
 * ¿Puede el guardado del editor llevar la orden (tal como está en Firestore) a `next`? Devuelve el aviso para el
 * usuario, o null si se puede. Solo los estados que se eligen en el editor; Entregado y Cancelado tienen su propia
 * puerta (protectFinalState). El anticipo, la propuesta de ingreso y su rechazo tienen acciones propias
 * (registerServiceDeposit, proposeIntake, withdrawIntakeProposal y el portal): el selector no los suple.
 */
export function bodyworkTransitionError(record: Loose | null | undefined, next: unknown): string | null {
  const current = record?.status;
  if (next === current) return null;
  if (!isBodyworkOrder(record)) {
    return next === 'Autorizado' ? '«Autorizado» solo aplica a órdenes de carrocería.' : null;
  }
  const deposit = hasDeposit(record);
  if (current === 'En Taller' && next !== 'En Taller') {
    return 'La orden ya ingresó al taller: no regresa a un estado anterior. Si la fecha cambia, muévela con motivo.';
  }
  switch (next) {
    case 'Cotizacion':
      return deposit ? 'La orden ya tiene anticipo: no regresa a cotización. Si el cliente se retira, cancela la orden.' : null;
    case 'Agendado':
      return deposit ? 'Para citar el ingreso usa «Proponer ingreso»: exige la pintura y las piezas recibidas.' : null;
    case 'Autorizado':
      if (!deposit) return 'Registra el anticipo: eso pasa la orden a Autorizado.';
      return current === 'Agendado' ? 'Para quitar la cita de ingreso usa «Retirar propuesta de ingreso».' : null;
    case 'En Taller': {
      if (!deposit) return 'Registra el anticipo antes de pasar la orden a En Taller.';
      const missing = missingMaterialsBlockers(record);
      if (missing.length > 0) {
        return `${missing.join(' ')} Para ingresar sin materiales listos usa «Registrar ingreso hoy» con motivo.`;
      }
      return null;
    }
    default:
      return null;
  }
}

/** Estados que el selector del editor ofrece para la orden tal como está guardada. */
export function selectableStatuses<S extends string>(record: Loose | null | undefined, statuses: readonly S[]): S[] {
  return statuses.filter((s) => s === record?.status || bodyworkTransitionError(record, s) === null);
}

// ── Cancelación con anticipo (D31) ────────────────────────────────────────────

export interface DepositCancellation {
  /** Anticipo cobrado. */
  deposit: number;
  /** Sin pintura pedida: el anticipo se devuelve con contra-asiento. */
  refund: boolean;
  /** Con pintura pedida: el anticipo no se devuelve y cuenta como ingreso del taller el día de la cancelación. */
  retained: number;
}

export function depositCancellation(record: Loose | null | undefined): DepositCancellation {
  const deposit = depositPaid(record);
  if (!(deposit > 0)) return { deposit: 0, refund: false, retained: 0 };
  // Cancelar una orden ya entregada anula la venta completa (incluye el anticipo), aunque la pintura se haya pedido.
  if (record?.status === 'Entregado' || record?.previousStatus === 'Entregado') {
    return { deposit, refund: true, retained: 0 };
  }
  return paintOrderedAt(record) ? { deposit, refund: false, retained: deposit } : { deposit, refund: true, retained: 0 };
}
