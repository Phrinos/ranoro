import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { mapPaymentFormToSat } from '@/lib/server/facturapi';

describe('mapPaymentFormToSat', () => {
  it('mapea correctamente métodos de pago a claves c_FormaPago del SAT', () => {
    expect(mapPaymentFormToSat({ payments: [{ method: 'Efectivo' }] })).toBe('01');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Transferencia' }] })).toBe('03');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Transferencia/Contadora' }] })).toBe('03');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Tarjeta' }] })).toBe('04');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Tarjeta 6 MSI' }] })).toBe('04');
    expect(mapPaymentFormToSat({ payments: [{ method: 'Tarjeta de Débito' }] })).toBe('28');
    expect(mapPaymentFormToSat({})).toBe('01');
  });
});
