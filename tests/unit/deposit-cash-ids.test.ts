// Corte 17: Caja rotula el anticipo por su id fijo de caja. Si service.service cambia ese id, el rótulo se pierde sin
// que tsc lo note; esta prueba ata los dos lados.
import { describe, expect, it, vi } from 'vitest';
import { cashSourceLabel, isDepositCashTx, isDepositExcessCashTx, isDepositRefundCashTx } from '@/lib/finance-reports';
import { buildReversalData, reversalDocId } from '@/lib/finance-reversal';

vi.mock('@/lib/firebaseClient', () => ({ db: {}, auth: null, storage: null }));

describe('ids de caja del anticipo (service.service) ↔ rótulos de Caja (finance-reports)', () => {
  it('el cobro del anticipo, su comisión y su devolución se reconocen por los ids que escribe el servicio', async () => {
    const { serviceDepositCashId, serviceDepositExcessCashId, serviceDepositFeeCashId, servicePaymentCashId } = await import('@/lib/services/service.service');
    const deposit = { id: serviceDepositCashId('orden-1'), type: 'Entrada', amount: 1000, origin: 'service', relatedType: 'Servicio', concept: 'Anticipo' };
    const excess = { id: serviceDepositExcessCashId('orden-1'), type: 'Salida', amount: 250, origin: 'service', relatedType: 'Servicio', concept: 'Devolución de excedente' };
    const fee = { id: serviceDepositFeeCashId('orden-1'), type: 'Salida', amount: 40.6, origin: 'card_fee', relatedType: 'Servicio', concept: 'Comisión' };
    const payment = { id: servicePaymentCashId('orden-1', 0), type: 'Entrada', amount: 1000, origin: 'service', relatedType: 'Servicio', concept: 'Pago' };
    const refund = { ...buildReversalData(deposit, { reason: 'Se retiró', actor: { id: 'a', name: 'A' } }), id: reversalDocId(deposit.id) };

    expect(isDepositCashTx(deposit)).toBe(true);
    expect(cashSourceLabel(deposit)).toBe('Anticipo de orden');
    expect(isDepositExcessCashTx(excess)).toBe(true);
    expect(cashSourceLabel(excess)).toBe('Devolución de excedente');
    expect(isDepositCashTx(fee)).toBe(false);
    expect(isDepositCashTx(payment)).toBe(false);
    expect(isDepositRefundCashTx(refund)).toBe(true);
    expect(cashSourceLabel(refund)).toBe('Devolución de anticipo');
  });

  it('el cobro final de una orden (__pay_<i>) conserva el folio de pago en caja y no lo pone en la comisión', async () => {
    const { buildServicePaymentCashWrites, servicePaymentCashId, serviceFeeCashId } = await import('@/lib/services/service.service');
    const writes = buildServicePaymentCashWrites('orden-9', [
      { method: 'Tarjeta', amount: 2500, folio: '  AUTH-9912  ' },
      { method: 'Efectivo', amount: 500 },
    ]);
    expect(writes).toEqual([
      { id: servicePaymentCashId('orden-9', 0), type: 'Entrada', amount: 2500, method: 'Tarjeta', folio: 'AUTH-9912', fee: false },
      expect.objectContaining({ id: serviceFeeCashId('orden-9', 0), type: 'Salida', method: 'Tarjeta', fee: true }),
      { id: servicePaymentCashId('orden-9', 1), type: 'Entrada', amount: 500, method: 'Efectivo', fee: false },
    ]);
    expect(writes[1]).not.toHaveProperty('folio');
    expect(writes[2]).not.toHaveProperty('folio');
  });
});
