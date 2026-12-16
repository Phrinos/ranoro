// Guarda de cancelación de órdenes y ventas (BILL-04, acta 014): un CFDI vigente o un intento de timbrado sin
// confirmar bloquean; un CFDI cancelado o fallido, no.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebaseClient', () => ({ db: {}, auth: null, storage: null }));

import { hasActiveInvoice } from '@/lib/services/service.service';

describe('hasActiveInvoice', () => {
  it('bloquea con CFDI vigente o pendiente', () => {
    expect(hasActiveInvoice({ invoiceId: 'inv_1', invoiceStatus: 'valid' })).toBe(true);
    expect(hasActiveInvoice({ invoiceId: 'inv_1', invoiceStatus: 'pending' })).toBe(true);
    expect(hasActiveInvoice({ invoiceId: 'inv_1' })).toBe(true);
  });

  it('no bloquea con CFDI cancelado o fallido, ni sin CFDI', () => {
    expect(hasActiveInvoice({ invoiceId: 'inv_1', invoiceStatus: 'canceled' })).toBe(false);
    expect(hasActiveInvoice({ invoiceId: 'inv_1', invoiceStatus: 'failed' })).toBe(false);
    expect(hasActiveInvoice({})).toBe(false);
  });

  it('bloquea con un intento de timbrado sin confirmar: el CFDI pudo quedar timbrado', () => {
    expect(hasActiveInvoice({ invoicingAttemptKey: 'ranoro-venta-v1-0' })).toBe(true);
    expect(hasActiveInvoice({ invoicingAttemptKey: '' })).toBe(false);
  });
});
