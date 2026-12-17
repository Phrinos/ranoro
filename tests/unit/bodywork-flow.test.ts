// Corte 21: el camino de carrocería antes del ingreso (D8 reescrita, D30–D33). Lo transaccional (anticipo, cobro y
// cancelación contra caja) está en tests/emulator/service-deposit.test.ts.
import { describe, expect, it } from 'vitest';
import {
  APPOINTMENT_KIND_LABELS,
  BODYWORK_PHASE_LABELS,
  appointmentKindOf,
  balanceDue,
  balancePaymentsOf,
  bodyworkPhase,
  bodyworkTransitionError,
  canProposeIntake,
  depositAmountFor,
  depositCancellation,
  depositPaid,
  depositShown,
  hasDeposit,
  intakeBlockers,
  materialsReady,
  selectableStatuses,
} from '@/lib/bodywork-flow';
import { EDITABLE_STATUSES } from '@/lib/service-record';

type Loose = Record<string, unknown>;

const piece = (treatment: string, extra: Loose = {}) => ({ panel: 'hood', treatment, sellingPrice: 2000, ...extra });
const order = (extra: Loose = {}): Loose => ({
  serviceLine: 'bodywork',
  status: 'Cotizacion',
  totalCost: 4501,
  serviceItems: [piece('repair_paint'), piece('replacement', { sellingPrice: 2501 })],
  ...extra,
});
const deposited = (extra: Loose = {}): Loose =>
  order({
    status: 'Autorizado',
    payments: [{ kind: 'deposit', method: 'Efectivo', amount: 2250.5, requestId: 'r1' }],
    depositAmount: 2250.5,
    ...extra,
  });
const ready = (extra: Loose = {}): Loose =>
  deposited({
    paint: { colorCode: 'NH-731P', orderedAt: '2026-12-01T18:00:00.000Z', receivedAt: '2026-12-03T18:00:00.000Z' },
    serviceItems: [piece('repair_paint'), piece('replacement', { sellingPrice: 2501, supplyStatus: 'recibida' })],
    ...extra,
  });

describe('anticipo (D30): 50 % fijo con round2', () => {
  it('es la mitad del total, redondeada a centavos', () => {
    expect(depositAmountFor(4000)).toBe(2000);
    expect(depositAmountFor(4501)).toBe(2250.5);
    expect(depositAmountFor(1000.01)).toBe(500.01);
    expect(depositAmountFor(0)).toBe(0);
    expect(depositAmountFor(-50)).toBe(0);
    expect(depositAmountFor('no')).toBe(0);
  });

  it('lo pagado sale solo de los pagos con kind deposit; la copia pública (sin pagos) solo MUESTRA depositAmount', () => {
    expect(depositPaid(deposited())).toBe(2250.5);
    expect(depositPaid(order())).toBe(0);
    expect(hasDeposit(order())).toBe(false);
    expect(hasDeposit(deposited())).toBe(true);
    // Un depositAmount sin pago (escrito a mano en la orden) no abre puertas ni baja el saldo.
    const forged = order({ status: 'Autorizado', depositAmount: 4501 });
    expect(depositPaid(forged)).toBe(0);
    expect(hasDeposit(forged)).toBe(false);
    expect(balanceDue(forged)).toBe(4501);
    expect(bodyworkTransitionError(forged, 'En Taller')).toBeTruthy();
    expect(depositCancellation(forged)).toEqual({ deposit: 0, refund: false, retained: 0 });
    expect(depositShown({ depositAmount: 900 })).toBe(900);
    expect(depositShown(deposited())).toBe(2250.5);
  });

  it('el saldo al entregar es total − anticipo; no se recalcula si la cotización cambia', () => {
    expect(balanceDue(deposited())).toBe(2250.5);
    expect(balanceDue(deposited({ totalCost: 6501 }))).toBe(4250.5);
    expect(balanceDue(deposited({ totalCost: 2000 }))).toBe(-250.5);
  });

  it('los pagos del cobro final son los que no son anticipo, en su orden', () => {
    const payments = [{ kind: 'deposit', amount: 1 }, { method: 'Tarjeta', amount: 2 }, { method: 'Efectivo', amount: 3 }];
    expect(balancePaymentsOf(payments)).toEqual([{ method: 'Tarjeta', amount: 2 }, { method: 'Efectivo', amount: 3 }]);
  });
});

describe('máquina de estados de carrocería', () => {
  it('el anticipo abre Autorizado, y pasar a En Taller por el selector exige además pintura y piezas recibidas', () => {
    expect(bodyworkTransitionError(order(), 'Autorizado')).toMatch(/Registra el anticipo/);
    expect(bodyworkTransitionError(order(), 'En Taller')).toMatch(/Registra el anticipo antes/);
    expect(bodyworkTransitionError(order({ status: 'Agendado', appointmentKind: 'valuation' }), 'En Taller')).toMatch(/anticipo/);
    // Con anticipo pero sin pintura/piezas recibidas: exige «Registrar ingreso hoy» con motivo.
    expect(bodyworkTransitionError(deposited(), 'En Taller')).toMatch(/Falta recibir la pintura.*Registrar ingreso hoy/);
    expect(bodyworkTransitionError(ready(), 'En Taller')).toBeNull();
    expect(bodyworkTransitionError(ready({ status: 'Agendado', appointmentKind: 'intake' }), 'En Taller')).toBeNull();
  });

  it('sin anticipo la valoración va y viene; con anticipo ya no regresa a cotización', () => {
    expect(bodyworkTransitionError(order(), 'Agendado')).toBeNull();
    expect(bodyworkTransitionError(order({ status: 'Agendado' }), 'Cotizacion')).toBeNull();
    expect(bodyworkTransitionError(deposited(), 'Cotizacion')).toMatch(/cancela la orden/);
  });

  it('el ingreso se cita con «Proponer ingreso» y se quita con «Retirar propuesta», no con el selector', () => {
    expect(bodyworkTransitionError(ready(), 'Agendado')).toMatch(/Proponer ingreso/);
    expect(bodyworkTransitionError(ready({ status: 'Agendado', appointmentKind: 'intake' }), 'Autorizado')).toMatch(/Retirar propuesta/);
  });

  it('ya en el taller no regresa; quedarse en el mismo estado siempre se puede', () => {
    const inShop = ready({ status: 'En Taller' });
    for (const s of ['Cotizacion', 'Agendado', 'Autorizado']) expect(bodyworkTransitionError(inShop, s)).toMatch(/ya ingresó al taller/);
    expect(bodyworkTransitionError(inShop, 'En Taller')).toBeNull();
  });

  it('la mecánica sigue su flujo de antes y nunca ve «Autorizado»', () => {
    const mech = { serviceLine: 'mechanical', status: 'Cotizacion', totalCost: 500 };
    expect(bodyworkTransitionError(mech, 'En Taller')).toBeNull();
    expect(bodyworkTransitionError(mech, 'Agendado')).toBeNull();
    expect(bodyworkTransitionError({ status: 'En Taller' }, 'Cotizacion')).toBeNull();
    expect(bodyworkTransitionError(mech, 'Autorizado')).toMatch(/solo aplica a órdenes de carrocería/);
    expect(selectableStatuses(mech, EDITABLE_STATUSES)).toEqual(['Cotizacion', 'Agendado', 'En Taller']);
  });

  it('el selector ofrece solo los pasos permitidos', () => {
    expect(selectableStatuses(order(), EDITABLE_STATUSES)).toEqual(['Cotizacion', 'Agendado']);
    expect(selectableStatuses(deposited(), EDITABLE_STATUSES)).toEqual(['Autorizado']);
    expect(selectableStatuses(ready(), EDITABLE_STATUSES)).toEqual(['Autorizado', 'En Taller']);
    expect(selectableStatuses(ready({ status: 'Agendado', appointmentKind: 'intake' }), EDITABLE_STATUSES)).toEqual(['Agendado', 'En Taller']);
    expect(selectableStatuses(ready({ status: 'En Taller' }), EDITABLE_STATUSES)).toEqual(['En Taller']);
  });
});

describe('materiales y propuesta de ingreso (D32)', () => {
  it('sin pintura y piezas recibidas no se propone el ingreso, con el motivo en palabras', () => {
    const blockers = intakeBlockers(deposited());
    expect(blockers).toEqual(['Falta recibir la pintura.', 'Falta recibir 1 pieza de reemplazo.']);
    expect(canProposeIntake(deposited())).toBe(false);
    expect(canProposeIntake(deposited({ paint: { orderedAt: 'x', receivedAt: 'y' } }))).toBe(false);
    expect(canProposeIntake(ready())).toBe(true);
  });

  it('una pieza «pedida» todavía no cuenta; sin piezas de reemplazo basta la pintura', () => {
    const pedida = ready({ serviceItems: [piece('replacement', { supplyStatus: 'pedida' })] });
    expect(materialsReady(pedida)).toBe(false);
    const soloPintura = ready({ serviceItems: [piece('repair_paint')] });
    expect(materialsReady(soloPintura)).toBe(true);
    expect(intakeBlockers(ready({ serviceItems: [piece('replacement'), piece('replacement')] }))).toEqual(['Faltan recibir 2 piezas de reemplazo.']);
  });

  it('exige el anticipo y el estado Autorizado (no desde cotización ni con la propuesta ya hecha)', () => {
    expect(intakeBlockers(ready({ payments: [], depositAmount: 0 }))).toContain('Falta registrar el anticipo.');
    expect(canProposeIntake(ready({ status: 'Agendado', appointmentKind: 'intake' }))).toBe(false);
    expect(canProposeIntake(ready({ serviceLine: 'mechanical' }))).toBe(false);
  });
});

describe('fase visible y tipo de cita', () => {
  it('cada fase del camino tiene su rótulo', () => {
    expect(bodyworkPhase(order())).toBe('quote');
    expect(bodyworkPhase(order({ status: 'Agendado', appointmentKind: 'valuation' }))).toBe('valuation');
    // Sin anticipo no hay cita de ingreso: una cita sin tipo, o con un tipo que no cuadra, es la valoración.
    expect(bodyworkPhase(order({ status: 'Agendado' }))).toBe('valuation');
    expect(bodyworkPhase(order({ status: 'Agendado', appointmentKind: 'intake' }))).toBe('valuation');
    expect(bodyworkPhase(deposited())).toBe('authorized');
    expect(BODYWORK_PHASE_LABELS.authorized).toBe('Autorizada · preparando pintura y piezas');
    expect(bodyworkPhase(ready())).toBe('materials_ready');
    expect(bodyworkPhase(ready({ status: 'Agendado', appointmentKind: 'intake', appointmentStatus: 'Sin Confirmar' }))).toBe('intake_proposed');
    expect(bodyworkPhase(ready({ status: 'Agendado', appointmentKind: 'intake', appointmentStatus: 'Confirmada' }))).toBe('intake_confirmed');
    expect(bodyworkPhase(ready({ status: 'En Taller' }))).toBe('in_shop');
    expect(bodyworkPhase(ready({ status: 'Entregado' }))).toBe('delivered');
    expect(bodyworkPhase(ready({ status: 'Cancelado' }))).toBe('cancelled');
    expect(bodyworkPhase({ status: 'Agendado' })).toBeNull();
  });

  it('una cita sin tipo (vieja, de la agenda o de mecánica) se lee como ingreso; en carrocería sin anticipo, como valoración', () => {
    expect(appointmentKindOf({})).toBe('intake');
    expect(appointmentKindOf({ appointmentKind: 'otra' })).toBe('intake');
    expect(appointmentKindOf({ appointmentKind: 'valuation' })).toBe('valuation');
    expect(appointmentKindOf({ serviceLine: 'mechanical', status: 'Agendado' })).toBe('intake');
    expect(appointmentKindOf(order({ status: 'Agendado' }))).toBe('valuation');
    expect(appointmentKindOf(deposited({ status: 'Agendado' }))).toBe('intake');
    expect(appointmentKindOf(deposited({ status: 'Agendado', appointmentKind: 'valuation' }))).toBe('valuation');
    expect(APPOINTMENT_KIND_LABELS).toEqual({ valuation: 'Valoración', intake: 'Ingreso' });
  });
});

describe('cancelación con anticipo (D31)', () => {
  it('sin pintura pedida el anticipo se devuelve completo', () => {
    expect(depositCancellation(deposited())).toEqual({ deposit: 2250.5, refund: true, retained: 0 });
  });

  it('con la pintura pedida (antes de entregar) no se devuelve: queda retenido', () => {
    const ordered = deposited({ paint: { orderedAt: '2026-12-01T18:00:00.000Z' } });
    expect(depositCancellation(ordered)).toEqual({ deposit: 2250.5, refund: false, retained: 2250.5 });
  });

  it('al cancelar una orden ya Entregada (aun con pintura pedida) se anula toda la venta y se devuelve el anticipo', () => {
    const delivered = ready({ status: 'Entregado' });
    expect(depositCancellation(delivered)).toEqual({ deposit: 2250.5, refund: true, retained: 0 });
    const cancelledFromDelivered = ready({ status: 'Cancelado', previousStatus: 'Entregado' });
    expect(depositCancellation(cancelledFromDelivered)).toEqual({ deposit: 2250.5, refund: true, retained: 0 });
  });

  it('sin anticipo no hay nada que devolver ni retener', () => {
    expect(depositCancellation(order())).toEqual({ deposit: 0, refund: false, retained: 0 });
    expect(depositCancellation(null)).toEqual({ deposit: 0, refund: false, retained: 0 });
  });
});
