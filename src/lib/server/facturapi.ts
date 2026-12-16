import 'server-only';
import Facturapi, { FacturapiError } from 'facturapi';
import { serviceLineOf } from '@/lib/bodywork';
import { getAdminDb } from '@/lib/firebaseAdmin';
import { IVA_RATE, round2, toNumber } from '@/lib/money';
import { isCreditSale } from '@/lib/pos/sale-math';
import type { BillingCustomer } from '@/lib/billing/customer-schema';
import type { CancelMotive } from '@/lib/billing/invoice-row';
import type { TicketCollection } from '@/lib/billing/policy';

// ── Credenciales ─────────────────────────────────────────────────────────────

export const BILLING_SETTINGS_DOC = 'settings/billing';
/**
 * Nombre histórico del campo: guarda LA llave secreta de Facturapi. `sk_live_` timbra de verdad; `sk_test_` solo se
 * acepta fuera de producción (desarrollo y emuladores) y lo que timbra nunca se guarda en el ticket (BILL-V01).
 */
export const BILLING_KEY_FIELD = 'liveSecretKey';
/** Campos viejos de settings/billing que ya no se usan (SEC-18, BILL-16): los borra scripts/sanear-facturacion.ts. */
export const OBSOLETE_BILLING_FIELDS = ['testSecretKey', 'facturapiUser', 'facturapiPass'] as const;

export type FacturapiKeyMode = 'live' | 'test';

export function keyModeOf(key: unknown): FacturapiKeyMode | null {
  const k = typeof key === 'string' ? key.trim() : '';
  if (/^sk_live_\S{8,}$/.test(k)) return 'live';
  if (/^sk_test_\S{8,}$/.test(k)) return 'test';
  return null;
}

/** Una llave de pruebas solo sirve en desarrollo o con emuladores; en producción nunca (SEC-01, WEB-V05). */
export function testKeysAllowed(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_USE_EMULATORS === '1';
}

export type FacturapiClientResult =
  | { ok: true; client: Facturapi; mode: FacturapiKeyMode }
  | { ok: false; reason: 'not_configured' | 'test_key_blocked' };

/** Sin llave válida no hay cliente ni modo simulado: nada se timbra ni se guarda (SEC-01, BILL-02). */
export async function getFacturapiClient(): Promise<FacturapiClientResult> {
  const snap = await getAdminDb().doc(BILLING_SETTINGS_DOC).get();
  const key = snap.exists ? String(snap.get(BILLING_KEY_FIELD) ?? '').trim() : '';
  const mode = keyModeOf(key);
  if (!mode) return { ok: false, reason: 'not_configured' };
  if (mode === 'test' && !testKeysAllowed()) return { ok: false, reason: 'test_key_blocked' };
  return { ok: true, client: new Facturapi(key), mode };
}

// ── Del ticket al CFDI (puro) ────────────────────────────────────────────────

type Loose = Record<string, unknown>;

const fold = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/** «Crédito» del taller (cuenta por cobrar), no la tarjeta de crédito. */
export const isStoreCredit = (method: unknown): boolean => fold(method) === 'credito';

/** Forma de pago del catálogo c_FormaPago del SAT para un método de cobro del taller. */
export function satPaymentFormOf(method: unknown): string {
  const m = fold(method);
  if (m.includes('transfer')) return '03';
  if (m.includes('debito')) return '28';
  if (m.includes('tarjeta') || m.includes('msi')) return '04';
  if (m.includes('cheque')) return '02';
  return '01';
}

const paymentsOf = (ticket: Loose): Loose[] =>
  Array.isArray(ticket.payments) ? (ticket.payments as unknown[]).filter((p): p is Loose => !!p && typeof p === 'object') : [];

const methodOf = (p: Loose): unknown => p.method ?? p.paymentMethod;

/** ¿Tiene parte a crédito del taller? Esa no se factura en línea: el CFDI saldría PUE sin estar pagado (BILL-09, D19). */
export function ticketHasStoreCredit(ticket: Loose, collection: TicketCollection): boolean {
  if (collection === 'sales' && isCreditSale(ticket)) return true;
  return paymentsOf(ticket).some((p) => isStoreCredit(methodOf(p))) || isStoreCredit(ticket.paymentMethod);
}

/**
 * Forma de pago del CFDI (PUE): la del método con más importe, contando el anticipo como un pago más. Con pagos mixtos
 * el SAT pide la del mayor importe; '99' solo vale con PPD (SEC-V02).
 */
export function paymentFormForTicket(ticket: Loose): string {
  const byForm = new Map<string, number>();
  for (const p of paymentsOf(ticket)) {
    const amount = toNumber(p.amount);
    if (amount <= 0) continue;
    const form = satPaymentFormOf(methodOf(p));
    byForm.set(form, round2((byForm.get(form) ?? 0) + amount));
  }
  let best: string | null = null;
  for (const [form, amount] of byForm) if (best === null || amount > (byForm.get(best) ?? 0)) best = form;
  return best ?? satPaymentFormOf(ticket.paymentMethod);
}

/** Total con IVA que pagó el cliente: el mismo que busca /facturar. */
export function ticketTotalOf(ticket: Loose, collection: TicketCollection): number {
  const raw = collection === 'sales' ? ticket.totalAmount ?? ticket.total : ticket.totalCost ?? ticket.total;
  return round2(toNumber(raw));
}

export interface InvoiceLine {
  description: string;
  quantity: number;
  /** Precio unitario con IVA incluido. */
  price: number;
  productKey: string;
  unitKey: string;
}

// Claves de c_ClaveProdServ (catCFDI 4.0 del SAT). Carrocería: 78181501 «Servicio de pintura o reparación de
// carrocerías de vehículos» («hojalatería y pintura»). Mecánica: 78181500 «Servicios de mantenimiento y reparación de
// vehículos». Mostrador: 01010101 «No existe en el catálogo», por pieza (H87). El contador las confirma antes de
// encender el flag (PIVOT-35), sobre todo las partidas de reemplazo de pieza, que son un bien y no un servicio.
const BODYWORK_PRODUCT_KEY = '78181501';
const SERVICE_PRODUCT_KEY = '78181500';
const SERVICE_UNIT_KEY = 'E48';
const SALE_PRODUCT_KEY = '01010101';
const SALE_UNIT_KEY = 'H87';

const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const clip = (s: string) => s.slice(0, 1000);

/**
 * Conceptos del CFDI con el precio con IVA (tax_included). Orden: una partida por trabajo con tratamiento y pieza
 * («Reparación y pintura — Cofre»), cantidad 1. Venta: cantidad real si el precio unitario cabe en centavos; si no,
 * un solo concepto con el importe de la línea, para que el CFDI sume lo mismo que el ticket (BILL-08).
 * Las líneas en cero no van (el SAT no las acepta) y no cambian el total.
 */
export function buildInvoiceLines(ticket: Loose, collection: TicketCollection): InvoiceLine[] {
  const lines: InvoiceLine[] = [];
  if (collection === 'serviceRecords') {
    const productKey = serviceLineOf(ticket) === 'bodywork' ? BODYWORK_PRODUCT_KEY : SERVICE_PRODUCT_KEY;
    const items = Array.isArray(ticket.serviceItems) ? (ticket.serviceItems as Loose[]) : [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      // Partidas legacy guardaban el precio en `price` (src/lib/service-record.ts hace lo mismo).
      const raw = item.sellingPrice === undefined || item.sellingPrice === null || item.sellingPrice === '' ? item.price : item.sellingPrice;
      const price = round2(toNumber(raw));
      if (price <= 0) continue;
      const parts = [text(item.name), text(item.itemName)].filter(Boolean);
      const unique = parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
      lines.push({
        description: clip(unique.join(' — ') || 'Servicio de reparación automotriz'),
        quantity: 1,
        price,
        productKey,
        unitKey: SERVICE_UNIT_KEY,
      });
    }
    return lines;
  }
  const items = Array.isArray(ticket.items) ? (ticket.items as Loose[]) : [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rawQty = toNumber(item.quantity);
    const quantity = rawQty > 0 ? rawQty : 1;
    const unitPrice = toNumber(item.unitPrice);
    const stored = item.total ?? item.totalPrice;
    const lineTotal = round2(stored === undefined || stored === null ? unitPrice * quantity : toNumber(stored));
    if (lineTotal <= 0) continue;
    const name = text(item.itemName) || text(item.name) || 'Producto';
    const unit = round2(lineTotal / quantity);
    const exact = Number.isInteger(quantity) && round2(unit * quantity) === lineTotal;
    lines.push(
      exact
        ? { description: clip(name), quantity, price: unit, productKey: SALE_PRODUCT_KEY, unitKey: SALE_UNIT_KEY }
        : { description: clip(`${name} (${quantity})`), quantity: 1, price: lineTotal, productKey: SALE_PRODUCT_KEY, unitKey: SALE_UNIT_KEY }
    );
  }
  return lines;
}

export const linesTotal = (lines: InvoiceLine[]): number => round2(lines.reduce((s, l) => s + round2(l.price * l.quantity), 0));

export type InvoicePlan =
  | { ok: true; lines: InvoiceLine[]; paymentForm: string; total: number }
  | { ok: false; code: 'NO_LINES' | 'TOTAL_MISMATCH' | 'CREDIT'; message: string };

/** Lo que se va a timbrar, o por qué no. El CFDI debe sumar exactamente lo que pagó el cliente (BILL-08). */
export function planInvoice(ticket: Loose, collection: TicketCollection): InvoicePlan {
  if (ticketHasStoreCredit(ticket, collection)) {
    return { ok: false, code: 'CREDIT', message: 'Las ventas a crédito no se facturan en línea. Solicita tu factura directamente en el taller.' };
  }
  const lines = buildInvoiceLines(ticket, collection);
  if (lines.length === 0) {
    return { ok: false, code: 'NO_LINES', message: 'El ticket no tiene conceptos con importe para facturar.' };
  }
  const total = ticketTotalOf(ticket, collection);
  if (Math.abs(linesTotal(lines) - total) > 0.005) {
    return {
      ok: false,
      code: 'TOTAL_MISMATCH',
      message: 'Los conceptos de este ticket no suman su total. Solicita tu factura directamente en el taller.',
    };
  }
  return { ok: true, lines, paymentForm: paymentFormForTicket(ticket), total };
}

/**
 * Clave de idempotencia de Facturapi (BILL-13, SEC-02): fija por ticket, así un reintento tras un timeout o tras
 * perder la respuesta responde 409 en vez de emitir un segundo CFDI. Cambia solo cuando el CFDI anterior quedó
 * cancelado o falló (la clave queda atada para siempre al recurso que produjo).
 */
export function idempotencyKeyFor(collection: TicketCollection, docId: string, priorInvoices: number): string {
  return `ranoro-${collection === 'sales' ? 'venta' : 'orden'}-${docId}-${Math.max(0, Math.trunc(priorInvoices))}`;
}

// ── Facturapi (red) ──────────────────────────────────────────────────────────

export interface StampedInvoice {
  id: string;
  uuid: string | null;
  status: string;
  cancellationStatus: string;
  total: number;
  livemode: boolean;
  verificationUrl: string | null;
  idempotencyKey: string | null;
  externalId: string | null;
  customer: { legalName: string; taxId: string; taxSystem: string; email: string; zip: string } | null;
}

export function toStampedInvoice(raw: unknown): StampedInvoice {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Loose;
  const c = (r.customer && typeof r.customer === 'object' ? r.customer : null) as Loose | null;
  const address = (c?.address && typeof c.address === 'object' ? c.address : {}) as Loose;
  return {
    id: String(r.id ?? ''),
    uuid: typeof r.uuid === 'string' ? r.uuid : null,
    status: String(r.status ?? ''),
    cancellationStatus: String(r.cancellation_status ?? 'none'),
    total: round2(toNumber(r.total)),
    livemode: r.livemode === true,
    verificationUrl: typeof r.verification_url === 'string' ? r.verification_url : null,
    idempotencyKey: typeof r.idempotency_key === 'string' ? r.idempotency_key : null,
    externalId: typeof r.external_id === 'string' ? r.external_id : null,
    customer: c
      ? {
          legalName: text(c.legal_name),
          taxId: text(c.tax_id),
          taxSystem: text(c.tax_system),
          email: text(c.email),
          zip: text(address.zip),
        }
      : null,
  };
}

/** Facturapi no acepta cancelar la petición: si tarda más, se deja de esperar y la clave de idempotencia cubre el reintento. */
export const FACTURAPI_TIMEOUT_MS = 25_000;

class FacturapiTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new FacturapiTimeout(`Facturapi no respondió en ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Un rechazo 400/422 habla del cliente solo si nombra un dato que él capturó (receptor). */
const RECEIVER_FIELD = /\b(rfc|tax[_ ]?id|tax[_ ]?system|legal[_ ]?name|zip|customer|receptor|r[eé]gimen|c[oó]digo postal|uso de cfdi|cfdi use|email|correo)\b/i;
/** Si además nombra al emisor (su RFC, razón social, certificados, series) es del taller aunque cite un campo del receptor. */
const ISSUER_MENTION = /\b(emisor|issuer|organizaci[oó]n|organization|certificado|certificate|csd|serie|series|folio)\b/i;

export type StampResult =
  | { ok: true; invoice: StampedInvoice; recovered: boolean }
  | { ok: false; code: 'IN_PROGRESS' | 'REJECTED' | 'TIMEOUT' | 'UNAVAILABLE'; message: string }
  /** La clave ya produjo un CFDI que falló: queda atada a él y hay que usar otra (los ids van a `failedInvoiceIds`). */
  | { ok: false; code: 'KEY_FAILED'; message: string; failedIds: string[] };

const isFacturapiError = (e: unknown): e is FacturapiError =>
  e instanceof FacturapiError || (!!e && typeof e === 'object' && typeof (e as { status?: unknown }).status === 'number' && 'message' in e);

/** Estados de un CFDI que cuentan como emitido (o por emitir) para la recuperación tras un 409. */
const LIVE_STATUSES = new Set(['valid', 'pending']);

/**
 * El CFDI que ya existe con ese `external_id`, de preferencia con esa clave de idempotencia (BILL-13), y los que esa
 * clave produjo y fallaron. ok:false = no se pudo consultar (no se sabe si existe).
 */
export async function findSatInvoice(
  client: Facturapi,
  externalId: string,
  idempotencyKey: string
): Promise<{ ok: true; invoice: StampedInvoice | null; failedIds: string[] } | { ok: false }> {
  try {
    const page = (await withTimeout(client.invoices.list({ external_id: externalId, limit: 20 }), FACTURAPI_TIMEOUT_MS)) as { data?: unknown[] };
    const found = (Array.isArray(page?.data) ? page.data : []).map(toStampedInvoice).filter((inv) => inv.id);
    const sameKey = found.filter((inv) => inv.idempotencyKey === idempotencyKey);
    const candidates = (sameKey.length ? sameKey : found).filter((inv) => LIVE_STATUSES.has(inv.status));
    const failedIds = sameKey.filter((inv) => inv.status === 'failed').map((inv) => inv.id);
    return { ok: true, invoice: candidates[0] ?? null, failedIds };
  } catch (error) {
    console.error('[facturapi] no se pudo consultar la factura por external_id:', error instanceof Error ? error.message : String(error));
    return { ok: false };
  }
}

export async function stampInvoice(params: {
  client: Facturapi;
  customer: BillingCustomer;
  lines: InvoiceLine[];
  paymentForm: string;
  externalId: string;
  idempotencyKey: string;
  timeoutMs?: number;
}): Promise<StampResult> {
  const { client, customer, lines, paymentForm, externalId, idempotencyKey } = params;
  const timeoutMs = params.timeoutMs ?? FACTURAPI_TIMEOUT_MS;
  try {
    const invoice = await withTimeout(
      client.invoices.create({
        type: 'I',
        // El receptor va en línea: no deja clientes huérfanos en Facturapi ni datos viejos de un cliente reutilizado (BILL-15).
        customer: {
          legal_name: customer.name,
          tax_id: customer.rfc,
          tax_system: customer.taxSystem,
          email: customer.email,
          address: { zip: customer.address.zip },
        },
        use: customer.cfdiUse,
        payment_form: paymentForm,
        payment_method: 'PUE',
        items: lines.map((l) => ({
          quantity: l.quantity,
          product: {
            description: l.description,
            product_key: l.productKey,
            unit_key: l.unitKey,
            price: l.price,
            // Los precios del taller incluyen el IVA del 16 %: Facturapi desglosa subtotal e IVA.
            tax_included: true,
            taxes: [{ type: 'IVA' as const, rate: IVA_RATE }],
          },
        })),
        external_id: externalId,
        idempotency_key: idempotencyKey,
      }),
      timeoutMs
    );
    return { ok: true, invoice: toStampedInvoice(invoice), recovered: false };
  } catch (error) {
    if (error instanceof FacturapiTimeout) {
      return { ok: false, code: 'TIMEOUT', message: 'El servicio de facturación tardó en responder. Espera un minuto y vuelve a intentarlo: no se duplicará tu factura.' };
    }
    if (isFacturapiError(error) && error.status === 409) {
      const existing = await findSatInvoice(client, externalId, idempotencyKey);
      if (existing.ok && existing.invoice) return { ok: true, invoice: existing.invoice, recovered: true };
      if (existing.ok && existing.failedIds.length) {
        return { ok: false, code: 'KEY_FAILED', message: 'No se pudo timbrar tu factura. Vuelve a intentarlo.', failedIds: existing.failedIds };
      }
      return { ok: false, code: 'IN_PROGRESS', message: 'Ya hay una factura en proceso para este ticket. Espera un minuto y vuelve a buscarlo.' };
    }
    if (isFacturapiError(error) && (error.status === 400 || error.status === 422)) {
      // Solo la validación del receptor le sirve al cliente (RFC, régimen, código postal…). 401, 402, 403 o 429 hablan
      // de la cuenta del taller: van al log, no al público; un 400 del emisor (su configuración fiscal, certificados,
      // series) tampoco: el cliente no puede corregirlo y revela datos del taller.
      const rejection = error.message ?? '';
      if (ISSUER_MENTION.test(rejection) || !RECEIVER_FIELD.test(rejection)) {
        console.error('[facturapi] rechazo que no es del receptor:', error.status, rejection.slice(0, 300));
        return { ok: false, code: 'REJECTED', message: 'No pudimos timbrar tu factura por un problema del taller. Pide tu factura directamente en el taller.' };
      }
      return { ok: false, code: 'REJECTED', message: error.message };
    }
    const detail = isFacturapiError(error) ? `${error.status} ${error.code ?? ''}`.trim() : '';
    console.error('[facturapi] error al timbrar:', detail, error instanceof Error ? error.message : String(error));
    return { ok: false, code: 'UNAVAILABLE', message: 'El servicio de facturación no está disponible. Inténtalo de nuevo en unos minutos.' };
  }
}

/** Manda PDF y XML al correo del receptor. Es de mejor esfuerzo: si falla, la factura ya está timbrada y guardada (BILL-06). */
export async function sendInvoiceByEmail(client: Facturapi, invoiceId: string): Promise<boolean> {
  try {
    await withTimeout(client.invoices.sendByEmail(invoiceId), FACTURAPI_TIMEOUT_MS);
    return true;
  } catch (error) {
    console.error('[facturapi] no se pudo enviar la factura por correo:', error instanceof Error ? error.message : String(error));
    return false;
  }
}

export async function cancelSatInvoice(client: Facturapi, invoiceId: string, motive: CancelMotive): Promise<StampedInvoice> {
  return toStampedInvoice(await withTimeout(client.invoices.cancel(invoiceId, { motive }), FACTURAPI_TIMEOUT_MS));
}

export async function retrieveSatInvoice(client: Facturapi, invoiceId: string): Promise<StampedInvoice> {
  return toStampedInvoice(await withTimeout(client.invoices.retrieve(invoiceId), FACTURAPI_TIMEOUT_MS));
}

export { isFacturapiError };
