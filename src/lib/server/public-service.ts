// src/lib/server/public-service.ts
// Lectura de la copia pública de una orden para el portal /s/[id], en el servidor (Admin SDK): la página la pinta en el
// HTML y el navegador no abre Firestore. Solo lectura; la copia la mantienen quienes escriben la orden (Corte 12).
import 'server-only';
import type { DocumentReference, DocumentSnapshot, Firestore, Query, QuerySnapshot } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebaseAdmin';
import { isCurrentPublicLink, toPublicServiceView, type PublicServiceView } from '@/lib/public-service';

/** Los publicId son nanoid(10) o el id de una orden vieja: letras, dígitos, «_» y «-». */
export const SAFE_PUBLIC_ID = /^[a-zA-Z0-9_-]{3,80}$/;

export function isSafePublicId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_PUBLIC_ID.test(value);
}

/** Cómo se lee: directo, o dentro de una transacción (las acciones del portal). */
export interface OrderReader {
  doc(ref: DocumentReference): Promise<DocumentSnapshot>;
  query(query: Query): Promise<QuerySnapshot>;
}

export const directReader: OrderReader = {
  doc: (ref) => ref.get(),
  query: (query) => query.get(),
};

/**
 * La orden de una copia pública: la que dice su `serviceId`; si la copia no lo trae (en producción 272 copias vigentes
 * no lo tienen, medido el 15-dic-2026), la única orden cuyo `publicId` es el enlace; si no hay, la orden con ese mismo id
 * (órdenes viejas sin `publicId`). null si no existe o si varias órdenes comparten el enlace.
 */
export async function orderOfPublicCopy(
  db: Firestore,
  linkId: string,
  copy: Record<string, unknown>,
  read: OrderReader,
): Promise<DocumentSnapshot | null> {
  const orders = db.collection('serviceRecords');
  if (isSafePublicId(copy.serviceId)) {
    const snap = await read.doc(orders.doc(copy.serviceId));
    return snap.exists ? snap : null;
  }
  const byLink = await read.query(orders.where('publicId', '==', linkId).limit(2));
  if (byLink.size === 1) return byLink.docs[0];
  if (byLink.size > 1) return null;
  const own = await read.doc(orders.doc(linkId));
  return own.exists ? own : null;
}

/**
 * La orden como la ve el cliente, o null si el enlace no corresponde a ninguna o ya no es el vigente de su orden
 * (`isCurrentPublicLink`). Un error de lectura se propaga.
 */
export async function getPublicService(publicId: string): Promise<PublicServiceView | null> {
  if (!isSafePublicId(publicId)) return null;
  const db = getAdminDb();
  const snap = await db.collection('publicServices').doc(publicId).get();
  if (!snap.exists) return null;
  const data = (snap.data() ?? {}) as Record<string, unknown>;
  const order = await orderOfPublicCopy(db, publicId, data, directReader);
  if (!order || !isCurrentPublicLink(publicId, order.data())) return null;
  return toPublicServiceView(snap.id, { ...data, serviceId: order.id });
}
