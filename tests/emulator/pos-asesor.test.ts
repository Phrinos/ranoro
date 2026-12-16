// Carreras del punto de venta con el Asesor (Corte 15, H1): las reglas evalúan la segunda transacción contra lo que dejó
// la primera y la niegan (permission-denied, que el SDK no reintenta). sale.service relee la venta y responde como al
// Superadministrador: «ya estaba cancelada», «ya registrado» o reintenta el abono con el número siguiente. El SDK web va
// autenticado como el Asesor sembrado (emu-asesor). Ver tests/emulator/support/env.ts para correrlo.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { emulatorTestsEnabled } from './support/env';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebaseClient', async () => {
  const { clientDbAs } = await import('./support/client-db-as');
  const { db, app } = clientDbAs('emu-asesor');
  return { db, app, auth: null, storage: null, googleProvider: null };
});

const RUN = `emu-c15a-${Date.now()}`;
const ACTOR = { id: 'emu-asesor', name: 'Alberto Asesor (EMU)' };
const ITEM = `${RUN}-lija`;

type SaleModule = typeof import('@/lib/services/sale.service');
type AdminDb = import('firebase-admin/firestore').Firestore;
type Loose = Record<string, unknown>;

describe.skipIf(!emulatorTestsEnabled)('punto de venta: carreras del Asesor (emulador, Corte 15)', { timeout: 60_000 }, () => {
  let sales: SaleModule['saleService'];
  let admin: AdminDb;
  const saleIds: string[] = [];

  const cashIds = async (relatedId: string) =>
    (await admin.collection('cashDrawerTransactions').where('relatedId', '==', relatedId).get()).docs.map((d) => d.id).sort();
  const auditsOf = async (entityId: string, actionType: string) =>
    (await admin.collection('auditLogs').where('entityId', '==', entityId).get()).docs.filter((d) => d.get('actionType') === actionType);
  const newSaleId = (suffix: string) => {
    const id = `${RUN}-v-${suffix}`;
    saleIds.push(id);
    return id;
  };
  const sell = (saleId: string, payments: Array<{ method: string; amount: number; folio?: string }>, customerName = 'Cliente Mostrador') =>
    sales.registerSale({
      saleId,
      items: [{ inventoryItemId: ITEM, itemName: 'Lija 320', quantity: 2, unitPrice: 50 }],
      payments,
      customerName,
      actor: ACTOR,
    });

  beforeAll(async () => {
    sales = (await import('@/lib/services/sale.service')).saleService;
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
    await admin.doc(`inventoryItems/${ITEM}`).set({ name: 'Lija 320', category: 'Abrasivos', stock: 50, costPrice: 20, salePrice: 50, isService: false, isArchived: false });
  });

  afterAll(async () => {
    if (!admin) return;
    for (const id of saleIds) {
      const cash = await admin.collection('cashDrawerTransactions').where('relatedId', '==', id).get();
      await Promise.all(cash.docs.map((d) => d.ref.delete()));
      const movs = await admin.collection('inventoryMovements').where('saleId', '==', id).get();
      await Promise.all(movs.docs.map((d) => d.ref.delete()));
      await admin.doc(`sales/${id}`).delete();
    }
    const movs = await admin.collection('inventoryMovements').where('itemId', '==', ITEM).get();
    await Promise.all(movs.docs.map((d) => d.ref.delete()));
    await admin.doc(`inventoryItems/${ITEM}`).delete();
  });

  it('dos cancelaciones a la vez: ninguna falla, una cancela y la otra responde «ya estaba cancelada»', async () => {
    const id = newSaleId('cancela');
    await sell(id, [{ method: 'Tarjeta', amount: 100, folio: 'T-1' }]);
    const results = await Promise.allSettled([
      sales.cancelSale(id, { reason: 'Prueba doble (caja)', actor: ACTOR, allowPastDays: false }),
      sales.cancelSale(id, { reason: 'Prueba doble (mostrador)', actor: ACTOR, allowPastDays: false }),
    ]);
    expect(results.map((r) => (r.status === 'rejected' ? String((r.reason as Error).message) : 'ok'))).toEqual(['ok', 'ok']);
    const outcomes = results.map((r) => (r as PromiseFulfilledResult<{ alreadyCancelled: boolean }>).value.alreadyCancelled).sort();
    expect(outcomes).toEqual([false, true]);
    expect(await auditsOf(id, 'Cancelar')).toHaveLength(1);
    expect(await cashIds(id)).toEqual([`${id}__fee_0`, `${id}__fee_0__rev`, `${id}__pay_0`, `${id}__pay_0__rev`]);
    expect((await admin.doc(`sales/${id}`).get()).get('status')).toBe('Cancelado');
  });

  it('dos abonos distintos a la vez: los dos quedan, con números consecutivos y su caja', async () => {
    const id = newSaleId('abonos');
    await sell(id, [{ method: 'Efectivo', amount: 30 }, { method: 'Crédito', amount: 70 }], 'Ana Crédito');
    const results = await Promise.allSettled([
      sales.registerCreditPayment(id, { requestId: sales.newPaymentRequestId(), amount: 10, method: 'Efectivo', actor: ACTOR }),
      sales.registerCreditPayment(id, { requestId: sales.newPaymentRequestId(), amount: 20, method: 'Efectivo', actor: ACTOR }),
    ]);
    expect(results.map((r) => (r.status === 'rejected' ? String((r.reason as Error).message) : 'ok'))).toEqual(['ok', 'ok']);
    const sale = (await admin.doc(`sales/${id}`).get()).data() as Loose;
    expect(sale.creditPaid).toBe(30);
    expect((sale.creditPayments as Loose[]).map((p) => p.amount).sort()).toEqual([10, 20]);
    expect(await cashIds(id)).toEqual([`${id}__abono_0`, `${id}__abono_1`, `${id}__pay_0`]);
    expect(await auditsOf(id, 'Pagar')).toHaveLength(2);
  });

  it('el mismo abono enviado dos veces a la vez se registra una sola vez', async () => {
    const id = newSaleId('abono-doble');
    await sell(id, [{ method: 'Crédito', amount: 100 }], 'Ana Crédito');
    const requestId = sales.newPaymentRequestId();
    const results = await Promise.allSettled([
      sales.registerCreditPayment(id, { requestId, amount: 40, method: 'Efectivo', actor: ACTOR }),
      sales.registerCreditPayment(id, { requestId, amount: 40, method: 'Efectivo', actor: ACTOR }),
    ]);
    expect(results.map((r) => (r.status === 'rejected' ? String((r.reason as Error).message) : 'ok'))).toEqual(['ok', 'ok']);
    const flags = results.map((r) => (r as PromiseFulfilledResult<{ alreadyRegistered: boolean }>).value.alreadyRegistered).sort();
    expect(flags).toEqual([false, true]);
    const sale = (await admin.doc(`sales/${id}`).get()).data() as Loose;
    expect(sale.creditPaid).toBe(40);
    expect(sale.creditPayments as Loose[]).toHaveLength(1);
    expect(await cashIds(id)).toEqual([`${id}__abono_0`]);
  });
});
