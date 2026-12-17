// Corte 6: folio RNR, permisos por rol de las órdenes y estados finales protegidos (lo que no necesita el emulador;
// el cobro, la cancelación y el folio en transacción están en tests/emulator/service-orders.test.ts).
import { describe, it, expect, vi } from 'vitest';
import { displayServiceFolio, formatServiceFolio } from '@/lib/service-folio';
import { serviceAbilities, TECHNICIAN_FIELDS } from '@/lib/service-permissions';
import {
  EDITABLE_STATUSES,
  ServiceStateError,
  isFinalStatus,
  protectFinalState,
  shouldAuditServiceSave,
  type ServiceWritePlan,
} from '@/lib/service-record';

const { technicianAction } = vi.hoisted(() => ({ technicianAction: vi.fn() }));
vi.mock('@/lib/client-auth', () => ({ getIdTokenOrThrow: async () => 'token' }));
vi.mock('@/app/(app)/servicios/actions', () => ({ saveServiceAsTechnicianAction: technicianAction, assignServiceFolioAction: vi.fn() }));

describe('folio de la orden (D27, SRV-16)', () => {
  it('el consecutivo lleva prefijo RNR y 5 dígitos', () => {
    expect(formatServiceFolio(1)).toBe('RNR-00001');
    expect(formatServiceFolio(1234)).toBe('RNR-01234');
    expect(formatServiceFolio(123456)).toBe('RNR-123456');
  });

  it('rechaza consecutivos que no son enteros positivos', () => {
    for (const n of [0, -1, 1.5, Number.NaN]) expect(() => formatServiceFolio(n)).toThrow();
  });

  it('se muestra el folio guardado; sin él, los últimos 6 del id de la orden (también desde la copia pública)', () => {
    expect(displayServiceFolio({ folio: 'RNR-00042', id: 'abcdefghijkl' })).toBe('RNR-00042');
    expect(displayServiceFolio({ folio: 'RNR-AB23CD45', id: 'x' })).toBe('RNR-AB23CD45');
    expect(displayServiceFolio({ id: 'abcdefghijkl' })).toBe('ghijkl');
    // La copia pública trae su propio id (el publicId): el folio de respaldo sale del de la orden.
    expect(displayServiceFolio({ id: 'pub-zzzzzz', serviceId: 'abcdefghijkl' })).toBe('ghijkl');
    expect(displayServiceFolio({ folio: '  ', id: 'abcdefghijkl' })).toBe('ghijkl');
    expect(displayServiceFolio(null)).toBe('');
  });
});

describe('permisos de las órdenes por rol (SRV-17, SHARED-02)', () => {
  const perms = (...p: string[]) => new Set(p);

  it('el Superadministrador puede todo aunque su rol no liste permisos', () => {
    const a = serviceAbilities(perms(), 'Superadministrador');
    expect(a).toMatchObject({ create: true, edit: true, charge: true, cancel: true, cancelDelivered: true, deleteQuote: true, viewProfits: true });
    expect(a.technicianSave).toBe(false);
  });

  it('el Asesor cobra y cancela sin entregar; cancelar una entregada pide services:delete y finances:delete_entries', () => {
    const asesor = serviceAbilities(perms('services:view', 'services:create', 'services:edit'), 'Asesor');
    expect(asesor).toMatchObject({ create: true, edit: true, charge: true, cancel: true, cancelDelivered: false, deleteQuote: false, viewProfits: false });
    const conBorrado = serviceAbilities(perms('services:edit', 'services:delete', 'finances:delete_entries'), 'Asesor');
    expect(conBorrado.cancelDelivered).toBe(true);
    // Borrar físicamente solo el Superadministrador (lo exigen las reglas), aunque el Asesor tenga services:delete.
    expect(conBorrado.deleteQuote).toBe(false);
  });

  it('el Técnico guarda por el servidor y nunca cobra, cancela ni crea', () => {
    const tec = serviceAbilities(perms('services:view', 'services:edit', 'services:create', 'services:delete'), 'Técnico');
    expect(tec).toMatchObject({ edit: true, technicianSave: true, create: false, charge: false, cancel: false, cancelDelivered: false, deleteQuote: false });
    // QA c19A H21: el Técnico no ve lo cobrado del día, aunque alguien le dé finances:view.
    expect(serviceAbilities(perms('services:view', 'finances:view'), 'Técnico').viewRevenue).toBe(false);
    expect(serviceAbilities(perms('services:view', 'finances:view'), 'Asesor').viewRevenue).toBe(true);
    expect(serviceAbilities(perms('services:view'), 'Asesor').viewRevenue).toBe(false);
    expect(serviceAbilities(perms('services:edit'), 'Tecnico').technicianSave).toBe(true);
  });

  it('sin services:edit no se guarda ni se cobra, sea cual sea el rol', () => {
    for (const role of ['Asesor', 'Técnico']) {
      const a = serviceAbilities(perms('services:view'), role);
      expect(a).toMatchObject({ view: true, edit: false, charge: false, cancel: false, technicianSave: false });
    }
    expect(serviceAbilities(perms('services:edit'), 'Otro rol')).toMatchObject({ edit: false, charge: false });
    expect(serviceAbilities(perms(), undefined)).toMatchObject({ view: false, edit: false, charge: false });
  });

  it('la lista blanca del Técnico no incluye dinero, estado ni partidas', () => {
    for (const f of ['serviceItems', 'totalCost', 'status', 'payments', 'deliveryDateTime']) {
      expect(TECHNICIAN_FIELDS as readonly string[]).not.toContain(f);
    }
  });
});

describe('estados finales protegidos (SRV-V03, D27)', () => {
  const plan = (writes: ServiceWritePlan['writes'], extra: Partial<ServiceWritePlan> = {}): ServiceWritePlan => ({
    writes,
    pulls: [],
    conflicts: [],
    deferred: [],
    ...extra,
  });

  it('el editor solo ofrece Cotización, Agendado, Autorizado (carrocería) y En Taller', () => {
    expect([...EDITABLE_STATUSES]).toEqual(['Cotizacion', 'Agendado', 'Autorizado', 'En Taller']);
    expect(isFinalStatus('Entregado')).toBe(true);
    expect(isFinalStatus('Cancelado')).toBe(true);
    expect(isFinalStatus('En Taller')).toBe(false);
  });

  it('en una orden entregada o cancelada no se escriben partidas, total ni estado: se traen y se avisan', () => {
    for (const status of ['Entregado', 'Cancelado']) {
      const p = protectFinalState(
        plan({ serviceItems: [], totalCost: 4600, notes: 'x' } as ServiceWritePlan['writes'], { conflicts: ['status'] }),
        { status },
      );
      expect(p.writes).toEqual({ notes: 'x' });
      expect(p.conflicts).toEqual([]);
      expect(p.locked?.sort()).toEqual(['serviceItems', 'status', 'totalCost']);
      expect(p.pulls).toEqual(expect.arrayContaining(['serviceItems', 'totalCost', 'status']));
    }
  });

  it('sin cambios bloqueados no hay aviso', () => {
    const p = protectFinalState(plan({ notes: 'y' } as ServiceWritePlan['writes']), { status: 'Entregado' });
    expect(p.locked).toBeUndefined();
    expect(p.writes).toEqual({ notes: 'y' });
  });

  it('el guardado no lleva una orden a Entregado, Cancelado ni a «Proveedor Externo»', () => {
    for (const status of ['Entregado', 'Cancelado', 'Proveedor Externo']) {
      expect(() => protectFinalState(plan({ status } as ServiceWritePlan['writes']), { status: 'En Taller' })).toThrow(ServiceStateError);
      expect(() => protectFinalState(plan({ status } as ServiceWritePlan['writes']), null)).toThrow(ServiceStateError);
    }
    expect(() => protectFinalState(plan({ status: 'Cancelado' } as ServiceWritePlan['writes']), null)).toThrow(/Cancelar orden/);
    expect(() => protectFinalState(plan({ status: 'Entregado' } as ServiceWritePlan['writes']), null)).toThrow(/Entregar y Cobrar/);
  });

  it('mecánica: cambiar entre sus estados editables sí se guarda; «Autorizado» no existe para ella', () => {
    for (const status of ['Cotizacion', 'Agendado', 'En Taller'] as const) {
      const p = protectFinalState(plan({ status } as ServiceWritePlan['writes']), { status: 'Cotizacion' });
      expect(p.writes).toEqual({ status });
    }
    expect(() => protectFinalState(plan({ status: 'Autorizado' } as ServiceWritePlan['writes']), { status: 'Cotizacion' })).toThrow(/solo aplica a órdenes de carrocería/);
  });

  describe('carrocería: el guardado no se salta el camino antes del ingreso (Corte 21)', () => {
    const deposit = { payments: [{ kind: 'deposit', method: 'Efectivo', amount: 2000 }], depositAmount: 2000 };
    const readyPaint = { paint: { orderedAt: '2026-12-01T18:00:00.000Z', receivedAt: '2026-12-02T18:00:00.000Z' } };
    const bw = (extra: Record<string, unknown>) => ({ serviceLine: 'bodywork', ...extra });
    const save = (status: string, remote: Record<string, unknown> | null) =>
      protectFinalState(plan({ status } as ServiceWritePlan['writes']), remote);

    it('sin anticipo no entra a En Taller ni a Autorizado', () => {
      expect(() => save('En Taller', bw({ status: 'Cotizacion' }))).toThrow(/Registra el anticipo antes de pasar/);
      expect(() => save('En Taller', bw({ status: 'Agendado' }))).toThrow(ServiceStateError);
      expect(() => save('Autorizado', bw({ status: 'Cotizacion' }))).toThrow(/Registra el anticipo: eso pasa la orden a Autorizado/);
      // Una orden nueva de carrocería tampoco nace en el taller.
      expect(() => protectFinalState(plan({ status: 'En Taller', serviceLine: 'bodywork' } as ServiceWritePlan['writes']), null)).toThrow(ServiceStateError);
    });

    it('con anticipo y materiales recibidos entra a En Taller desde Autorizado o desde la cita de ingreso; sin pintura se bloquea', () => {
      expect(() => save('En Taller', bw({ status: 'Autorizado', ...deposit }))).toThrow(/Falta recibir la pintura/);
      expect(save('En Taller', bw({ status: 'Autorizado', ...deposit, ...readyPaint })).writes).toEqual({ status: 'En Taller' });
      expect(save('En Taller', bw({ status: 'Agendado', appointmentKind: 'intake', ...deposit, ...readyPaint })).writes).toEqual({ status: 'En Taller' });
    });

    it('la valoración se agenda y se cancela libremente antes del anticipo', () => {
      expect(save('Agendado', bw({ status: 'Cotizacion' })).writes).toEqual({ status: 'Agendado' });
      expect(save('Cotizacion', bw({ status: 'Agendado' })).writes).toEqual({ status: 'Cotizacion' });
    });

    it('con anticipo no regresa a cotización ni cita el ingreso desde el selector (eso es «Proponer ingreso»)', () => {
      expect(() => save('Cotizacion', bw({ status: 'Autorizado', ...deposit }))).toThrow(/cancela la orden/);
      expect(() => save('Agendado', bw({ status: 'Autorizado', ...deposit }))).toThrow(/Proponer ingreso/);
      expect(() => save('Autorizado', bw({ status: 'Agendado', ...deposit }))).toThrow(/Retirar propuesta de ingreso/);
    });

    it('ya en el taller no regresa a un estado anterior', () => {
      for (const status of ['Cotizacion', 'Agendado', 'Autorizado']) {
        expect(() => save(status, bw({ status: 'En Taller', ...deposit }))).toThrow(/ya ingresó al taller/);
      }
    });
  });
});

describe('guardado del Técnico desde el cliente (SRV-V02): el cuerpo de la Server Action cabe en 1 MB', () => {
  it('las firmas del cliente no viajan y, si el Técnico las cambió, vuelven como no guardadas', async () => {
    const signature = `data:image/png;base64,${'A'.repeat(500_000)}`;
    technicianAction.mockResolvedValue({
      ok: true,
      data: { record: { id: 'o1' }, synced: { id: 'o1' }, base: {}, plan: { writes: { notes: 'Se cambió la masilla' }, pulls: [], conflicts: [], deferred: [] }, created: false },
    });
    const { saveServiceAsTechnician } = await import('@/app/(app)/servicios/lib/order-actions');

    const result = await saveServiceAsTechnician({
      values: { id: 'o1', notes: 'Se cambió la masilla', serviceItems: [], customerSignatureReception: signature, customerSignatureDelivery: `${signature}B` },
      base: { notes: 'a', customerSignatureReception: signature, customerSignatureDelivery: null },
      mode: 'autosave',
    });

    const sent = technicianAction.mock.calls[0][0];
    expect(JSON.stringify(sent).length).toBeLessThan(10_000);
    expect(sent.local.notes).toBe('Se cambió la masilla');
    for (const payload of [sent.local, sent.base]) {
      expect(payload).not.toHaveProperty('customerSignatureReception');
      expect(payload).not.toHaveProperty('customerSignatureDelivery');
    }
    expect(result.plan.locked).toEqual(['customerSignatureDelivery']);
    expect(result.plan.pulls).toContain('customerSignatureDelivery');
    expect(result.plan.writes).toEqual({ notes: 'Se cambió la masilla' });
  });

  it('H22: si el servidor descartó todo lo que mandó el Técnico no se registra un auditLog de edición', () => {
    expect(
      shouldAuditServiceSave({
        created: false,
        plan: { writes: {} },
      }),
    ).toBe(false);
    expect(
      shouldAuditServiceSave({
        created: false,
        plan: { writes: { bodyworkStage: 'paint_booth' } },
      }),
    ).toBe(true);
    expect(
      shouldAuditServiceSave({
        created: true,
        plan: { writes: {} },
      }),
    ).toBe(true);
  });

  it('el Técnico puede agregar fotos pero nunca borrar fotos existentes (protectTechnicianPhotos)', async () => {
    vi.doMock('server-only', () => ({}));
    const { protectTechnicianPhotos } = await import('@/lib/server/service-orders');
    const existing = [
      { id: 'r1', category: 'before', panel: 'hood', title: 'Cofre · antes', photos: ['https://x/1.jpg', 'https://x/2.jpg'] },
      { id: 'r2', category: 'reception', title: 'Recepción', photos: ['https://x/3.jpg'] },
    ];

    // Solo agregar una foto nueva y un reporte nuevo → permitido sin bloqueo.
    const added = protectTechnicianPhotos(existing, [
      { ...existing[0], photos: ['https://x/1.jpg', 'https://x/2.jpg', 'https://x/4.jpg'] },
      existing[1],
      { id: 'r3', category: 'after', panel: 'hood', title: 'Cofre · después', photos: ['https://x/5.jpg'] },
    ]);
    expect(added.strippedDeletion).toBe(false);
    expect(added.next).toHaveLength(3);

    // Intenta quitar una foto del reporte r1 y eliminar el reporte r2 entero, agregando otra foto nueva.
    const deleted = protectTechnicianPhotos(existing, [
      { id: 'r1', category: 'before', panel: 'hood', title: 'Cofre · antes', photos: ['https://x/1.jpg', 'https://x/6.jpg'] },
    ]);
    expect(deleted.strippedDeletion).toBe(true);
    expect(deleted.next).toHaveLength(2);
    expect(deleted.next[0].photos).toEqual(['https://x/1.jpg', 'https://x/2.jpg', 'https://x/6.jpg']);
    expect(deleted.next[1]).toEqual(existing[1]);
  });
});
