// Punto de venta, compras e inventario (Corte 10) contra el emulador de Firestore con las reglas reales: el SDK web va
// autenticado como el Superadministrador sembrado. Ver tests/emulator/support/env.ts para correrlo.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { emulatorTestsEnabled } from './support/env';
import { mxDayKey } from '@/lib/date-mx';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebaseClient', () => import('./support/client-db'));

const RUN = `emu-c10-${Date.now()}`;
const ACTOR = { id: 'emu-superadmin', name: 'Superadmin Emu' };
const ITEM = `${RUN}-lija`;
const ITEM2 = `${RUN}-masilla`;
const SERVICE_ITEM = `${RUN}-mo`;
const SUPPLIER = `${RUN}-prov`;

type SaleModule = typeof import('@/lib/services/sale.service');
type PurchaseModule = typeof import('@/lib/services/purchase.service');
type InventoryModule = typeof import('@/lib/services/inventory.service');
type AdminDb = import('firebase-admin/firestore').Firestore;
type Loose = Record<string, unknown>;

describe.skipIf(!emulatorTestsEnabled)('punto de venta, compras e inventario (emulador)', { timeout: 60_000 }, () => {
  let sales: SaleModule['saleService'];
  let purchases: PurchaseModule['purchaseService'];
  let inventory: InventoryModule['inventoryService'];
  let PosError: typeof import('@/lib/pos/errors').PosError;
  let metrics: typeof import('@/lib/finance-metrics');
  let admin: AdminDb;
  const saleIds: string[] = [];
  const purchaseIds: string[] = [];

  const stockOf = async (id: string) => Number((await admin.doc(`inventoryItems/${id}`).get()).get('stock'));
  const cashOf = async (relatedId: string) =>
    (await admin.collection('cashDrawerTransactions').where('relatedId', '==', relatedId).get()).docs.map((d): Loose & { id: string } => ({ ...(d.data() as Loose), id: d.id }));
  const auditsOf = async (entityId: string, actionType: string) =>
    (await admin.collection('auditLogs').where('entityId', '==', entityId).get()).docs.filter((d) => d.get('actionType') === actionType);
  // Simula que el commit se aplicó pero la respuesta (y por tanto la bitácora) nunca llegó al cliente.
  const loseAudits = async (entityId: string, actionType: string) => {
    await Promise.all((await auditsOf(entityId, actionType)).map((d) => d.ref.delete()));
  };
  const errorCode = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      return e instanceof PosError ? e.code : `OTHER: ${(e as Error).message}`;
    }
  };
  const newSaleId = (suffix: string) => {
    const id = `${RUN}-v-${suffix}`;
    saleIds.push(id);
    return id;
  };
  const sell = (saleId: string, opts: { qty?: number; payments?: Array<{ method: string; amount: number; folio?: string }>; customerName?: string } = {}) =>
    sales.registerSale({
      saleId,
      items: [{ inventoryItemId: ITEM, itemName: 'Lija 320', quantity: opts.qty ?? 2, unitPrice: 50 }],
      payments: opts.payments ?? [{ method: 'Efectivo', amount: 100 }],
      customerName: opts.customerName ?? 'Cliente Mostrador',
      actor: ACTOR,
    });

  beforeAll(async () => {
    sales = (await import('@/lib/services/sale.service')).saleService;
    purchases = (await import('@/lib/services/purchase.service')).purchaseService;
    inventory = (await import('@/lib/services/inventory.service')).inventoryService;
    PosError = (await import('@/lib/pos/errors')).PosError;
    metrics = await import('@/lib/finance-metrics');
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
    await admin.doc(`inventoryItems/${ITEM}`).set({ name: 'Lija 320', category: `${RUN}-Abrasivos`, stock: 10, costPrice: 20, salePrice: 50, isService: false, isArchived: false });
    await admin.doc(`inventoryItems/${ITEM2}`).set({ name: 'Masilla', category: `${RUN}-Abrasivos`, stock: 4, costPrice: 100, salePrice: 180, isService: false, isArchived: false });
    await admin.doc(`inventoryItems/${SERVICE_ITEM}`).set({ name: 'Mano de obra', category: 'Servicios', stock: 0, costPrice: 0, salePrice: 300, isService: true, isArchived: false });
    await admin.doc(`suppliers/${SUPPLIER}`).set({ name: 'Proveedor C10', debtAmount: 0 });
  });

  afterAll(async () => {
    if (!admin) return;
    for (const id of [...saleIds, ...purchaseIds]) {
      const cash = await admin.collection('cashDrawerTransactions').where('relatedId', '==', id).get();
      await Promise.all(cash.docs.map((d) => d.ref.delete()));
      const movs = await admin.collection('inventoryMovements').where(saleIds.includes(id) ? 'saleId' : 'purchaseId', '==', id).get();
      await Promise.all(movs.docs.map((d) => d.ref.delete()));
      await admin.doc(`sales/${id}`).delete();
      await admin.doc(`purchases/${id}`).delete();
      await admin.doc(`payableAccounts/${id}`).delete();
    }
    for (const id of [ITEM, ITEM2, SERVICE_ITEM]) {
      const movs = await admin.collection('inventoryMovements').where('itemId', '==', id).get();
      await Promise.all(movs.docs.map((d) => d.ref.delete()));
      await admin.doc(`inventoryItems/${id}`).delete();
    }
    await admin.doc(`suppliers/${SUPPLIER}`).delete();
    const cats = await admin.collection('inventoryCategories').where('name', '>=', RUN).where('name', '<', `${RUN}~`).get();
    await Promise.all(cats.docs.map((d) => d.ref.delete()));
  });

  it('registra la venta en transacción: stock, costo congelado, caja con ids fijos y cambio solo del efectivo', async () => {
    const id = newSaleId('a');
    const before = await stockOf(ITEM);
    const r = await sell(id, { payments: [{ method: 'Efectivo', amount: 150 }] });
    expect(r.alreadyRegistered).toBe(false);
    const sale = (await admin.doc(`sales/${id}`).get()).data() as Loose;
    expect(sale).toMatchObject({ totalAmount: 100, subTotal: 86.21, tax: 13.79, totalCost: 40, costBasis: 'frozen', changeGiven: 50, cashReceived: 150, status: 'Completado' });
    expect((sale.items as Loose[])[0]).toMatchObject({ unitCost: 20, unitPrice: 50, totalPrice: 100 });
    expect(sale.stockDiscounted).toEqual({ [ITEM]: 2 });
    expect(await stockOf(ITEM)).toBe(before - 2);
    const cash = await cashOf(id);
    expect(cash.map((c) => [c.id, c.type, c.amount, c.origin])).toEqual([[`${id}__pay_0`, 'Entrada', 100, 'sale']]);

    const retry = await sell(id, { payments: [{ method: 'Efectivo', amount: 150 }] });
    expect(retry.alreadyRegistered).toBe(true);
    expect(await stockOf(ITEM)).toBe(before - 2);
    expect(await cashOf(id)).toHaveLength(1);
  });

  it('no vende más de lo que hay ni un artículo archivado (POS-11)', async () => {
    const stock = await stockOf(ITEM);
    expect(await errorCode(sell(newSaleId('b'), { qty: stock + 1, payments: [{ method: 'Efectivo', amount: (stock + 1) * 50 }] }))).toBe('INSUFFICIENT_STOCK');
    expect(await stockOf(ITEM)).toBe(stock);
    await admin.doc(`inventoryItems/${ITEM2}`).update({ isArchived: true });
    const code = await errorCode(
      sales.registerSale({ saleId: newSaleId('c'), items: [{ inventoryItemId: ITEM2, quantity: 1, unitPrice: 180 }], payments: [{ method: 'Efectivo', amount: 180 }], actor: ACTOR }),
    );
    await admin.doc(`inventoryItems/${ITEM2}`).update({ isArchived: false });
    expect(code).toBe('ITEM_NOT_FOUND');
  });

  it('dos cancelaciones a la vez: el stock regresa una sola vez y cada cobro recibe un solo contra-asiento (POS-04)', async () => {
    const id = newSaleId('d');
    await sell(id, { payments: [{ method: 'Tarjeta', amount: 100, folio: 'T-1' }] });
    const afterSale = await stockOf(ITEM);
    const results = await Promise.allSettled([
      sales.cancelSale(id, { reason: 'Prueba doble (caja)', actor: ACTOR, allowPastDays: false }),
      sales.cancelSale(id, { reason: 'Prueba doble (mostrador)', actor: ACTOR, allowPastDays: false }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    const outcomes = results.map((r) => (r as PromiseFulfilledResult<{ alreadyCancelled: boolean }>).value.alreadyCancelled).sort();
    expect(outcomes).toEqual([false, true]);
    expect(await auditsOf(id, 'Cancelar')).toHaveLength(1);
    expect(await stockOf(ITEM)).toBe(afterSale + 2);
    const cash = await cashOf(id);
    const ids = cash.map((c) => c.id).sort();
    expect(ids).toEqual([`${id}__fee_0`, `${id}__fee_0__rev`, `${id}__pay_0`, `${id}__pay_0__rev`]);
    const rev = cash.find((c) => c.id === `${id}__pay_0__rev`)!;
    expect(rev).toMatchObject({ type: 'Salida', amount: 100, origin: 'sale', reversalOf: `${id}__pay_0` });
    expect((await admin.doc(`sales/${id}`).get()).get('status')).toBe('Cancelado');
  });

  it('respuesta perdida al cancelar: el reintento de la misma petición es éxito propio y se audita una vez', async () => {
    const id = newSaleId('d2');
    await sell(id, { payments: [{ method: 'Efectivo', amount: 100 }] });
    const afterSale = await stockOf(ITEM);
    const first = await sales.cancelSale(id, { reason: 'Cliente se arrepintió', actor: ACTOR, allowPastDays: false });
    expect(first).toEqual({ alreadyCancelled: false, reversals: 1, stockNotRestored: [] });
    await loseAudits(id, 'Cancelar');
    const retry = await sales.cancelSale(id, { reason: 'Cliente se arrepintió', actor: ACTOR, allowPastDays: false });
    expect(retry).toEqual({ alreadyCancelled: false, reversals: 1, stockNotRestored: [] });
    const audits = await auditsOf(id, 'Cancelar');
    expect(audits).toHaveLength(1);
    expect(String(audits[0].get('description'))).toContain('1 contra-asiento');
    expect(await sales.cancelSale(id, { reason: 'Otro motivo', actor: ACTOR, allowPastDays: false })).toMatchObject({ alreadyCancelled: true });
    expect(await sales.cancelSale(id, { reason: 'Cliente se arrepintió', actor: { id: 'otra-persona', name: 'Otra' }, allowPastDays: false })).toMatchObject({ alreadyCancelled: true });
    expect(await auditsOf(id, 'Cancelar')).toHaveLength(1);
    expect(await stockOf(ITEM)).toBe(afterSale + 2);
    expect((await cashOf(id)).map((c) => c.id).sort()).toEqual([`${id}__pay_0`, `${id}__pay_0__rev`]);
  });

  it('una venta de otro día solo la cancela quien puede revertir dinero; con CFDI vigente no se cancela (D25, BILL-04)', async () => {
    const id = newSaleId('e');
    await sell(id);
    await admin.doc(`sales/${id}`).update({ saleDate: '2026-11-01T18:00:00.000Z' });
    expect(await errorCode(sales.cancelSale(id, { reason: 'x', actor: ACTOR, allowPastDays: false }))).toBe('NOT_ALLOWED');
    await admin.doc(`sales/${id}`).update({ invoicingLockAt: FieldValue.serverTimestamp() });
    expect(await errorCode(sales.cancelSale(id, { reason: 'x', actor: ACTOR, allowPastDays: true }))).toBe('INVOICED');
    await admin.doc(`sales/${id}`).update({ invoicingLockAt: Timestamp.fromMillis(Date.now() - 10 * 60_000) });
    await admin.doc(`sales/${id}`).update({ invoiceId: 'cfdi-1', invoiceStatus: 'valid' });
    expect(await errorCode(sales.cancelSale(id, { reason: 'x', actor: ACTOR, allowPastDays: true }))).toBe('INVOICED');
    await admin.doc(`sales/${id}`).update({ invoiceStatus: 'canceled' });
    const r = await sales.cancelSale(id, { reason: 'Factura cancelada', actor: ACTOR, allowPastDays: true });
    expect(r).toMatchObject({ alreadyCancelled: false, reversals: 1 });
  });

  it('venta a crédito: saldo, abonos que entran a caja, sin pasarse, y la cancelación revierte el abono (D19, POS-V04)', async () => {
    expect(await errorCode(sell(newSaleId('f0'), { payments: [{ method: 'Crédito', amount: 100 }] }))).toBe('INVALID');
    const id = newSaleId('f');
    await sell(id, { customerName: 'Ana Crédito', payments: [{ method: 'Efectivo', amount: 30 }, { method: 'Crédito', amount: 70 }] });
    let sale = (await admin.doc(`sales/${id}`).get()).data() as Loose;
    expect(sale).toMatchObject({ creditAmount: 70, creditPaid: 0, creditStatus: 'Pendiente' });
    expect((await cashOf(id)).map((c) => c.amount)).toEqual([30]);

    expect(await errorCode(sales.registerCreditPayment(id, { requestId: 'r-80', amount: 80, method: 'Efectivo', actor: ACTOR }))).toBe('OVERPAID');
    expect(await errorCode(sales.registerCreditPayment(id, { requestId: 'r-70', amount: 70.01, method: 'Efectivo', actor: ACTOR }))).toBe('OVERPAID');
    expect(await errorCode(sales.registerCreditPayment(id, { requestId: '', amount: 10, method: 'Efectivo', actor: ACTOR }))).toBe('INVALID');
    const requestId = sales.newPaymentRequestId();
    const r = await sales.registerCreditPayment(id, { requestId, amount: 50, method: 'Tarjeta', folio: 'AB-1', actor: ACTOR });
    expect(r).toEqual({ pending: 20, status: 'Pagado Parcialmente', alreadyRegistered: false });
    await loseAudits(id, 'Pagar');
    // El reintento reenvía otro importe: cuenta lo que quedó guardado (50), no lo reenviado.
    const retry = await sales.registerCreditPayment(id, { requestId, amount: 20, method: 'Efectivo', actor: ACTOR });
    expect(retry).toEqual({ pending: 20, status: 'Pagado Parcialmente', alreadyRegistered: true });
    const abonoAudits = await auditsOf(id, 'Pagar');
    expect(abonoAudits).toHaveLength(1);
    expect(String(abonoAudits[0].get('description'))).toContain('abono de $50.00 (Tarjeta)');
    sale = (await admin.doc(`sales/${id}`).get()).data() as Loose;
    expect(sale.creditPaid).toBe(50);
    expect((sale.creditPayments as Loose[]).map((p) => p.requestId)).toEqual([requestId]);
    expect((await admin.doc(`cashDrawerTransactions/${id}__abono_1`).get()).exists).toBe(false);
    const abono = (await admin.doc(`cashDrawerTransactions/${id}__abono_0`).get()).data() as Loose;
    expect(abono).toMatchObject({ type: 'Entrada', amount: 50, origin: 'customer_payment', relatedId: id });
    expect((await admin.doc(`cashDrawerTransactions/${id}__abono_0_fee`).get()).get('origin')).toBe('card_fee');

    const c = await sales.cancelSale(id, { reason: 'Devolución', actor: ACTOR, allowPastDays: false });
    expect(c.reversals).toBe(3);
    expect((await admin.doc(`cashDrawerTransactions/${id}__abono_0__rev`).get()).get('type')).toBe('Salida');
    expect((await admin.doc(`sales/${id}`).get()).get('creditStatus')).toBe('Cancelado');
    expect(await errorCode(sales.registerCreditPayment(id, { requestId: 'r-cancel', amount: 10, method: 'Efectivo', actor: ACTOR }))).toBe('CANCELLED');
  });

  it('compra a crédito con vencimiento: cuenta por pagar, deuda, stock y costo; P. Venta vacío no pisa el precio (POS-01, POS-V05, POS-V06)', async () => {
    const purchaseId = purchases.newPurchaseId();
    purchaseIds.push(purchaseId);
    const stock = await stockOf(ITEM);
    expect(await errorCode(purchases.registerPurchase({ purchaseId, supplierId: SUPPLIER, items: [{ inventoryItemId: ITEM, quantity: 5, purchasePrice: 24 }], paymentMethod: 'Crédito' }, ACTOR))).toBe('INVALID');
    const r = await purchases.registerPurchase(
      { purchaseId, supplierId: SUPPLIER, invoiceId: 'F-77', items: [{ inventoryItemId: ITEM, itemName: 'Lija 320', quantity: 5, purchasePrice: 24, sellingPrice: null }], paymentMethod: 'Crédito', dueDate: '2027-01-15', taxes: 16.55, note: 'nota de compra' },
      ACTOR,
    );
    expect(r.alreadyRegistered).toBe(false);
    const p = (await admin.doc(`purchases/${purchaseId}`).get()).data() as Loose;
    expect(p).toMatchObject({ dueDate: '2027-01-15', note: 'nota de compra', invoiceTotal: 120, taxes: 16.55, payableAccountId: purchaseId, status: 'Completado' });
    expect((await admin.doc(`payableAccounts/${purchaseId}`).get()).data()).toMatchObject({ totalAmount: 120, paidAmount: 0, status: 'Pendiente', dueDate: '2027-01-15' });
    expect((await admin.doc(`suppliers/${SUPPLIER}`).get()).get('debtAmount')).toBe(120);
    const item = (await admin.doc(`inventoryItems/${ITEM}`).get()).data() as Loose;
    expect(item).toMatchObject({ stock: stock + 5, costPrice: 24, salePrice: 50 });
    expect(await cashOf(purchaseId)).toHaveLength(0);
    expect((await purchases.registerPurchase({ purchaseId, supplierId: SUPPLIER, items: [{ inventoryItemId: ITEM, quantity: 5, purchasePrice: 24 }], paymentMethod: 'Crédito', dueDate: '2027-01-15' }, ACTOR)).alreadyRegistered).toBe(true);
    expect(await stockOf(ITEM)).toBe(stock + 5);
  });

  it('la utilidad de una venta pasada no cambia cuando una compra cambia el costo (POS-20)', async () => {
    const first = (await admin.doc(`sales/${saleIds[0]}`).get()).data() as Loose;
    const costs = new Map([[ITEM, Number((await admin.doc(`inventoryItems/${ITEM}`).get()).get('costPrice'))]]);
    expect(costs.get(ITEM)).toBe(24);
    expect(metrics.saleMetrics(first, costs)).toMatchObject({ cost: 40, profit: 46.21 });
  });

  it('pagos al proveedor y anulación con contra-asiento (FIN-V04, POS-V01)', async () => {
    const purchaseId = purchaseIds[0];
    expect(await errorCode(purchases.payPayable(purchaseId, { requestId: 'p-500', amount: 500, method: 'Efectivo', actor: ACTOR }))).toBe('OVERPAID');
    const first = purchases.newPaymentRequestId();
    expect(await purchases.payPayable(purchaseId, { requestId: first, amount: 20, method: 'Efectivo', actor: ACTOR })).toEqual({ pending: 100, status: 'Pagado Parcialmente', alreadyRegistered: false });
    await loseAudits(purchaseId, 'Pagar');
    expect(await purchases.payPayable(purchaseId, { requestId: first, amount: 20, method: 'Efectivo', actor: ACTOR })).toEqual({ pending: 100, status: 'Pagado Parcialmente', alreadyRegistered: true });
    expect(await auditsOf(purchaseId, 'Pagar')).toHaveLength(1);
    expect(await purchases.payPayable(purchaseId, { requestId: purchases.newPaymentRequestId(), amount: 30, method: 'Transferencia', actor: ACTOR })).toEqual({ pending: 70, status: 'Pagado Parcialmente', alreadyRegistered: false });
    expect(await errorCode(purchases.payPayable(purchaseId, { requestId: 'p-70', amount: 70.01, method: 'Efectivo', actor: ACTOR }))).toBe('OVERPAID');
    const cash = await cashOf(purchaseId);
    expect(cash.map((c) => [c.id, c.type, c.amount, c.origin, c.relatedType])).toEqual([[`${purchaseId}__pay_0`, 'Salida', 20, 'supplier_payment', 'PagoProveedor']]);
    expect((await admin.doc(`suppliers/${SUPPLIER}`).get()).get('debtAmount')).toBe(70);

    const stock = await stockOf(ITEM);
    const results = await Promise.allSettled([
      purchases.voidPurchase(purchaseId, { reason: 'Captura duplicada', actor: ACTOR }),
      purchases.voidPurchase(purchaseId, { reason: 'Factura repetida', actor: ACTOR }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    const voided = results.map((r) => (r as PromiseFulfilledResult<{ alreadyVoided: boolean }>).value.alreadyVoided).sort();
    expect(voided).toEqual([false, true]);
    expect(await auditsOf(purchaseId, 'Cancelar')).toHaveLength(1);
    const winner = String((await admin.doc(`purchases/${purchaseId}`).get()).get('voidReason'));
    await loseAudits(purchaseId, 'Cancelar');
    expect(await purchases.voidPurchase(purchaseId, { reason: winner, actor: ACTOR })).toEqual({ alreadyVoided: false, reversals: 1, stockNotReverted: [] });
    expect(await auditsOf(purchaseId, 'Cancelar')).toHaveLength(1);
    expect(await stockOf(ITEM)).toBe(stock - 5);
    expect((await admin.doc(`purchases/${purchaseId}`).get()).get('status')).toBe('Cancelado');
    expect((await admin.doc(`payableAccounts/${purchaseId}`).get()).get('status')).toBe('Cancelado');
    expect((await admin.doc(`suppliers/${SUPPLIER}`).get()).get('debtAmount')).toBe(0);
    const after = await cashOf(purchaseId);
    expect(after.map((c) => c.id).sort()).toEqual([`${purchaseId}__pay_0`, `${purchaseId}__pay_0__rev`]);
    expect(await errorCode(purchases.payPayable(purchaseId, { requestId: 'p-cancel', amount: 1, method: 'Efectivo', actor: ACTOR }))).toBe('CANCELLED');
  });

  it('compra en efectivo sale de caja con id fijo; con tarjeta no toca caja', async () => {
    const cashId = purchases.newPurchaseId();
    const cardId = purchases.newPurchaseId();
    purchaseIds.push(cashId, cardId);
    const today = mxDayKey(new Date());
    const threeDaysAgo = mxDayKey(new Date(Date.now() - 3 * 86_400_000));
    await purchases.registerPurchase({ purchaseId: cashId, supplierId: SUPPLIER, purchaseDate: threeDaysAgo, items: [{ inventoryItemId: ITEM2, quantity: 1, purchasePrice: 100, sellingPrice: 190 }], paymentMethod: 'Efectivo' }, ACTOR);
    await purchases.registerPurchase({ purchaseId: cardId, supplierId: SUPPLIER, items: [{ inventoryItemId: ITEM2, quantity: 1, purchasePrice: 100 }], paymentMethod: 'Tarjeta' }, ACTOR);
    expect((await cashOf(cashId)).map((c) => [c.id, c.origin, c.amount, mxDayKey(new Date(String(c.date)))])).toEqual([[`${cashId}__pay`, 'purchase', 100, today]]);
    expect(mxDayKey(new Date(String((await admin.doc(`purchases/${cashId}`).get()).get('invoiceDate'))))).toBe(threeDaysAgo);
    expect(await cashOf(cardId)).toHaveLength(0);
    expect((await admin.doc(`inventoryItems/${ITEM2}`).get()).get('salePrice')).toBe(190);
    expect(await errorCode(purchases.registerPurchase({ supplierId: SUPPLIER, items: [{ inventoryItemId: SERVICE_ITEM, quantity: 1, purchasePrice: 1 }], paymentMethod: 'Efectivo' }, ACTOR))).toBe('INVALID');
  });

  it('ajuste de stock como delta con movimiento; editar no pisa el stock (POS-14)', async () => {
    const before = await stockOf(ITEM2);
    const r = await inventory.adjustStock(ITEM2, { counted: before + 3, reason: 'Conteo físico', actor: ACTOR });
    expect(r.delta).toBe(3);
    const movs = await admin.collection('inventoryMovements').where('itemId', '==', ITEM2).where('type', '==', 'adjustment').get();
    expect(movs.docs[0].data()).toMatchObject({ quantityChanged: 3, previousStock: before, newStock: before + 3, reason: 'Conteo físico' });
    await inventory.saveItem({ name: 'Masilla poliéster', category: `${RUN}-Abrasivos`, isService: false, costPrice: 100, salePrice: 185, stock: 999 }, ITEM2, ACTOR);
    expect(await stockOf(ITEM2)).toBe(before + 3);
  });

  it('categorías: renombrar arrastra a los artículos y una en uso no se borra (POS-15)', async () => {
    const { id } = await inventory.saveCategory({ name: `${RUN}-Abrasivos`, type: 'product' }, undefined, ACTOR);
    expect(await errorCode(inventory.saveCategory({ name: `${RUN}-Abrasivos`, type: 'product' }, undefined, ACTOR))).toBe('IN_USE');
    const r = await inventory.saveCategory({ name: `${RUN}-Lijas`, type: 'product' }, id, ACTOR);
    expect(r.itemsRenamed).toBe(2);
    expect((await admin.doc(`inventoryItems/${ITEM}`).get()).get('category')).toBe(`${RUN}-Lijas`);
    expect(await errorCode(inventory.deleteCategory(id, ACTOR))).toBe('IN_USE');
  });

  it('categorías repetidas de antes: no se crea otra por mayúsculas y la sobrante se borra sin llevarse los artículos', async () => {
    const name = `${RUN}-Lijas`;
    expect(await errorCode(inventory.saveCategory({ name: name.toUpperCase(), type: 'product' }, undefined, ACTOR))).toBe('IN_USE');
    const twin = await admin.collection('inventoryCategories').add({ name, type: 'product' });
    const edited = await inventory.saveCategory({ name, type: 'service' }, twin.id, ACTOR);
    expect(edited.itemsRenamed).toBe(0);
    const moved = await inventory.saveCategory({ name: `${RUN}-Otra`, type: 'product' }, twin.id, ACTOR);
    expect(moved.itemsRenamed).toBe(0);
    expect((await admin.doc(`inventoryItems/${ITEM}`).get()).get('category')).toBe(name);
    expect(await errorCode(inventory.saveCategory({ name, type: 'product' }, twin.id, ACTOR))).toBe('IN_USE');
    const again = await admin.collection('inventoryCategories').add({ name, type: 'product' });
    await inventory.deleteCategory(again.id, ACTOR);
    expect((await admin.doc(`inventoryCategories/${again.id}`).get()).exists).toBe(false);
    expect((await admin.doc(`inventoryItems/${ITEM}`).get()).get('category')).toBe(name);
  });
});
