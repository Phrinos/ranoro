// Quién puede qué en el panel de facturación (BILL-07, acta 014): ver el historial es del staff con `billing:manage`;
// la llave de Facturapi, cancelar un CFDI, actualizar su estado y conciliar son solo del Superadministrador.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  auth: vi.fn(),
  cancelInvoice: vi.fn(),
  listInvoices: vi.fn(),
  refreshInvoiceStatus: vi.fn(),
  reconcileInvoiceAttempts: vi.fn(),
  saveBillingKey: vi.fn(),
  readBillingConfig: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebaseAdmin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ get: () => 'Dueño' }) }) }) }),
}));
vi.mock('@/lib/server-auth', () => {
  class AuthError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  return { AuthError, requireActionAuth: h.auth };
});
vi.mock('@/lib/server/service-orders', () => ({ roleHasPermission: async () => true }));
vi.mock('@/lib/server/invoice-admin', () => {
  class InvoiceAdminError extends Error {}
  return { InvoiceAdminError, ...h };
});

import {
  cancelInvoiceAction,
  getBillingConfigAction,
  listInvoicesAction,
  reconcileInvoiceAttemptsAction,
  refreshInvoiceStatusAction,
  saveBillingConfigAction,
} from '@/app/(app)/facturacion/actions';

describe('acciones del panel de facturación: rol mínimo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.auth.mockResolvedValue({ uid: 'u1', role: 'Superadministrador' });
    h.cancelInvoice.mockResolvedValue({ id: 'inv_1' });
    h.refreshInvoiceStatus.mockResolvedValue({ id: 'inv_1' });
    h.reconcileInvoiceAttempts.mockResolvedValue({});
    h.saveBillingKey.mockResolvedValue({});
    h.readBillingConfig.mockResolvedValue({});
    h.listInvoices.mockResolvedValue({ rows: [], nextCursor: null });
  });

  const minRolesAsked = () => h.auth.mock.calls.map((c) => (c[1] as { minRole: string }).minRole);

  it('cancelar un CFDI exige Superadministrador', async () => {
    await cancelInvoiceAction('tok', { invoiceId: 'inv_1', motive: '02' });
    expect(minRolesAsked()).toEqual(['superadmin']);
  });

  it('si el rol no alcanza, la cancelación no llega al servicio de facturación', async () => {
    h.auth.mockRejectedValue(Object.assign(new Error('Sin permiso'), { status: 403 }));
    const r = await cancelInvoiceAction('tok', { invoiceId: 'inv_1', motive: '02' });
    expect(r).toMatchObject({ success: false });
    expect(h.cancelInvoice).not.toHaveBeenCalled();
  });

  it('actualizar estado, conciliar y la llave de Facturapi exigen Superadministrador', async () => {
    await refreshInvoiceStatusAction('tok', 'inv_1');
    await reconcileInvoiceAttemptsAction('tok');
    await getBillingConfigAction('tok');
    await saveBillingConfigAction('tok', { secretKey: 'sk_test_x' });
    expect(minRolesAsked()).toEqual(['superadmin', 'superadmin', 'superadmin', 'superadmin']);
  });

  it('el historial lo ve el staff con permiso, no solo el Superadministrador', async () => {
    await listInvoicesAction('tok');
    expect(minRolesAsked()).toEqual(['staff']);
  });
});
