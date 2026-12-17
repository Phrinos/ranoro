// «Cotiza con fotos» del lado del servidor (Corte 11): recibe la solicitud pública con su cuota, guarda las fotos en
// Storage con el Admin SDK y convierte una solicitud en cotización. Reciben el Firestore y el bucket para probarse contra
// los emuladores (tests/emulator/quote-requests.test.ts); las Server Actions autentican y las llaman.
import 'server-only';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { getStorage } from 'firebase-admin/storage';
import { nanoid } from 'nanoid';
import { mxDayKey } from '@/lib/date-mx';
import { cleanObjectForFirestore } from '@/lib/forms';
import { toPublicServiceData } from '@/lib/public-service';
import { assignServiceFolio } from '@/lib/server/service-orders';
import { quoteOrderFields, type PhotoAssignments } from '@/lib/quote-requests/order';
import type { QuoteFields } from '@/lib/quote-requests/schema';
import {
  PRIVACY_NOTICE_PATH,
  QUOTE_LIMITS,
  QUOTE_PHOTOS_PREFIX,
  QUOTE_REQUESTS_COLLECTION,
  applyQuoteQuota,
  refundQuoteQuota,
  isQuoteRequestStatus,
  photoExtension,
  sniffImageType,
  type QuotePhoto,
  type QuoteQuotaState,
  type QuoteRequest,
  type QuoteStatusLogEntry,
} from '@/lib/quote-requests/shared';

type Bucket = ReturnType<ReturnType<typeof getStorage>['bucket']>;

/** Error con un mensaje que sí se le puede mostrar a quien llamó; cualquier otro se reporta genérico. */
export class QuoteRequestError extends Error {}

/** Doc de la cuota del día: sin regla en firestore.rules (deny-by-default), solo lo toca el Admin SDK. */
export const QUOTE_QUOTA_DOC = 'quoteRequestQuota/current';

// ── Fotos ─────────────────────────────────────────────────────────────────────

export interface PreparedPhoto {
  bytes: Buffer;
  contentType: QuotePhoto['contentType'];
}

/** Archivos del FormData → fotos válidas (tipo real por sus bytes, tamaño por foto y total), o el aviso para el cliente. */
export async function prepareQuotePhotos(entries: ReadonlyArray<unknown>): Promise<PreparedPhoto[]> {
  const files = entries.filter((e): e is Blob => typeof Blob !== 'undefined' && e instanceof Blob && e.size > 0);
  if (files.length < QUOTE_LIMITS.minPhotos) throw new QuoteRequestError('Agrega al menos una foto del daño.');
  if (files.length > QUOTE_LIMITS.maxPhotos) throw new QuoteRequestError(`Puedes mandar hasta ${QUOTE_LIMITS.maxPhotos} fotos.`);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > QUOTE_LIMITS.maxTotalBytes) throw new QuoteRequestError('Las fotos pesan demasiado. Quita alguna e inténtalo de nuevo.');

  const photos: PreparedPhoto[] = [];
  for (const file of files) {
    if (file.size > QUOTE_LIMITS.maxPhotoBytes) throw new QuoteRequestError('Una de las fotos pesa demasiado. Quítala e inténtalo de nuevo.');
    const bytes = Buffer.from(await file.arrayBuffer());
    const contentType = sniffImageType(bytes);
    if (!contentType) throw new QuoteRequestError('Una de las fotos no se pudo leer. Prueba con otra foto.');
    photos.push({ bytes, contentType });
  }
  return photos;
}

// ── Cuota: por IP y global, por día de CDMX ──────────────────────────────────

/**
 * Cuenta la solicitud contra la cuota del día en una transacción (vale para todas las instancias). La IP no se guarda:
 * solo su hash con una sal que cambia cada día, así que el conteo de un día no se puede ligar al de otro.
 */
export async function reserveQuoteQuota(db: Firestore, ip: string | null, now: Date = new Date()): Promise<'ok' | 'ip' | 'global'> {
  const ref = db.doc(QUOTE_QUOTA_DOC);
  const dayKey = mxDayKey(now);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as (QuoteQuotaState & { salt?: string }) | undefined;
    const sameDay = data?.dayKey === dayKey && typeof data.salt === 'string';
    const salt = sameDay ? data!.salt! : randomBytes(16).toString('hex');
    const decision = applyQuoteQuota(sameDay ? data : null, dayKey, quotaIpKey(salt, ip));
    if (!decision.ok) return decision.reason;
    tx.set(ref, { ...decision.next, salt, updatedAt: FieldValue.serverTimestamp() });
    return 'ok';
  });
}

/**
 * Devuelve el cupo que tomó `reserveQuoteQuota` cuando la solicitud no se pudo guardar (falla de Storage o Firestore):
 * el cliente no pierde intentos por un error nuestro. Usa el mismo `now` que la reserva.
 */
export async function releaseQuoteQuota(db: Firestore, ip: string | null, now: Date): Promise<void> {
  const ref = db.doc(QUOTE_QUOTA_DOC);
  const dayKey = mxDayKey(now);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as (QuoteQuotaState & { salt?: string }) | undefined;
    if (!data || typeof data.salt !== 'string') return;
    const next = refundQuoteQuota(data, dayKey, quotaIpKey(data.salt, ip));
    if (next) tx.set(ref, { ...next, salt: data.salt, updatedAt: FieldValue.serverTimestamp() });
  });
}

function quotaIpKey(salt: string, ip: string | null): string {
  return createHash('sha256').update(`${salt}|${ip ?? 'sin-ip'}`).digest('hex').slice(0, 32);
}

// ── Alta de la solicitud ─────────────────────────────────────────────────────

/** Id determinista en Firestore a partir de la llave idempotente del intento (nunca se guarda la llave cruda). */
export function quoteRequestDocId(requestId: string): string {
  return `req_${createHash('sha256').update(requestId).digest('hex').slice(0, 24)}`;
}

/** ¿Esta llave idempotente ya creó su solicitud? Permite devolver ok sin reservar cupo ni volver a subir fotos. */
export async function quoteRequestExists(db: Firestore, requestId: string): Promise<boolean> {
  const snap = await db.collection(QUOTE_REQUESTS_COLLECTION).doc(quoteRequestDocId(requestId)).get();
  return snap.exists;
}

function isAlreadyExistsError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const err = e as { code?: unknown; message?: unknown };
  if (err.code === 6 || err.code === 'already-exists' || err.code === 'ALREADY_EXISTS') return true;
  return typeof err.message === 'string' && /ALREADY_EXISTS|already exists/i.test(err.message);
}

export interface CreateQuoteRequestResult {
  id: string;
  /** true si otro envío concurrente con el mismo `requestId` ya creó el documento. */
  alreadyCreated: boolean;
}

/**
 * Sube las fotos y crea `quoteRequests/{id}` en `nueva`. Con `requestId`, el id del documento es determinista y cada
 * intento sube bajo su propio prefijo: si dos envíos concurrentes chocan en `ref.create` (ALREADY_EXISTS), el segundo
 * borra solo sus archivos y devuelve `alreadyCreated: true` sin pisar al ganador. Si algo falla, borra lo subido.
 */
export async function createQuoteRequest(
  db: Firestore,
  bucket: Bucket,
  input: { fields: QuoteFields; photos: ReadonlyArray<PreparedPhoto>; now?: Date; requestId?: string | null },
): Promise<CreateQuoteRequestResult> {
  const now = input.now ?? new Date();
  const ref = input.requestId
    ? db.collection(QUOTE_REQUESTS_COLLECTION).doc(quoteRequestDocId(input.requestId))
    : db.collection(QUOTE_REQUESTS_COLLECTION).doc();

  if (input.requestId && (await ref.get()).exists) {
    return { id: ref.id, alreadyCreated: true };
  }

  const attempt = randomUUID().slice(0, 8);
  const uploaded: string[] = [];
  try {
    const photos: QuotePhoto[] = [];
    for (const [index, photo] of input.photos.entries()) {
      const path = `${QUOTE_PHOTOS_PREFIX}/${ref.id}/${attempt}-${index + 1}.${photoExtension(photo.contentType)}`;
      await bucket.file(path).save(photo.bytes, {
        resumable: false,
        contentType: photo.contentType,
        metadata: {
          contentType: photo.contentType,
          cacheControl: 'private, max-age=0',
          // Token propio y al azar: el staff lo obtiene con getDownloadURL (reglas: solo staff); nadie más lo conoce.
          metadata: { firebaseStorageDownloadTokens: randomUUID() },
        },
      });
      uploaded.push(path);
      photos.push({ path, contentType: photo.contentType, size: photo.bytes.length });
    }

    const doc: Omit<QuoteRequest, 'id'> & { id: string } = {
      id: ref.id,
      status: 'nueva',
      source: 'site',
      ...input.fields,
      photos,
      privacyConsentAt: now.toISOString(),
      privacyNoticePath: PRIVACY_NOTICE_PATH,
      statusLog: [{ status: 'nueva', at: now.toISOString(), byUid: '', byName: 'Cliente (sitio)' }],
    };
    await ref.create({ ...cleanObjectForFirestore(doc), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    return { id: ref.id, alreadyCreated: false };
  } catch (e) {
    await Promise.all(uploaded.map((path) => bucket.file(path).delete({ ignoreNotFound: true }).catch(() => undefined)));
    if (input.requestId && isAlreadyExistsError(e)) {
      return { id: ref.id, alreadyCreated: true };
    }
    throw e;
  }
}

// ── Conversión en cotización ─────────────────────────────────────────────────

/** Una conversión en curso bloquea otra durante este tiempo (doble clic, dos asesores a la vez). */
export const CONVERSION_LEASE_MS = 2 * 60_000;

export interface ConvertActor {
  uid: string;
  name: string;
  signatureDataUrl?: string | null;
}

export interface ConvertQuoteResult {
  serviceId: string;
  folio: string | null;
  alreadyConverted: boolean;
}

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Crea la orden de carrocería en `Cotizacion` con una partida por pieza y las fotos del cliente, y marca la solicitud
 * como convertida. Idempotente: una solicitud ya convertida devuelve su orden. En tres pasos para no dejar una orden
 * con fotos rotas: (1) aparta la conversión y el id de la orden, (2) copia las fotos a `service-photos/{orden}/` con un
 * token nuevo, (3) en una transacción crea la orden, su copia pública, la bitácora y cierra la solicitud. Al final pide
 * el folio RNR (si falla, el editor lo pide al abrir la orden).
 */
export async function convertQuoteRequest(
  db: Firestore,
  bucket: Bucket,
  actor: ConvertActor,
  input: { requestId: string; assignments: PhotoAssignments; now?: () => Date },
): Promise<ConvertQuoteResult> {
  const clock = input.now ?? (() => new Date());
  const requestRef = db.collection(QUOTE_REQUESTS_COLLECTION).doc(input.requestId);

  // (1) Apartar.
  const claim = await db.runTransaction(async (tx) => {
    const snap = await tx.get(requestRef);
    if (!snap.exists) throw new QuoteRequestError('La solicitud no existe.');
    const request = { ...(snap.data() as QuoteRequest), id: snap.id };
    if (request.status === 'convertida' && isNonEmptyString(request.serviceId)) {
      return { done: true as const, serviceId: request.serviceId };
    }
    if (!isQuoteRequestStatus(request.status)) throw new QuoteRequestError('La solicitud tiene un estado que no se reconoce.');
    const now = clock();
    const current = request.conversion;
    const leaseActive =
      current && isNonEmptyString(current.claimedAt) && now.getTime() - new Date(current.claimedAt).getTime() < CONVERSION_LEASE_MS;
    if (leaseActive && current.byUid !== actor.uid) {
      throw new QuoteRequestError('Otra persona está convirtiendo esta solicitud. Espera un momento y vuelve a abrirla.');
    }
    if (leaseActive) throw new QuoteRequestError('La conversión ya está en curso. Espera un momento y vuelve a abrir la solicitud.');
    const serviceId = isNonEmptyString(current?.serviceId) ? current.serviceId : db.collection('serviceRecords').doc().id;
    const claimedAt = now.toISOString();
    tx.update(requestRef, { conversion: { serviceId, claimedAt, byUid: actor.uid } });
    return { done: false as const, serviceId, claimedAt, request };
  });
  if (claim.done) return { serviceId: claim.serviceId, folio: await folioOf(db, claim.serviceId), alreadyConverted: true };

  const { serviceId, claimedAt, request } = claim;
  // Cada intento copia a nombres propios: si falla, borra solo lo suyo sin pisar las fotos de otro intento.
  const attempt = randomUUID().slice(0, 8);
  const copied: string[] = [];
  let convertedElsewhere: string | null = null;
  try {
    // (2) Fotos: se copian (no se mueven) para que la solicitud conserve las suyas.
    const photoUrls: string[] = [];
    for (const [index, photo] of (request.photos ?? []).entries()) {
      const [bytes] = await bucket.file(photo.path).download();
      const contentType = sniffImageType(bytes) ?? photo.contentType;
      const token = randomUUID();
      const dest = `service-photos/${serviceId}/solicitud-${attempt}-${index + 1}.${photoExtension(contentType)}`;
      copied.push(dest);
      await bucket.file(dest).save(bytes, {
        resumable: false,
        contentType,
        metadata: { contentType, metadata: { firebaseStorageDownloadTokens: token } },
      });
      photoUrls.push(quotePhotoDownloadUrl(bucket.name, dest, token));
    }

    // (3) Orden, copia pública, bitácora y cierre de la solicitud.
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(requestRef);
      const latest = snap.data() as QuoteRequest | undefined;
      if (!latest) throw new QuoteRequestError('La solicitud ya no existe.');
      if (latest.status === 'convertida') {
        convertedElsewhere = isNonEmptyString(latest.serviceId) ? latest.serviceId : null;
        if (!convertedElsewhere) throw new QuoteRequestError('La solicitud ya se convirtió. Vuelve a abrirla.');
        return;
      }
      if (latest.conversion?.serviceId !== serviceId || latest.conversion?.claimedAt !== claimedAt) {
        throw new QuoteRequestError('Otra persona tomó esta solicitud. Vuelve a abrirla.');
      }
      const orderRef = db.collection('serviceRecords').doc(serviceId);
      if ((await tx.get(orderRef)).exists) throw new Error(`La orden ${serviceId} ya existe.`);

      const now = clock();
      const publicId = nanoid(10);
      const fields = quoteOrderFields({
        request: { ...latest, id: requestRef.id },
        serviceId,
        publicId,
        photoUrls,
        assignments: input.assignments,
        advisor: { id: actor.uid, name: actor.name, signatureDataUrl: actor.signatureDataUrl ?? null },
        now,
      });
      const stamp = FieldValue.serverTimestamp();
      tx.create(orderRef, { ...cleanObjectForFirestore(fields), createdAt: stamp, updatedAt: stamp, folioPending: true });
      tx.set(db.collection('publicServices').doc(publicId), {
        ...cleanObjectForFirestore(toPublicServiceData(fields)),
        isPublic: true,
        createdAt: stamp,
        updatedAt: stamp,
      });
      const entry: QuoteStatusLogEntry = { status: 'convertida', at: now.toISOString(), byUid: actor.uid, byName: actor.name };
      tx.update(requestRef, {
        status: 'convertida',
        serviceId,
        convertedAt: now.toISOString(),
        convertedByUid: actor.uid,
        convertedByName: actor.name,
        conversion: FieldValue.delete(),
        statusLog: FieldValue.arrayUnion(entry),
        updatedAt: stamp,
      });
      tx.create(db.collection('auditLogs').doc(), {
        actionType: 'Crear',
        description: `Convirtió una solicitud de «Cotiza con fotos» en la cotización ${serviceId}.`,
        entityType: 'Servicio',
        entityId: serviceId,
        userId: actor.uid,
        userName: actor.name,
        createdAt: now.toISOString(),
      });
    });
  } catch (e) {
    // La orden no se creó: se borran las copias de este intento y se suelta el apartado (si sigue siendo nuestro),
    // conservando el id de la orden para que el reintento la use.
    await deleteFiles(bucket, copied);
    await db
      .runTransaction(async (tx) => {
        const snap = await tx.get(requestRef);
        const conversion = snap.get('conversion') as QuoteRequest['conversion'];
        if (snap.get('status') === 'convertida' || conversion?.claimedAt !== claimedAt) return;
        tx.update(requestRef, { 'conversion.claimedAt': FieldValue.delete(), 'conversion.byUid': FieldValue.delete() });
      })
      .catch(() => undefined);
    throw e;
  }

  // Otro intento ganó mientras copiábamos: sus fotos son las de la orden; las nuestras sobran.
  if (convertedElsewhere) {
    await deleteFiles(bucket, copied);
    return { serviceId: convertedElsewhere, folio: await folioOf(db, convertedElsewhere), alreadyConverted: true };
  }

  let folio: string | null = null;
  try {
    folio = await assignServiceFolio(db, serviceId);
  } catch (e) {
    console.error('[solicitudes] folio pendiente:', e instanceof Error ? e.message : String(e));
  }
  return { serviceId, folio, alreadyConverted: false };
}

async function deleteFiles(bucket: Bucket, paths: ReadonlyArray<string>): Promise<void> {
  await Promise.all(paths.map((path) => bucket.file(path).delete({ ignoreNotFound: true }).catch(() => undefined)));
}

async function folioOf(db: Firestore, serviceId: string): Promise<string | null> {
  const snap = await db.collection('serviceRecords').doc(serviceId).get();
  const folio = snap.get('folio');
  return isNonEmptyString(folio) ? folio : null;
}

/** URL de descarga con token, del emulador o de producción (la misma forma que `getDownloadURL` del cliente). */
export function quotePhotoDownloadUrl(bucketName: string, path: string, token: string): string {
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const origin = emulator ? `http://${emulator}` : 'https://firebasestorage.googleapis.com';
  return `${origin}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${encodeURIComponent(token)}`;
}
