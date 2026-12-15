// src/lib/services/quote-request.service.ts
// Buzón de «Cotiza con fotos» (Corte 11) con el SDK del cliente: el staff lista, abre y cambia el estado a mano
// (firestore.rules solo le deja status, statusLog y quién). Crear y convertir son del servidor (Admin SDK).
import {
  arrayUnion,
  collection,
  doc,
  getCountFromServer,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { db, storage } from '../firebaseClient';
import { logAudit } from './admin.service';
import {
  QUOTE_REQUESTS_COLLECTION,
  QUOTE_STATUS_LABELS,
  canChangeQuoteStatus,
  type ManualQuoteStatus,
  type QuoteRequest,
  type QuoteRequestStatus,
  type QuoteStatusLogEntry,
} from '../quote-requests/shared';

/** Cuántas trae cada pestaña del buzón (las más recientes primero). */
export const QUOTE_INBOX_PAGE = 100;

const toRequest = (id: string, data: Record<string, unknown>): QuoteRequest => ({ ...(data as QuoteRequest), id });

/** Solicitudes de un estado, en vivo y de la más reciente a la más vieja. */
const onQuoteRequestsUpdate = (
  status: QuoteRequestStatus,
  callback: (requests: QuoteRequest[]) => void,
  onError?: (error: unknown) => void,
): (() => void) => {
  if (!db) return () => {};
  const q = query(
    collection(db, QUOTE_REQUESTS_COLLECTION),
    where('status', '==', status),
    orderBy('createdAt', 'desc'),
    limit(QUOTE_INBOX_PAGE),
  );
  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => toRequest(d.id, d.data()))),
    (error) => {
      console.error('[solicitudes] error al escuchar el buzón:', error.message);
      onError?.(error);
    },
  );
};

/** Para el contador del menú (lo cablea el carril dueño del menú, Corte 13): cuántas siguen en «nueva». */
const countNewQuoteRequests = async (): Promise<number> => {
  if (!db) return 0;
  const snap = await getCountFromServer(query(collection(db, QUOTE_REQUESTS_COLLECTION), where('status', '==', 'nueva')));
  return snap.data().count;
};

const getQuoteRequest = async (id: string): Promise<QuoteRequest | null> => {
  if (!db) throw new Error('Database not initialized.');
  const snap = await getDoc(doc(db, QUOTE_REQUESTS_COLLECTION, id));
  return snap.exists() ? toRequest(snap.id, snap.data()) : null;
};

const onQuoteRequestUpdate = (
  id: string,
  callback: (request: QuoteRequest | null) => void,
  onError?: (error: unknown) => void,
): (() => void) => {
  if (!db) return () => {};
  return onSnapshot(
    doc(db, QUOTE_REQUESTS_COLLECTION, id),
    (snap) => callback(snap.exists() ? toRequest(snap.id, snap.data()) : null),
    (error) => {
      console.error('[solicitudes] error al escuchar la solicitud:', error.message);
      onError?.(error);
    },
  );
};

export class QuoteStatusError extends Error {}

/**
 * Cambia el estado a mano (nueva, contactada o descartada) y anexa la entrada a `statusLog`, en una transacción para
 * no pisar a otro asesor. Una solicitud convertida ya no se mueve.
 */
const setQuoteRequestStatus = async (
  id: string,
  status: ManualQuoteStatus,
  actor: { id: string; name: string },
  note?: string,
): Promise<void> => {
  if (!db) throw new Error('Database not initialized.');
  const firestore = db;
  const requestRef = doc(firestore, QUOTE_REQUESTS_COLLECTION, id);
  const cleanNote = note?.trim().slice(0, 300) || undefined;
  await runTransaction(firestore, async (tx) => {
    const snap = await tx.get(requestRef);
    if (!snap.exists()) throw new QuoteStatusError('La solicitud ya no existe.');
    const current = snap.get('status');
    if (!canChangeQuoteStatus(current, status)) {
      throw new QuoteStatusError(
        current === 'convertida' ? 'Esta solicitud ya se convirtió en cotización.' : 'La solicitud ya está en ese estado.',
      );
    }
    const entry: QuoteStatusLogEntry = {
      status,
      at: new Date().toISOString(),
      byUid: actor.id,
      byName: actor.name,
      ...(cleanNote ? { note: cleanNote } : {}),
    };
    tx.update(requestRef, {
      status,
      statusLog: arrayUnion(entry),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.id,
      updatedByName: actor.name,
    });
  });
  await logAudit('Editar', `Solicitud de «Cotiza con fotos» marcada como ${QUOTE_STATUS_LABELS[status].toLowerCase()}.`, {
    entityType: 'Solicitud',
    entityId: id,
    userName: actor.name,
  });
};

/** URL de descarga de una foto de la solicitud (storage.rules: solo staff). */
const quotePhotoUrl = async (path: string): Promise<string> => {
  if (!storage) throw new Error('Storage no disponible.');
  return getDownloadURL(ref(storage, path));
};

export const quoteRequestService = {
  onQuoteRequestsUpdate,
  onQuoteRequestUpdate,
  getQuoteRequest,
  countNewQuoteRequests,
  setQuoteRequestStatus,
  quotePhotoUrl,
};
