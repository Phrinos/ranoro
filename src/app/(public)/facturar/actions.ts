'use server';

import { createSatInvoice } from '@/lib/server/facturapi';
import { type BillingFormValues } from './components/billing-schema';
import type { SaleReceipt, ServiceRecord } from '@/types';
import { revalidatePath } from 'next/cache';
import { getAdminDb } from '@/lib/firebaseAdmin';
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { toZonedTime } from 'date-fns-tz';
import { endOfMonth } from 'date-fns';
import { isCreditSale } from '@/lib/pos/sale-math';

const LOCK_TTL_MS = 60_000;
const TZ = 'America/Mexico_City';
const MAX_HOURS_TO_INVOICE = 48;
// D19: una venta de mostrador con parte a crédito no se autofactura; la factura se pide en el taller.
const CREDIT_SALE_ERROR = 'Las ventas a crédito no se facturan en línea. Solicita tu factura directamente en el taller.';

// Rate-limit ligero en memoria por instancia para frenar enumeración en /facturar
const searchBuckets = new Map<string, { count: number; resetAt: number }>();
const SEARCH_WINDOW_MS = 60_000;
const SEARCH_MAX_PER_WINDOW = 20;

function checkSearchRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = searchBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    searchBuckets.set(key, { count: 1, resetAt: now + SEARCH_WINDOW_MS });
    return true;
  }
  if (bucket.count >= SEARCH_MAX_PER_WINDOW) return false;
  bucket.count += 1;
  return true;
}

function parseFirestoreDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'object') {
    const obj = val as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number') {
      const d = new Date(secs * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  return null;
}

function validateInvoicingWindow(ticketData: Record<string, unknown>): string | null {
  if (ticketData.status === 'Cancelado') {
    return 'No es posible facturar un ticket cancelado.';
  }

  const rawDate =
    ticketData.deliveryDateTime ??
    ticketData.saleDate ??
    ticketData.serviceDate ??
    ticketData.createdAt;
  const ticketDate = parseFirestoreDate(rawDate);
  if (!ticketDate) return null;

  const now = new Date();
  const hoursDiff = (now.getTime() - ticketDate.getTime()) / (1000 * 60 * 60);
  if (hoursDiff > MAX_HOURS_TO_INVOICE) {
    return 'El plazo máximo de 48 horas para facturar este ticket ha expirado.';
  }

  const nowMx = toZonedTime(now, TZ);
  const ticketMx = toZonedTime(ticketDate, TZ);
  const sameMonth =
    nowMx.getFullYear() === ticketMx.getFullYear() &&
    nowMx.getMonth() === ticketMx.getMonth();

  if (!sameMonth) {
    return 'Solo es posible facturar tickets emitidos dentro del mes en curso.';
  }

  const lastDayOfMonth = endOfMonth(nowMx).getDate();
  if (nowMx.getDate() === lastDayOfMonth && nowMx.getHours() >= 20) {
    return 'El horario límite de facturación de fin de mes (20:00 h CDMX) ha cerrado.';
  }

  return null;
}

/**
 * Server Action para timbrar una factura. Lee el ticket autoritativo desde Firestore,
 * valida reglas fiscales e idempotencia con lock transaccional y jamás escribe billingData
 * en la colección pública `publicServices`.
 */
export async function createInvoiceAction(
  customerData: BillingFormValues,
  ticketData: Pick<SaleReceipt | ServiceRecord, 'id'>
) {
  const docId = typeof ticketData?.id === 'string' ? ticketData.id.trim() : '';
  if (!docId || docId.includes('/') || docId.length > 100) {
    return { success: false, error: 'Ticket inválido (sin identificador válido).' };
  }

  const adminDb = getAdminDb();

  let primaryRef: DocumentReference | null = null;
  let primaryCollection: 'serviceRecords' | 'sales' | null = null;
  for (const coll of ['serviceRecords', 'sales'] as const) {
    const ref = adminDb.collection(coll).doc(docId);
    if ((await ref.get()).exists) {
      primaryRef = ref;
      primaryCollection = coll;
      break;
    }
  }

  if (!primaryRef || !primaryCollection) {
    return { success: false, error: 'No se encontró el ticket en el sistema.' };
  }

  try {
    // 1. Idempotencia + lectura autoritativa + lock atómico.
    const guard = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(primaryRef!);
      if (!snap.exists) {
        throw new Error('No se encontró el ticket en el sistema.');
      }
      const data = (snap.data() || {}) as Record<string, unknown>;
      if (data.invoiceId) {
        return {
          alreadyInvoiced: true as const,
          invoiceId: String(data.invoiceId),
          invoiceUrl: data.invoiceUrl ? String(data.invoiceUrl) : undefined,
          status: data.invoiceStatus ? String(data.invoiceStatus) : undefined,
        };
      }

      const windowError = validateInvoicingWindow(data);
      if (windowError) {
        throw new Error(windowError);
      }
      if (primaryCollection === 'sales' && isCreditSale(data)) {
        throw new Error(CREDIT_SALE_ERROR);
      }

      const lockField = data.invoicingLockAt as { toMillis?: () => number } | undefined;
      const lockMs = lockField?.toMillis ? lockField.toMillis() : 0;
      if (lockMs && Date.now() - lockMs < LOCK_TTL_MS) {
        throw new Error('Ya hay un timbrado en curso para este ticket. Espera unos segundos.');
      }

      tx.update(primaryRef!, { invoicingLockAt: FieldValue.serverTimestamp() });
      return { alreadyInvoiced: false as const, authoritativeData: data };
    });

    if (guard.alreadyInvoiced) {
      return {
        success: true,
        invoiceId: guard.invoiceId,
        invoiceUrl: guard.invoiceUrl,
        status: guard.status,
        error: undefined,
        alreadyInvoiced: true,
      };
    }

    // 2. Timbrar en el SAT usando EXCLUSIVAMENTE los datos autoritativos de Firestore.
    const response = await createSatInvoice({
      customer: {
        address: { zip: customerData.address.zip },
        name: customerData.name,
        email: customerData.email,
        rfc: customerData.rfc,
        taxSystem: customerData.taxSystem,
        cfdiUse: customerData.cfdiUse,
      },
      ticket: { id: docId, ...guard.authoritativeData },
    });

    if (!response?.success) {
      await primaryRef.update({ invoicingLockAt: FieldValue.delete() }).catch(() => {});
      throw new Error(response?.error || 'Error inesperado al timbrar la factura.');
    }

    const invoicedAt = new Date().toISOString();

    // 3. Persistir factura y datos fiscales SOLO en la colección privada principal.
    await primaryRef.update({
      invoiceId: response.invoiceId,
      invoiceUrl: response.invoiceUrl ?? null,
      invoiceStatus: response.status ?? 'valid',
      invoicedAt,
      billingData: customerData,
      invoicingLockAt: FieldValue.delete(),
    });

    // 4. Sincronizar estado de factura (SIN billingData/PII fiscal) en publicServices.
    if (primaryCollection === 'serviceRecords') {
      const publicId = String(guard.authoritativeData.publicId || docId);
      const publicRef = adminDb.collection('publicServices').doc(publicId);
      if ((await publicRef.get()).exists) {
        await publicRef.update({
          invoiceId: response.invoiceId,
          invoiceUrl: response.invoiceUrl ?? null,
          invoiceStatus: response.status ?? 'valid',
          invoicedAt,
        });
      }
    }

    revalidatePath('/facturacion');

    return response;
  } catch (error) {
    console.error('Error in createInvoiceAction:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Ocurrió un error al generar la factura.',
    };
  }
}

export async function findTicketAction(folio: string, total: number) {
  try {
    const cleanFolio = typeof folio === 'string' ? folio.trim() : '';
    if (!cleanFolio || cleanFolio.length > 60 || cleanFolio.includes('/')) {
      return { success: false, error: 'Folio inválido.' };
    }
    if (!Number.isFinite(total) || total <= 0) {
      return { success: false, error: 'Monto inválido.' };
    }
    if (!checkSearchRateLimit(cleanFolio.toUpperCase()) || !checkSearchRateLimit('__global__')) {
      return {
        success: false,
        error: 'Demasiados intentos en poco tiempo. Espera un minuto e inténtalo de nuevo.',
      };
    }

    const adminDb = getAdminDb();
    const collections = ['sales', 'serviceRecords', 'publicServices'] as const;
    let foundDoc: Record<string, unknown> | null = null;
    let foundDocId = '';
    let isSale = false;

    const checkTotal = (data: Record<string, unknown> | undefined) => {
      if (!data) return false;
      const recordTotal = Number(data.totalAmount ?? data.totalCost ?? data.total ?? 0);
      return Math.abs(recordTotal - total) < 0.01;
    };

    const resolveDoc = async (
      coll: (typeof collections)[number],
      docId: string,
      data: Record<string, unknown>
    ) => {
      if (coll === 'publicServices' && typeof data.serviceId === 'string' && data.serviceId) {
        const realSnap = await adminDb.collection('serviceRecords').doc(data.serviceId).get();
        if (realSnap.exists) {
          return {
            id: realSnap.id,
            data: (realSnap.data() || {}) as Record<string, unknown>,
            sale: false,
          };
        }
      }
      return { id: docId, data, sale: coll === 'sales' };
    };

    // 1. Buscar por ID exacto
    for (const coll of collections) {
      const docSnap = await adminDb.collection(coll).doc(cleanFolio).get();
      if (docSnap.exists && checkTotal(docSnap.data() as Record<string, unknown>)) {
        const resolved = await resolveDoc(
          coll,
          docSnap.id,
          docSnap.data() as Record<string, unknown>
        );
        foundDoc = resolved.data;
        foundDocId = resolved.id;
        isSale = resolved.sale;
        break;
      }
    }

    // 2. Buscar por publicId en serviceRecords
    if (!foundDoc) {
      const publicSnap = await adminDb
        .collection('serviceRecords')
        .where('publicId', '==', cleanFolio)
        .limit(5)
        .get();
      for (const docSnap of publicSnap.docs) {
        if (checkTotal(docSnap.data() as Record<string, unknown>)) {
          foundDoc = docSnap.data() as Record<string, unknown>;
          foundDocId = docSnap.id;
          isSale = false;
          break;
        }
      }
    }

    // 3. Buscar por folio
    if (!foundDoc) {
      const upperFolio = cleanFolio.toUpperCase();
      for (const coll of collections) {
        let qSnap = await adminDb
          .collection(coll)
          .where('folio', '==', cleanFolio)
          .limit(5)
          .get();
        if (qSnap.empty && cleanFolio !== upperFolio) {
          qSnap = await adminDb
            .collection(coll)
            .where('folio', '==', upperFolio)
            .limit(5)
            .get();
        }
        for (const docSnap of qSnap.docs) {
          if (checkTotal(docSnap.data() as Record<string, unknown>)) {
            const resolved = await resolveDoc(
              coll,
              docSnap.id,
              docSnap.data() as Record<string, unknown>
            );
            foundDoc = resolved.data;
            foundDocId = resolved.id;
            isSale = resolved.sale;
            break;
          }
        }
        if (foundDoc) break;
      }
    }

    if (!foundDoc) {
      return {
        success: false,
        error:
          'No se encontró ningún ticket con la información proporcionada. Por favor, verifique el folio y el monto exacto.',
      };
    }

    if (foundDoc.status === 'Cancelado') {
      return {
        success: false,
        error: 'Este ticket fue cancelado y no puede ser facturado.',
      };
    }

    if (isSale && isCreditSale(foundDoc)) {
      return { success: false, error: CREDIT_SALE_ERROR };
    }

    const toIso = (val: unknown) => parseFirestoreDate(val)?.toISOString() ?? null;

    // Devolver únicamente el resumen mínimo requerido por la UI (sin PII ni costos internos)
    if (isSale) {
      const sanitizedItems = Array.isArray(foundDoc.items)
        ? (foundDoc.items as Array<Record<string, unknown>>).map((it) => ({
            itemName: String(it.itemName || it.name || 'Producto'),
            quantity: Number(it.quantity) || 1,
            total: Number(it.total ?? it.totalPrice ?? 0),
          }))
        : [];

      return {
        success: true,
        ticket: {
          id: foundDocId,
          folio: foundDoc.folio ? String(foundDoc.folio) : foundDocId,
          saleDate: toIso(foundDoc.saleDate ?? foundDoc.createdAt),
          totalAmount: Number(foundDoc.totalAmount ?? foundDoc.total ?? 0),
          status: String(foundDoc.status ?? ''),
          invoiceId: foundDoc.invoiceId ? String(foundDoc.invoiceId) : undefined,
          invoiceUrl: foundDoc.invoiceUrl ? String(foundDoc.invoiceUrl) : undefined,
          items: sanitizedItems,
        },
      };
    }

    const sanitizedServiceItems = Array.isArray(foundDoc.serviceItems)
      ? (foundDoc.serviceItems as Array<Record<string, unknown>>).map((it) => ({
          name: String(it.name || it.itemName || 'Servicio'),
          sellingPrice: Number(it.sellingPrice ?? it.price ?? 0),
        }))
      : [];

    return {
      success: true,
      ticket: {
        id: foundDocId,
        folio: foundDoc.folio ? String(foundDoc.folio) : foundDocId,
        serviceDate: toIso(foundDoc.serviceDate ?? foundDoc.createdAt),
        deliveryDateTime: toIso(foundDoc.deliveryDateTime),
        totalCost: Number(foundDoc.totalCost ?? foundDoc.total ?? 0),
        status: String(foundDoc.status ?? ''),
        invoiceId: foundDoc.invoiceId ? String(foundDoc.invoiceId) : undefined,
        invoiceUrl: foundDoc.invoiceUrl ? String(foundDoc.invoiceUrl) : undefined,
        serviceItems: sanitizedServiceItems,
      },
    };
  } catch (error) {
    console.error('Error in findTicketAction:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Ocurrió un error al buscar el ticket.',
    };
  }
}
