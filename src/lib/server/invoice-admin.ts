// src/lib/server/invoice-admin.ts
// Panel /facturacion: historial de CFDI (desde el índice `cfdiInvoices`, paginado), cancelación ante el SAT con su
// estado asíncrono, y la llave de Facturapi. Solo servidor; las Server Actions validan antes quién llama.
import 'server-only';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { InvoiceBillingData, InvoiceRow } from '@/lib/billing/invoice-row';
import { canRequestCancellation, type CancelMotive } from '@/lib/billing/invoice-row';
import {
  BILLING_KEY_FIELD,
  BILLING_SETTINGS_DOC,
  OBSOLETE_BILLING_FIELDS,
  cancelSatInvoice,
  findSatInvoice,
  getFacturapiClient,
  isFacturapiError,
  keyModeOf,
  paymentFormForTicket,
  retrieveSatInvoice,
  sendInvoiceByEmail,
  testKeysAllowed,
  ticketTotalOf,
  type FacturapiKeyMode,
  type StampedInvoice,
} from './facturapi';
import { CFDI_INVOICES_COLLECTION, LOCK_TTL_MS, afterPersist, attemptKeyOf, attemptSettled, persistInvoice, type FoundTicket } from './invoicing';

type Loose = Record<string, unknown>;
type SatClient = Parameters<typeof retrieveSatInvoice>[0];

export const SAFE_INVOICE_ID = /^[a-zA-Z0-9_-]{3,80}$/;
export const INVOICE_PAGE_SIZE = 25;

export class InvoiceAdminError extends Error {}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

function billingOf(v: unknown): InvoiceBillingData | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as Loose;
  const address = (b.address && typeof b.address === 'object' ? b.address : {}) as Loose;
  return {
    rfc: str(b.rfc),
    name: str(b.name),
    email: str(b.email),
    zip: str(b.zip) || str(address.zip),
    taxSystem: str(b.taxSystem),
    cfdiUse: strOrNull(b.cfdiUse),
  };
}

export function toInvoiceRow(id: string, data: Loose): InvoiceRow {
  return {
    invoiceId: str(data.invoiceId) || id,
    uuid: strOrNull(data.uuid),
    folio: str(data.folio),
    ticketCollection: data.ticketCollection === 'sales' ? 'sales' : 'serviceRecords',
    ticketId: str(data.ticketId),
    total: typeof data.total === 'number' ? data.total : Number(data.ticketTotal) || 0,
    status: str(data.status) || 'valid',
    cancellationStatus: str(data.cancellationStatus) || 'none',
    cancellationMotive: strOrNull(data.cancellationMotive),
    livemode: data.livemode !== false,
    invoicedAt: str(data.invoicedAt),
    customerName: strOrNull(data.customerName),
    billing: billingOf(data.billingData),
    paymentForm: strOrNull(data.paymentForm),
    emailSentAt: strOrNull(data.emailSentAt),
  };
}

/** Una página del historial, del más reciente al más viejo (BILL-17: sin leer todo el historial en cada visita). */
export async function listInvoices(db: Firestore, after: string | null): Promise<{ rows: InvoiceRow[]; nextCursor: string | null }> {
  let query = db.collection(CFDI_INVOICES_COLLECTION).orderBy('invoicedAt', 'desc').limit(INVOICE_PAGE_SIZE + 1);
  if (after) query = query.startAfter(after);
  const snap = await query.get();
  const docs = snap.docs.slice(0, INVOICE_PAGE_SIZE);
  const rows = docs.map((d) => toInvoiceRow(d.id, d.data()));
  const nextCursor = snap.docs.length > INVOICE_PAGE_SIZE ? rows[rows.length - 1]?.invoicedAt || null : null;
  return { rows, nextCursor };
}

async function requireClient() {
  const facturapi = await getFacturapiClient();
  if (!facturapi.ok) {
    throw new InvoiceAdminError(
      facturapi.reason === 'test_key_blocked'
        ? 'La llave guardada es de pruebas y en producción no se usa. Guarda la llave live de Facturapi.'
        : 'Falta la llave de Facturapi en Configuración.'
    );
  }
  return facturapi.client;
}

export interface InvoiceActor {
  uid: string;
  name: string;
}

/**
 * Lleva a Firestore lo que dice Facturapi del CFDI: el índice, el ticket (lo que leen las guardas de cancelar orden y
 * venta, BILL-04) y la bitácora. Un CFDI cancelado entra a `canceledInvoiceIds` del ticket: así la siguiente clave de
 * idempotencia es otra.
 */
async function applyInvoiceState(
  db: Firestore,
  invoiceId: string,
  current: Loose,
  invoice: StampedInvoice,
  audit: { actor: InvoiceActor; description: string; motive?: CancelMotive }
): Promise<InvoiceRow> {
  const now = new Date().toISOString();
  const canceled = invoice.status === 'canceled';
  // Un CFDI que falló nunca existió ante el SAT: el ticket se libera para otro intento con otra clave.
  const failed = invoice.status === 'failed';
  const indexPatch: Loose = {
    status: invoice.status || str(current.status),
    cancellationStatus: invoice.cancellationStatus || 'none',
    livemode: invoice.livemode,
    statusCheckedAt: now,
  };
  if (audit.motive) {
    indexPatch.cancellationMotive = audit.motive;
    indexPatch.cancellationRequestedAt = now;
    indexPatch.cancellationRequestedByUid = audit.actor.uid;
    indexPatch.cancellationRequestedByName = audit.actor.name;
  }
  if (canceled && !current.canceledAt) indexPatch.canceledAt = now;

  const batch = db.batch();
  const indexRef = db.collection(CFDI_INVOICES_COLLECTION).doc(invoiceId);
  batch.update(indexRef, indexPatch);
  const ticketCollection = current.ticketCollection === 'sales' ? 'sales' : 'serviceRecords';
  const ticketId = str(current.ticketId);
  if (ticketId) {
    const ticketRef = db.collection(ticketCollection).doc(ticketId);
    const ticket = await ticketRef.get();
    // Solo si el ticket sigue apuntando a este CFDI (no a uno posterior).
    if (ticket.exists && ticket.get('invoiceId') === invoiceId) {
      const ticketPatch: Loose = failed
        ? {
            invoiceId: FieldValue.delete(),
            invoiceStatus: FieldValue.delete(),
            invoiceCancellationStatus: FieldValue.delete(),
            invoicedAt: FieldValue.delete(),
            invoiceIdempotencyKey: FieldValue.delete(),
            failedInvoiceIds: FieldValue.arrayUnion(invoiceId),
          }
        : { invoiceStatus: indexPatch.status, invoiceCancellationStatus: indexPatch.cancellationStatus };
      if (canceled) ticketPatch.canceledInvoiceIds = FieldValue.arrayUnion(invoiceId);
      batch.update(ticketRef, ticketPatch);
    }
  }
  batch.create(db.collection('auditLogs').doc(), {
    actionType: audit.motive ? 'Cancelar' : 'Editar',
    description: audit.description,
    entityType: ticketCollection === 'sales' ? 'Venta' : 'Servicio',
    entityId: ticketId || invoiceId,
    userId: audit.actor.uid,
    userName: audit.actor.name,
    createdAt: now,
  });
  await batch.commit();
  return toInvoiceRow(invoiceId, { ...current, ...indexPatch, canceledAt: indexPatch.canceledAt ?? current.canceledAt });
}

async function readIndex(db: Firestore, invoiceId: string): Promise<Loose> {
  if (!SAFE_INVOICE_ID.test(invoiceId)) throw new InvoiceAdminError('Identificador de factura inválido.');
  const snap = await db.collection(CFDI_INVOICES_COLLECTION).doc(invoiceId).get();
  if (!snap.exists) throw new InvoiceAdminError('Esa factura no está en el historial.');
  return snap.data() ?? {};
}

const facturapiMessage = (error: unknown): string | null =>
  isFacturapiError(error) && error.status >= 400 && error.status < 500 ? error.message || null : null;

/**
 * Pide al SAT cancelar el CFDI (BILL-04). Puede quedar cancelado de inmediato o «pendiente» hasta que el receptor
 * acepte; mientras tanto el CFDI sigue vigente y la orden o venta no se puede cancelar.
 */
export async function cancelInvoice(db: Firestore, invoiceId: string, motive: CancelMotive, actor: InvoiceActor): Promise<InvoiceRow> {
  const current = await readIndex(db, invoiceId);
  const row = toInvoiceRow(invoiceId, current);
  if (!canRequestCancellation(row)) {
    throw new InvoiceAdminError(row.status === 'canceled' ? 'Esa factura ya está cancelada.' : 'Ya hay una solicitud de cancelación en curso: actualiza su estado.');
  }
  const client = await requireClient();
  let invoice: StampedInvoice;
  try {
    invoice = await cancelSatInvoice(client, invoiceId, motive);
  } catch (error) {
    const message = facturapiMessage(error);
    if (message) throw new InvoiceAdminError(message);
    throw error;
  }
  const outcome =
    invoice.status === 'canceled' ? 'quedó cancelado' : invoice.cancellationStatus === 'pending' ? 'espera que el receptor acepte la cancelación' : `quedó en ${invoice.status}/${invoice.cancellationStatus}`;
  return applyInvoiceState(db, invoiceId, current, invoice, {
    actor,
    motive,
    description: `Pidió cancelar el CFDI ${invoiceId} del ticket ${str(current.folio) || str(current.ticketId)} (motivo ${motive}): ${outcome}.`,
  });
}

/** Vuelve a consultar el CFDI en Facturapi (útil con una cancelación pendiente). */
export async function refreshInvoiceStatus(db: Firestore, invoiceId: string, actor: InvoiceActor): Promise<InvoiceRow> {
  const current = await readIndex(db, invoiceId);
  const client = await requireClient();
  return applyRefresh(db, client, invoiceId, current, await retrieveForAdmin(client, invoiceId), actor);
}

async function retrieveForAdmin(client: SatClient, invoiceId: string): Promise<StampedInvoice> {
  try {
    return await retrieveSatInvoice(client, invoiceId);
  } catch (error) {
    const message = facturapiMessage(error);
    if (message) throw new InvoiceAdminError(message);
    throw error;
  }
}

async function applyRefresh(
  db: Firestore,
  client: SatClient,
  invoiceId: string,
  current: Loose,
  invoice: StampedInvoice,
  actor: InvoiceActor
): Promise<InvoiceRow> {
  const row = await applyInvoiceState(db, invoiceId, current, invoice, {
    actor,
    description: `Actualizó el estado del CFDI ${invoiceId}: ${invoice.status} (cancelación: ${invoice.cancellationStatus}).`,
  });
  // Un CFDI que quedó «pending» al timbrar no se mandó por correo: se manda cuando ya es vigente.
  if (invoice.status === 'valid' && !current.emailSentAt && (await sendInvoiceByEmail(client, invoiceId))) {
    const emailSentAt = new Date().toISOString();
    await db.collection(CFDI_INVOICES_COLLECTION).doc(invoiceId).update({ emailSentAt });
    return { ...row, emailSentAt };
  }
  return row;
}

// ── Intentos de timbrado sin confirmar ───────────────────────────────────────

export interface ReconcileSummary {
  /** CFDI que sí se timbraron y ahora quedan registrados. */
  registered: number;
  /** Intentos sin CFDI: el ticket queda libre otra vez. */
  cleared: number;
  /** CFDI que estaban «pending» y ya tienen estado final. */
  refreshed: number;
  /** No se pudo consultar Facturapi o el intento sigue en curso: se reintenta después. */
  unresolved: number;
}

const ATTEMPT_SCAN_LIMIT = 50;

/**
 * Resuelve los tickets con `invoicingAttemptKey` (acta 014): busca en Facturapi el CFDI con su `external_id`; si existe
 * lo registra (aunque la orden o venta ya no sea facturable: el CFDI existe y hay que poder cancelarlo), si no, borra
 * la marca cuando ya es seguro (`attemptSettled`). Respeta el candado de un timbrado en curso. Después consulta los CFDI
 * en «pending».
 */
export async function reconcileInvoiceAttempts(db: Firestore, actor: InvoiceActor, now: Date = new Date()): Promise<ReconcileSummary> {
  const client = await requireClient();
  const summary: ReconcileSummary = { registered: 0, cleared: 0, refreshed: 0, unresolved: 0 };
  for (const collection of ['serviceRecords', 'sales'] as const) {
    const snap = await db.collection(collection).where('invoicingAttemptKey', '>', '').limit(ATTEMPT_SCAN_LIMIT).get();
    for (const doc of snap.docs) {
      const data = (doc.data() ?? {}) as Loose;
      const key = attemptKeyOf(data);
      const lock = data.invoicingLockAt as { toMillis?: () => number } | null | undefined;
      const lockedAt = typeof lock?.toMillis === 'function' ? lock.toMillis() : 0;
      if (!key || (lockedAt && now.getTime() - lockedAt < LOCK_TTL_MS)) {
        summary.unresolved++;
        continue;
      }
      const found: FoundTicket = { collection, ref: doc.ref, data };
      const lookup = await findSatInvoice(client, `${collection}/${doc.id}`, key);
      if (!lookup.ok) {
        summary.unresolved++;
        continue;
      }
      if (lookup.invoice?.livemode) {
        await persistInvoice({ db, found, invoice: lookup.invoice, customer: null, paymentForm: paymentFormForTicket(data), idempotencyKey: key, now, source: 'conciliacion' });
        await afterPersist(db, client, lookup.invoice, ticketTotalOf(data, collection));
        summary.registered++;
        continue;
      }
      // Sin CFDI real. Es definitivo con un CFDI de prueba, con uno fallido con esta clave (la ata) o pasado el plazo en
      // que Facturapi aún termina una petición cortada; antes de eso, «no encontrado» no prueba nada.
      const failedIds = lookup.failedIds;
      if (!lookup.invoice && !failedIds.length && !attemptSettled(data, now)) {
        summary.unresolved++;
        continue;
      }
      // Se libera solo si nadie tocó el intento entretanto (un reintento del portal renueva la hora o toma el candado).
      const attemptAt = data.invoicingAttemptAt ?? null;
      const cleared = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(doc.ref);
        const freshData = (fresh.data() ?? {}) as Loose;
        const freshLock = freshData.invoicingLockAt as { toMillis?: () => number } | null | undefined;
        const freshLockedAt = typeof freshLock?.toMillis === 'function' ? freshLock.toMillis() : 0;
        if (attemptKeyOf(freshData) !== key || (freshData.invoicingAttemptAt ?? null) !== attemptAt) return false;
        if (freshLockedAt && now.getTime() - freshLockedAt < LOCK_TTL_MS) return false;
        const patch: Loose = { invoicingLockAt: FieldValue.delete(), invoicingAttemptKey: FieldValue.delete(), invoicingAttemptAt: FieldValue.delete() };
        if (failedIds.length) patch.failedInvoiceIds = FieldValue.arrayUnion(...failedIds);
        tx.update(doc.ref, patch);
        return true;
      });
      if (cleared) summary.cleared++;
      else summary.unresolved++;
    }
  }
  // CFDI que quedaron «pending» (202): sin webhook, aquí se consultan; al quedar vigentes sale su correo.
  const pending = await db.collection(CFDI_INVOICES_COLLECTION).where('status', '==', 'pending').limit(ATTEMPT_SCAN_LIMIT).get();
  for (const doc of pending.docs) {
    try {
      const invoice = await retrieveForAdmin(client, doc.id);
      // Sigue en proceso: no se escribe nada (cada pulsación dejaría otra entrada de bitácora).
      if (invoice.status === 'pending') {
        summary.unresolved++;
        continue;
      }
      await applyRefresh(db, client, doc.id, doc.data() ?? {}, invoice, actor);
      summary.refreshed++;
    } catch (error) {
      console.error(`[facturacion] no se pudo consultar el CFDI ${doc.id}:`, error instanceof Error ? error.message.slice(0, 200) : 'error desconocido');
      summary.unresolved++;
    }
  }
  if (summary.registered || summary.cleared) {
    await db.collection('auditLogs').add({
      actionType: 'Editar',
      description: `Concilió intentos de facturación sin confirmar: ${summary.registered} CFDI registrados, ${summary.cleared} intentos sin CFDI liberados.`,
      entityType: 'Facturación',
      entityId: CFDI_INVOICES_COLLECTION,
      userId: actor.uid,
      userName: actor.name,
      createdAt: now.toISOString(),
    });
  }
  return summary;
}

// ── Llave de Facturapi ───────────────────────────────────────────────────────

export interface BillingConfigState {
  keyMode: FacturapiKeyMode | null;
  /** Una llave de pruebas solo sirve aquí (desarrollo o emuladores). */
  testKeysAllowed: boolean;
}

/** Nunca devuelve la llave: solo si hay una y de qué tipo. */
export async function readBillingConfig(db: Firestore): Promise<BillingConfigState> {
  const snap = await db.doc(BILLING_SETTINGS_DOC).get();
  return { keyMode: keyModeOf(snap.exists ? snap.get(BILLING_KEY_FIELD) : null), testKeysAllowed: testKeysAllowed() };
}

/** Guarda la llave (live, o de pruebas fuera de producción) y borra los campos viejos que ya no se usan (SEC-18, BILL-16). */
export async function saveBillingKey(db: Firestore, secretKey: string, actor: InvoiceActor): Promise<BillingConfigState> {
  const key = secretKey.trim();
  const mode = keyModeOf(key);
  if (!mode) throw new InvoiceAdminError('La llave debe empezar con sk_live_ (o sk_test_ para pruebas).');
  if (mode === 'test' && !testKeysAllowed()) throw new InvoiceAdminError('En producción solo se acepta la llave live (sk_live_).');
  const patch: Loose = { [BILLING_KEY_FIELD]: key, updatedAt: new Date().toISOString() };
  for (const field of OBSOLETE_BILLING_FIELDS) patch[field] = FieldValue.delete();
  await db.doc(BILLING_SETTINGS_DOC).set(patch, { merge: true });
  await db.collection('auditLogs').add({
    actionType: 'Editar',
    description: `Actualizó la llave de Facturapi (${mode === 'live' ? 'live' : 'de pruebas'}).`,
    entityType: 'Configuración',
    entityId: BILLING_SETTINGS_DOC,
    userId: actor.uid,
    userName: actor.name,
    createdAt: new Date().toISOString(),
  });
  return { keyMode: mode, testKeysAllowed: testKeysAllowed() };
}
