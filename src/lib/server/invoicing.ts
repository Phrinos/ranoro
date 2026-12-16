// src/lib/server/invoicing.ts
// Autofacturación de /facturar (CFDI 4.0 vía Facturapi): búsqueda del ticket (D35: la orden por el enlace de su portal,
// la venta por su folio y su monto), reglas, timbrado idempotente y registro. Las Server Actions de
// src/app/(public)/facturar/actions.ts solo leen los encabezados y llaman aquí. Los logs nunca llevan datos fiscales ni
// del cliente: solo ids y códigos.
import 'server-only';
import { FieldValue, type DocumentReference, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import { billingCustomerSchema, type BillingCustomer } from '@/lib/billing/customer-schema';
import {
  INVOICEABLE_STATUS,
  INVOICE_MESSAGES,
  invoicingDateOf,
  invoicingWindowError,
  type TicketCollection,
} from '@/lib/billing/policy';
import type { CreateInvoiceResult, FindTicketResult, PublicTicketSummary } from '@/lib/billing/portal';
import { createRateLimiter } from '@/lib/rate-limit';
import { round2 } from '@/lib/money';
import { isCurrentPublicLink } from '@/lib/public-service';
import { getWorkshopConfig } from '@/lib/workshop/server';
import { directReader, isSafePublicId, orderOfPublicCopy } from './public-service';
import { consumeSharedLimit, type SharedLimit } from './shared-rate-limit';
import {
  findSatInvoice,
  getFacturapiClient,
  idempotencyKeyFor,
  paymentFormForTicket,
  planInvoice,
  sendInvoiceByEmail,
  stampInvoice,
  ticketTotalOf,
  type InvoicePlan,
  type StampResult,
  type StampedInvoice,
} from './facturapi';

/** Índice de CFDI emitidos, con los datos fiscales del receptor. Solo servidor: sin regla (deny-by-default, BILL-07). */
export const CFDI_INVOICES_COLLECTION = 'cfdiInvoices';

/** Mientras Facturapi timbra (timeout de 25 s más la consulta tras un 409), nadie más timbra el mismo ticket. */
export const LOCK_TTL_MS = 90_000;

type Loose = Record<string, unknown>;

/** Error con un mensaje que sí se le puede mostrar al cliente; cualquier otro sale como genérico (BILL-24). */
export class InvoicingError extends Error {}

// ── Límite de intentos (por IP confiable, compartido entre instancias) ──────

const SEARCH_BY_IP: SharedLimit = { scope: 'facturar-ip', windowMs: 10 * 60_000, max: 15 };
const STAMP_BY_IP: SharedLimit = { scope: 'facturar-timbrar', windowMs: 10 * 60_000, max: 6 };
// Delante del compartido, por instancia y con tope de llaves: no escribe en Firestore por cada martillazo.
const allowLocal = createRateLimiter({ windowMs: 60_000, max: 10, maxKeys: 2_000 });

/**
 * Solo por IP (C1V-SEC-RL-01). Sin contador por folio (D35, R2): con llaves aleatorias no protege nada y dejaba a un
 * tercero bloquear el ticket de otro. Sin contador global: él mismo sería la forma de tumbar el portal (BILL-03, SEC-03).
 */
async function allowAttempt(db: Firestore, ip: string | null, limit: SharedLimit): Promise<boolean> {
  const ipKey = ip ?? 'sin-ip';
  if (!allowLocal(`${limit.scope}|${ipKey}`)) return false;
  return consumeSharedLimit(db, limit, ipKey);
}

// ── Búsqueda del ticket ──────────────────────────────────────────────────────

export interface FoundTicket {
  collection: TicketCollection;
  ref: DocumentReference;
  data: Loose;
}

/** Folio de venta = id de documento: letras, dígitos, «_» y «-» (sin «/» ni ids reservados de Firestore). */
const SAFE_FOLIO = /^[A-Za-z0-9_-]{3,60}$/;

export function cleanFolio(folio: unknown): string | null {
  const value = typeof folio === 'string' ? folio.trim() : '';
  if (!SAFE_FOLIO.test(value) || /^__.*__$/.test(value)) return null;
  return value;
}

export function cleanTotal(total: unknown): number | null {
  const value = typeof total === 'number' ? total : Number(total);
  return Number.isFinite(value) && value > 0 && value < 10_000_000 ? round2(value) : null;
}

const matchesTotal = (data: Loose, collection: TicketCollection, total: number) =>
  Math.abs(ticketTotalOf(data, collection) - total) < 0.005;

const asFound = (collection: TicketCollection, snap: DocumentSnapshot): FoundTicket => ({
  collection,
  ref: snap.ref,
  data: (snap.data() ?? {}) as Loose,
});

/** Lo que pidió el cliente, ya validado (D35). */
export type TicketLookup = { kind: 'link'; link: string } | { kind: 'folio'; folio: string; total: number };

/**
 * `{ link }` → orden por su enlace; `{ folio, total }` → venta. Un error de forma se contesta sin buscar nada; el de un
 * enlace dice lo mismo que un enlace que no existe.
 */
export function parseTicketQuery(raw: unknown): { ok: true; lookup: TicketLookup } | { ok: false; error: string } {
  const query = (raw && typeof raw === 'object' ? raw : {}) as Loose;
  if ('link' in query) {
    const link = typeof query.link === 'string' ? query.link.trim() : '';
    return isSafePublicId(link) ? { ok: true, lookup: { kind: 'link', link } } : { ok: false, error: INVOICE_MESSAGES.linkNotFound };
  }
  const folio = cleanFolio(query.folio);
  if (!folio) return { ok: false, error: 'Escribe el folio tal como aparece en tu ticket.' };
  const total = cleanTotal(query.total);
  if (total === null) return { ok: false, error: 'Escribe el monto total con IVA de tu ticket.' };
  return { ok: true, lookup: { kind: 'folio', folio, total } };
}

const notFoundMessage = (lookup: TicketLookup) => (lookup.kind === 'link' ? INVOICE_MESSAGES.linkNotFound : INVOICE_MESSAGES.notFound);

/**
 * La orden del enlace `/s/{link}`, con la misma regla que el portal del cliente: su copia pública existe y es el enlace
 * vigente de la orden (`isCurrentPublicLink`; una copia vieja guardada con el id de la orden ya no sirve).
 */
async function findOrderByLink(db: Firestore, link: string): Promise<FoundTicket | null> {
  const copy = await db.collection('publicServices').doc(link).get();
  if (!copy.exists) return null;
  const order = await orderOfPublicCopy(db, link, (copy.data() ?? {}) as Loose, directReader);
  if (!order || !isCurrentPublicLink(link, order.data())) return null;
  return asFound('serviceRecords', order);
}

/**
 * La venta cuyo id es ese folio (aleatorio: `RNR-` + 8 caracteres), con ese total exacto. Nunca lee órdenes: su folio
 * es consecutivo y el monto de promoción se adivina (D35); así la respuesta no revela si un folio de orden existe.
 */
async function findSaleByFolio(db: Firestore, folio: string, total: number): Promise<FoundTicket | null> {
  for (const id of new Set([folio, folio.toUpperCase()])) {
    const snap = await db.collection('sales').doc(id).get();
    if (snap.exists && matchesTotal(snap.data() ?? {}, 'sales', total)) return asFound('sales', snap);
  }
  return null;
}

export function findTicket(db: Firestore, lookup: TicketLookup): Promise<FoundTicket | null> {
  return lookup.kind === 'link' ? findOrderByLink(db, lookup.link) : findSaleByFolio(db, lookup.folio, lookup.total);
}

// ── Reglas ───────────────────────────────────────────────────────────────────

const isCanceledInvoice = (data: Loose) => data.invoiceStatus === 'canceled' || data.invoiceStatus === 'cancelled';

/** CFDI anteriores del ticket (cancelados o fallidos): cada uno ata su clave de idempotencia para siempre. */
export const priorInvoiceCount = (data: Loose): number =>
  (Array.isArray(data.canceledInvoiceIds) ? data.canceledInvoiceIds.length : 0) +
  (Array.isArray(data.failedInvoiceIds) ? data.failedInvoiceIds.length : 0);

/**
 * Intento de timbrado sin desenlace conocido (timeout, 5xx, 409 sin CFDI visible, registro fallido o proceso caído): la
 * clave con la que se pidió. Mientras exista, el CFDI puede existir en Facturapi; el siguiente intento lo busca antes
 * de volver a aplicar plazo y estado, y la orden o venta no se cancela (`hasActiveInvoice`).
 */
export const attemptKeyOf = (data: Loose): string | null =>
  typeof data.invoicingAttemptKey === 'string' && data.invoicingAttemptKey ? data.invoicingAttemptKey : null;

/**
 * Facturapi reserva una clave de idempotencia hasta 10 min después de una petición interrumpida y la termina aunque
 * nosotros ya no esperemos: antes de este plazo, no encontrar el CFDI no prueba que no se timbró.
 */
export const ATTEMPT_SETTLE_MS = 15 * 60_000;

/** ¿Ya pasó el plazo desde el último envío a Facturapi con la clave de la marca? Sin hora legible, sí. */
export function attemptSettled(data: Loose, now: Date): boolean {
  const at = typeof data.invoicingAttemptAt === 'string' ? Date.parse(data.invoicingAttemptAt) : Number.NaN;
  return !Number.isFinite(at) || now.getTime() - at >= ATTEMPT_SETTLE_MS;
}

/**
 * ¿Se puede timbrar hoy este ticket? Estado permitido, sin crédito, dentro del plazo y con conceptos que suman el
 * total. Lanza InvoicingError con el motivo. No mira si ya tiene CFDI: eso lo decide quien llama.
 */
export function assertInvoiceable(found: Pick<FoundTicket, 'collection' | 'data'>, now: Date): Extract<InvoicePlan, { ok: true }> {
  const { collection, data } = found;
  if (data.status === 'Cancelado') throw new InvoicingError(INVOICE_MESSAGES.cancelled);
  if (data.status !== INVOICEABLE_STATUS[collection]) throw new InvoicingError(INVOICE_MESSAGES.notInvoiceable);
  const plan = planInvoice(data, collection);
  if (!plan.ok && plan.code === 'CREDIT') throw new InvoicingError(INVOICE_MESSAGES.credit);
  const windowError = invoicingWindowError(invoicingDateOf(data, collection), now);
  if (windowError) throw new InvoicingError(windowError);
  if (!plan.ok) throw new InvoicingError(plan.message);
  return plan;
}

/** El folio que el cliente tiene impreso: el de la orden, o el id de la venta (como lo muestra el punto de venta). */
const folioOf = (found: FoundTicket) => {
  const folio = found.data.folio;
  if (typeof folio === 'string' && folio.trim()) return folio.trim();
  const id = found.ref.id;
  return found.collection === 'sales' && id.startsWith('RNR-') ? id : id.slice(-6).toUpperCase();
};

function summaryOf(found: FoundTicket, plan: InvoicePlan | null): PublicTicketSummary {
  const date = invoicingDateOf(found.data, found.collection);
  return {
    kind: found.collection === 'sales' ? 'sale' : 'service',
    folio: folioOf(found),
    date: date ? date.toISOString() : null,
    total: ticketTotalOf(found.data, found.collection),
    lines: plan && plan.ok ? plan.lines.map((l) => ({ description: l.description, amount: round2(l.price * l.quantity) })) : [],
    invoiced: typeof found.data.invoiceId === 'string' && found.data.invoiceId !== '',
  };
}

function publicError(error: unknown, where: string): string {
  if (error instanceof InvoicingError) return error.message;
  console.error(`[facturar] ${where}:`, error instanceof Error ? error.message.slice(0, 300) : 'error desconocido');
  return INVOICE_MESSAGES.generic;
}

// ── Buscar ───────────────────────────────────────────────────────────────────

/** Paso 1 del portal. Nunca devuelve el id del ticket ni datos del cliente: solo lo que el cliente ya tiene impreso. */
export async function findTicketForInvoice(params: { db: Firestore; query: unknown; ip: string | null; now?: Date }): Promise<FindTicketResult> {
  const now = params.now ?? new Date();
  try {
    const parsed = parseTicketQuery(params.query);
    if (!parsed.ok) return { success: false, error: parsed.error };

    const config = await getWorkshopConfig();
    if (!config.features.facturacion) return { success: false, error: INVOICE_MESSAGES.paused };

    if (!(await allowAttempt(params.db, params.ip, SEARCH_BY_IP))) {
      return { success: false, error: INVOICE_MESSAGES.tooManyAttempts };
    }

    const found = await findTicket(params.db, parsed.lookup);
    if (!found) return { success: false, error: notFoundMessage(parsed.lookup) };

    if (typeof found.data.invoiceId === 'string' && found.data.invoiceId) {
      if (isCanceledInvoice(found.data)) return { success: false, error: INVOICE_MESSAGES.previousCancelled };
      return { success: true, ticket: summaryOf(found, null) };
    }
    // Un intento sin desenlace se reanuda aunque ya pasó el plazo: el CFDI pudo quedar timbrado.
    if (attemptKeyOf(found.data)) return { success: true, ticket: summaryOf(found, planInvoice(found.data, found.collection)) };
    // BILL-23: la ventana, el estado y el crédito se avisan ya en la búsqueda, no hasta enviar los datos fiscales.
    const plan = assertInvoiceable(found, now);
    return { success: true, ticket: summaryOf(found, plan) };
  } catch (error) {
    return { success: false, error: publicError(error, 'búsqueda') };
  }
}

// ── Timbrar ──────────────────────────────────────────────────────────────────

const lockMillis = (value: unknown): number => {
  const v = value as { toMillis?: () => number } | null | undefined;
  return v && typeof v.toMillis === 'function' ? v.toMillis() : 0;
};

function fieldErrorsOf(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join('.');
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CLEAR_ATTEMPT = {
  invoicingLockAt: FieldValue.delete(),
  invoicingAttemptKey: FieldValue.delete(),
  invoicingAttemptAt: FieldValue.delete(),
};

export type InvoiceSource = 'portal' | 'conciliacion';

/**
 * Guarda el CFDI en el ticket y en el índice, con reintentos, y borra el candado y la marca de intento. Si aun así
 * falla, la marca se queda: el reintento del cliente (o la conciliación del panel) lo recupera por `external_id`
 * (SEC-02). Sin `customer` (CFDI recuperado), los datos fiscales salen del CFDI que ya existe.
 */
export async function persistInvoice(params: {
  db: Firestore;
  found: FoundTicket;
  invoice: StampedInvoice;
  customer: BillingCustomer | null;
  paymentForm: string;
  idempotencyKey: string;
  now: Date;
  source: InvoiceSource;
}): Promise<void> {
  const { db, found, invoice, customer, paymentForm, idempotencyKey, now, source } = params;
  const invoicedAt = now.toISOString();
  const billing = customer
    ? { rfc: customer.rfc, name: customer.name, email: customer.email, zip: customer.address.zip, taxSystem: customer.taxSystem, cfdiUse: customer.cfdiUse }
    : invoice.customer
      ? { rfc: invoice.customer.taxId, name: invoice.customer.legalName, email: invoice.customer.email, zip: invoice.customer.zip, taxSystem: invoice.customer.taxSystem, cfdiUse: null }
      : null;
  const ticketPatch = {
    invoiceId: invoice.id,
    invoiceStatus: invoice.status || 'valid',
    invoiceCancellationStatus: invoice.cancellationStatus || 'none',
    invoicedAt,
    invoiceIdempotencyKey: idempotencyKey,
    ...CLEAR_ATTEMPT,
  };
  const record = {
    invoiceId: invoice.id,
    uuid: invoice.uuid,
    status: invoice.status || 'valid',
    cancellationStatus: invoice.cancellationStatus || 'none',
    livemode: invoice.livemode,
    total: invoice.total,
    ticketCollection: found.collection,
    ticketId: found.ref.id,
    folio: folioOf(found),
    ticketTotal: ticketTotalOf(found.data, found.collection),
    customerName: typeof found.data.customerName === 'string' ? found.data.customerName : null,
    billingData: billing,
    paymentForm,
    paymentMethod: 'PUE',
    idempotencyKey,
    invoicedAt,
    source,
  };
  const description =
    source === 'portal'
      ? `Se timbró el CFDI ${invoice.id} del ticket ${folioOf(found)} desde el portal de facturación.`
      : `Se registró el CFDI ${invoice.id} del ticket ${folioOf(found)}, timbrado en un intento que no se pudo confirmar.`;
  let lastError: unknown = null;
  for (const wait of [0, 300, 1_200]) {
    if (wait) await sleep(wait);
    try {
      const batch = db.batch();
      batch.update(found.ref, ticketPatch);
      batch.set(db.collection(CFDI_INVOICES_COLLECTION).doc(invoice.id), record, { merge: true });
      batch.create(db.collection('auditLogs').doc(), {
        actionType: 'Crear',
        description,
        entityType: found.collection === 'sales' ? 'Venta' : 'Servicio',
        entityId: found.ref.id,
        userId: '',
        userName: source === 'portal' ? 'Cliente (portal de facturación)' : 'Sistema (conciliación de facturas)',
        createdAt: invoicedAt,
      });
      await batch.commit();
      return;
    } catch (error) {
      lastError = error;
    }
  }
  console.error(`[facturar] CFDI ${invoice.id} timbrado sin poder registrarlo en ${found.collection}/${found.ref.id}:`, lastError instanceof Error ? lastError.message.slice(0, 300) : 'error desconocido');
  throw new InvoicingError('Tu factura se timbró, pero no pudimos registrarla. Vuelve a intentarlo en un minuto: no se emitirá otra.');
}

/**
 * Después de registrar: manda el PDF y el XML (también al recuperar un CFDI, que nunca se envió) salvo que siga en
 * `pending`, y deja en el índice si el CFDI no suma lo mismo que el ticket. Devuelve si se envió el correo.
 */
export async function afterPersist(db: Firestore, client: Parameters<typeof sendInvoiceByEmail>[0], invoice: StampedInvoice, ticketTotal: number): Promise<boolean> {
  const patch: Loose = {};
  const emailSent = invoice.status === 'valid' ? await sendInvoiceByEmail(client, invoice.id) : false;
  if (emailSent) patch.emailSentAt = new Date().toISOString();
  if (Math.abs(invoice.total - ticketTotal) > 0.005) {
    console.error(`[facturar] CFDI ${invoice.id}: total ${invoice.total} distinto del ticket ${ticketTotal}.`);
    patch.totalMismatch = { cfdi: invoice.total, ticket: ticketTotal };
  }
  if (Object.keys(patch).length) {
    await db.collection(CFDI_INVOICES_COLLECTION).doc(invoice.id).update(patch).catch(() => undefined);
  }
  return emailSent;
}

const UNCONFIRMED = 'No pudimos confirmar tu factura con el servicio de facturación. Vuelve a intentarlo en unos minutos: no se emitirá otra.';

/** Paso 2 del portal: timbra el ticket de esa consulta (el enlace de la orden, o folio y monto de la venta), una vez. */
export async function createInvoiceForTicket(params: {
  db: Firestore;
  customer: unknown;
  query: unknown;
  ip: string | null;
  now?: Date;
}): Promise<CreateInvoiceResult> {
  const { db } = params;
  const now = params.now ?? new Date();
  // BILL-14, BILL-V02: los datos se validan ANTES de tomar el candado; nada inválido llega a Facturapi.
  const parsed = billingCustomerSchema.safeParse(params.customer);
  if (!parsed.success) {
    return { success: false, error: 'Revisa tus datos fiscales.', fieldErrors: fieldErrorsOf(parsed.error.issues) };
  }
  const customer = parsed.data;
  const ticketQuery = parseTicketQuery(params.query);
  if (!ticketQuery.ok) return { success: false, error: ticketQuery.error };
  const { lookup } = ticketQuery;

  let lockedRef: DocumentReference | null = null;
  let persisted = false;
  // true = se sabe que no quedó un CFDI vivo con la clave: se borra la marca de intento al soltar el candado.
  let settled = false;
  const failedInvoiceIds: string[] = [];
  try {
    // D16: con el flag apagado no se timbra, ni desde la pantalla ni llamando la acción. Lectura sin caché.
    const config = await getWorkshopConfig({ fresh: true });
    if (!config.features.facturacion) throw new InvoicingError(INVOICE_MESSAGES.paused);

    if (!(await allowAttempt(db, params.ip, STAMP_BY_IP))) throw new InvoicingError(INVOICE_MESSAGES.tooManyAttempts);

    const found = await findTicket(db, lookup);
    if (!found) throw new InvoicingError(notFoundMessage(lookup));

    const facturapi = await getFacturapiClient();
    if (!facturapi.ok) {
      console.error(`[facturar] sin cliente de Facturapi (${facturapi.reason}).`);
      throw new InvoicingError(INVOICE_MESSAGES.paused);
    }

    const guard = await db.runTransaction(async (tx) => {
      const snap = await tx.get(found.ref);
      if (!snap.exists) throw new InvoicingError(notFoundMessage(lookup));
      const data = (snap.data() ?? {}) as Loose;
      if (typeof data.invoiceId === 'string' && data.invoiceId) {
        if (isCanceledInvoice(data)) throw new InvoicingError(INVOICE_MESSAGES.previousCancelled);
        return { already: true as const, pending: data.invoiceStatus === 'pending' };
      }
      const locked = lockMillis(data.invoicingLockAt);
      if (locked && now.getTime() - locked < LOCK_TTL_MS) throw new InvoicingError(INVOICE_MESSAGES.inProgress);
      const current: FoundTicket = { ...found, data };
      const pendingKey = attemptKeyOf(data);
      if (pendingKey) {
        tx.update(found.ref, { invoicingLockAt: FieldValue.serverTimestamp() });
        return { already: false as const, current, plan: null, idempotencyKey: pendingKey };
      }
      const plan = assertInvoiceable(current, now);
      const idempotencyKey = idempotencyKeyFor(found.collection, found.ref.id, priorInvoiceCount(data));
      // La marca va ANTES de llamar a Facturapi: si el proceso muere a medio timbrado, el siguiente intento la ve.
      tx.update(found.ref, {
        invoicingLockAt: FieldValue.serverTimestamp(),
        invoicingAttemptKey: idempotencyKey,
        invoicingAttemptAt: now.toISOString(),
      });
      return { already: false as const, current, plan, idempotencyKey };
    });
    if (guard.already) return { success: true, alreadyInvoiced: true, testMode: false, emailSent: false, pending: guard.pending };
    lockedRef = found.ref;
    const externalId = `${found.collection}/${found.ref.id}`;

    let stamped: StampResult | null = null;
    let plan = guard.plan;
    if (!plan) {
      // Reanudación: primero el CFDI que pudo quedar timbrado; solo si no existe se vuelve a decidir con las reglas.
      const lookup = await findSatInvoice(facturapi.client, externalId, guard.idempotencyKey);
      if (!lookup.ok) throw new InvoicingError(UNCONFIRMED);
      if (lookup.invoice) stamped = { ok: true, invoice: lookup.invoice, recovered: true };
      else if (lookup.failedIds.length) stamped = { ok: false, code: 'KEY_FAILED', message: UNCONFIRMED, failedIds: lookup.failedIds };
      else {
        try {
          plan = assertInvoiceable(guard.current, now);
        } catch (error) {
          // Ya no se puede timbrar con esta clave sin riesgo de emitir algo prohibido. Pero Facturapi termina una
          // petición cortada por el timeout hasta 10 min después: antes de ese plazo «no encontrado» no es definitivo.
          if (attemptSettled(guard.current.data, now)) settled = true;
          else throw new InvoicingError(INVOICE_MESSAGES.inProgress);
          throw error;
        }
        // Mismo ticket, misma clave: si el intento anterior sigue en curso o ya timbró, Facturapi responde 409.
        await found.ref.update({ invoicingAttemptAt: now.toISOString() });
      }
    }
    if (!stamped) {
      if (!plan) throw new Error('sin plan de timbrado');
      stamped = await stampInvoice({
        client: facturapi.client,
        customer,
        lines: plan.lines,
        paymentForm: plan.paymentForm,
        externalId,
        idempotencyKey: guard.idempotencyKey,
      });
    }
    if (!stamped.ok) {
      // REJECTED: Facturapi no creó nada y la clave se puede reusar. KEY_FAILED: la clave quedó atada a un CFDI fallido;
      // el siguiente intento usa otra. Lo demás es dudoso: la marca se queda.
      if (stamped.code === 'REJECTED') settled = true;
      if (stamped.code === 'KEY_FAILED') {
        settled = true;
        failedInvoiceIds.push(...stamped.failedIds);
      }
      throw new InvoicingError(stamped.message);
    }
    const invoice = stamped.invoice;

    if (!invoice.livemode) {
      // Llave de pruebas (solo fuera de producción): el CFDI de prueba no se guarda en el ticket (BILL-V01). La clave
      // de idempotencia es por ambiente: no estorba a un CFDI real posterior.
      settled = true;
      if (facturapi.mode !== 'test') throw new Error(`CFDI ${invoice.id} sin livemode con llave live`);
      return { success: true, alreadyInvoiced: false, testMode: true, emailSent: await sendInvoiceByEmail(facturapi.client, invoice.id), pending: false };
    }
    if (invoice.status !== 'valid' && invoice.status !== 'pending') {
      // Falló el timbrado: la clave queda atada a ese recurso; el siguiente intento usa otra.
      settled = true;
      failedInvoiceIds.push(invoice.id);
      console.error(`[facturar] CFDI ${invoice.id} en estado ${invoice.status}.`);
      throw new InvoicingError(INVOICE_MESSAGES.generic);
    }

    await persistInvoice({
      db,
      found: guard.current,
      invoice,
      customer: stamped.recovered ? null : customer,
      paymentForm: plan ? plan.paymentForm : paymentFormForTicket(guard.current.data),
      idempotencyKey: guard.idempotencyKey,
      now,
      source: 'portal',
    });
    persisted = true;

    const emailSent = await afterPersist(db, facturapi.client, invoice, ticketTotalOf(guard.current.data, guard.current.collection));
    return { success: true, alreadyInvoiced: stamped.recovered, testMode: false, emailSent, pending: invoice.status === 'pending' };
  } catch (error) {
    return { success: false, error: publicError(error, 'timbrado') };
  } finally {
    // BILL-V02: cualquier salida sin CFDI registrado suelta el candado (también un error inesperado).
    if (lockedRef && !persisted) {
      const patch: Record<string, unknown> = settled ? { ...CLEAR_ATTEMPT } : { invoicingLockAt: FieldValue.delete() };
      if (failedInvoiceIds.length) patch.failedInvoiceIds = FieldValue.arrayUnion(...failedInvoiceIds);
      await lockedRef.update(patch).catch(() => undefined);
    }
  }
}
