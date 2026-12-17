import { describe, expect, it } from 'vitest';
import { PAYMENT_METHODS, SERVICE_PAYMENT_METHODS } from '@/types';
import { isOfferedPaymentMethod } from '@/lib/finance-metrics';
import { posFormSchema } from '@/schemas/pos-form-schema';
import { paymentDetailsSchema } from '@/schemas/payment-details-form-schema';

const LARGOS = ['Tarjeta 9 MSI', 'Tarjeta 12 MSI', 'Tarjeta 18 MSI', 'Tarjeta 24 MSI'] as const;
const MENSAJE = 'Elige un método de pago válido (a meses, solo 3 y 6 MSI).';

const venta = (method: string) => ({
  items: [{ inventoryItemId: 'inv-1', itemName: 'Pieza', quantity: 1, unitPrice: 100, totalPrice: 100 }],
  payments: [{ method, amount: 100, folio: 'F-1' }],
});
const cobro = (method: string) => ({ payments: [{ method, amount: 100, folio: 'F-1' }] });
const mensajes = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues.map((i) => i.message) ?? [];

describe('D25: los plazos de 9 a 24 MSI ya no entran por ningún formulario de cobro', () => {
  it('PAYMENT_METHODS ya no lista los plazos sin tasa, y isOfferedPaymentMethod sigue rechazándolos', () => {
    expect(PAYMENT_METHODS.filter((m) => (LARGOS as readonly string[]).includes(m))).toEqual([]);
    expect(LARGOS.filter(isOfferedPaymentMethod)).toEqual([]);
  });

  it.each(LARGOS)('%s se rechaza en el POS y en el cobro de órdenes', (method) => {
    expect(mensajes(posFormSchema.safeParse(venta(method)))).toContain(MENSAJE);
    expect(mensajes(paymentDetailsSchema.safeParse(cobro(method)))).toContain(MENSAJE);
  });

  it.each(['Efectivo', 'Tarjeta', 'Tarjeta 3 MSI', 'Tarjeta 6 MSI', 'Transferencia'])('%s sigue entrando', (method) => {
    expect(posFormSchema.safeParse(venta(method)).success).toBe(true);
    expect(paymentDetailsSchema.safeParse(cobro(method)).success).toBe(true);
  });

  it('las órdenes de servicio ya no aceptan «Crédito» (no genera CxC); POS sí lo conserva (D19)', () => {
    expect(SERVICE_PAYMENT_METHODS).not.toContain('Crédito');
    expect(PAYMENT_METHODS).toContain('Crédito');
    const orderCredit = paymentDetailsSchema.safeParse(cobro('Crédito'));
    expect(orderCredit.success).toBe(false);
    expect(mensajes(orderCredit)).toContain('Las órdenes de servicio no se cobran a crédito: elige Efectivo, Tarjeta o Transferencia.');
    expect(posFormSchema.safeParse({ ...venta('Crédito'), customerName: 'Ana López' }).success).toBe(true);
  });
});
