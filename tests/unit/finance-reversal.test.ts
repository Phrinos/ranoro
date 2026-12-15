import { describe, expect, it } from 'vitest';
import { buildReversalData, CashError, reversalDocId } from '@/lib/finance-reversal';

const actor = { id: 'u1', name: 'Alberto' };
const ctx = { reason: 'Se capturó dos veces', actor, date: '2026-12-15T18:00:00.000Z' };

const entradaManual = { id: 'tx1', type: 'Entrada', amount: 500, paymentMethod: 'Tarjeta', concept: 'Anticipo', relatedType: 'Manual' };

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof CashError ? e.code : `otro:${String(e)}`;
  }
  return undefined;
}

describe('buildReversalData', () => {
  it('una Entrada se revierte con una Salida del mismo importe y método, ligada al original', () => {
    const r = buildReversalData(entradaManual, ctx);
    expect(r).toMatchObject({
      type: 'Salida',
      amount: 500,
      paymentMethod: 'Tarjeta',
      reversalOf: 'tx1',
      origin: 'manual',
      reason: 'Se capturó dos veces',
      concept: 'Reversa: Anticipo',
      userId: 'u1',
      userName: 'Alberto',
      date: '2026-12-15T18:00:00.000Z',
    });
  });

  it('una Salida se revierte con una Entrada', () => {
    const r = buildReversalData({ id: 'tx2', type: 'Salida', amount: 150, paymentMethod: 'Efectivo', concept: 'Gasto' }, ctx);
    expect(r.type).toBe('Entrada');
    expect(r.amount).toBe(150);
  });

  it('conserva el origin y el vínculo al documento (así resta de la línea correcta)', () => {
    const r = buildReversalData(
      { id: 'tx3', type: 'Entrada', amount: 580, paymentMethod: 'Efectivo', relatedType: 'Servicio', relatedId: 'svc9', concept: 'Pago de servicio #1' },
      ctx,
    );
    expect(r.origin).toBe('service');
    expect(r.relatedType).toBe('Servicio');
    expect(r.relatedId).toBe('svc9');
  });

  it('la comisión (Salida de Servicio) conserva origin card_fee', () => {
    const r = buildReversalData({ id: 'tx4', type: 'Salida', amount: 23.55, paymentMethod: 'Tarjeta', relatedType: 'Servicio', relatedId: 's' }, ctx);
    expect(r.origin).toBe('card_fee');
    expect(r.type).toBe('Entrada');
  });

  it('usa valores por omisión cuando faltan método, concepto, relación y fecha', () => {
    const r = buildReversalData({ id: 'tx5', type: 'Entrada', amount: 10 }, { reason: 'x', actor });
    expect(r.paymentMethod).toBe('Efectivo');
    expect(r.concept).toBe('Reversa: movimiento de caja');
    expect(r.relatedType).toBe('Manual');
    expect(r.relatedId).toBeNull();
    expect(Number.isNaN(Date.parse(r.date))).toBe(false);
  });

  it('acepta `method` como respaldo de `paymentMethod`', () => {
    expect(buildReversalData({ id: 'a', type: 'Entrada', amount: 10, method: 'Transferencia' }, ctx).paymentMethod).toBe('Transferencia');
  });

  it('el motivo es obligatorio (vacío o solo espacios)', () => {
    expect(codeOf(() => buildReversalData(entradaManual, { ...ctx, reason: '' }))).toBe('INVALID');
    expect(codeOf(() => buildReversalData(entradaManual, { ...ctx, reason: '   ' }))).toBe('INVALID');
  });

  it('el motivo se recorta', () => {
    expect(buildReversalData(entradaManual, { ...ctx, reason: '  error  ' }).reason).toBe('error');
  });

  it('exige sesión', () => {
    expect(codeOf(() => buildReversalData(entradaManual, { ...ctx, actor: { id: '', name: '' } }))).toBe('NO_ACTOR');
  });

  it('no revierte una reversa', () => {
    expect(codeOf(() => buildReversalData({ ...entradaManual, id: 'tx1__rev', reversalOf: 'tx1' }, ctx))).toBe('NOT_REVERSIBLE');
  });

  it.each([['Flotilla'], ['GastoVehiculo']])('no revierte flotilla histórica (%s)', (relatedType) => {
    expect(codeOf(() => buildReversalData({ id: 'f', type: 'Entrada', amount: 100, relatedType }, ctx))).toBe('NOT_REVERSIBLE');
  });

  it('no revierte un movimiento sin importe', () => {
    expect(codeOf(() => buildReversalData({ id: 'z', type: 'Entrada', amount: 0 }, ctx))).toBe('NOT_REVERSIBLE');
  });

  it('un monto negativo se revierte por su valor absoluto', () => {
    expect(buildReversalData({ id: 'n', type: 'Salida', amount: -40 }, ctx).amount).toBe(40);
  });
});

describe('reversalDocId', () => {
  it('es determinista: un reintento escribe el mismo documento y no lo duplica', () => {
    expect(reversalDocId('tx1')).toBe('tx1__rev');
    expect(reversalDocId('tx1')).toBe(reversalDocId('tx1'));
    expect(reversalDocId('tx1')).not.toBe(reversalDocId('tx2'));
  });
});
