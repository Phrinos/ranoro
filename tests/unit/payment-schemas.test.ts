import { describe, expect, it } from 'vitest';
import { PAYMENT_METHODS } from '@/types';
import { isOfferedPaymentMethod } from '@/lib/finance-metrics';
import { posFormSchema } from '@/schemas/pos-form-schema';
import { paymentDetailsSchema } from '@/schemas/payment-details-form-schema';

const LARGOS = ['Tarjeta 9 MSI', 'Tarjeta 12 MSI', 'Tarjeta 18 MSI', 'Tarjeta 24 MSI'] as const;
const MENSAJE = 'Ese plazo ya no se ofrece: solo 3 y 6 MSI.';

const venta = (method: string) => ({
  items: [{ inventoryItemId: 'inv-1', itemName: 'Pieza', quantity: 1, unitPrice: 100, totalPrice: 100 }],
  payments: [{ method, amount: 100, folio: 'F-1' }],
});
const cobro = (method: string) => ({ payments: [{ method, amount: 100, folio: 'F-1' }] });
const mensajes = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues.map((i) => i.message) ?? [];

describe('D25: los plazos de 9 a 24 MSI ya no entran por ningún formulario de cobro', () => {
  it('isOfferedPaymentMethod: fuera solo los plazos sin tasa', () => {
    expect(PAYMENT_METHODS.filter(isOfferedPaymentMethod)).toEqual(PAYMENT_METHODS.filter((m) => !(LARGOS as readonly string[]).includes(m)));
  });

  it.each(LARGOS)('%s se rechaza en el POS y en el cobro de órdenes', (method) => {
    expect(mensajes(posFormSchema.safeParse(venta(method)))).toContain(MENSAJE);
    expect(mensajes(paymentDetailsSchema.safeParse(cobro(method)))).toContain(MENSAJE);
  });

  it.each(['Efectivo', 'Tarjeta', 'Tarjeta 3 MSI', 'Tarjeta 6 MSI', 'Transferencia'])('%s sigue entrando', (method) => {
    expect(posFormSchema.safeParse(venta(method)).success).toBe(true);
    expect(paymentDetailsSchema.safeParse(cobro(method)).success).toBe(true);
  });
});
