"use server";

// «Cotiza con fotos» (D18): Server Action pública, sin login. Trampa para bots, límite de intentos por IP en memoria,
// validación con zod, fotos revisadas por sus bytes y cuota por IP y global del día en Firestore antes de guardar nada.
// Los logs nunca llevan datos del cliente: solo el id de la solicitud y conteos.
import { headers } from "next/headers";
import { getAdminBucket, getAdminDb } from "@/lib/firebaseAdmin";
import { createRateLimiter } from "@/lib/rate-limit";
import {
  QuoteRequestError,
  createQuoteRequest,
  prepareQuotePhotos,
  quoteRequestDocId,
  quoteRequestExists,
  releaseQuoteQuota,
  reserveQuoteQuota,
} from "@/lib/server/quote-requests";
import { quoteFieldErrors, quoteFieldsFromFormData, quoteFieldsSchema } from "@/lib/quote-requests/schema";
import { clientIpFromForwardedFor } from "@/lib/client-ip";
import {
  QUOTE_FORM_FIELDS,
  QUOTE_LIMITS,
  normalizeQuoteRequestId,
  type SubmitQuoteResult,
} from "@/lib/quote-requests/shared";

// Antes de leer las fotos o tocar Firestore: corta a quien martilla el formulario (también con envíos inválidos).
const allowAttempt = createRateLimiter({ windowMs: 10 * 60_000, max: 8, maxKeys: 2_000 });

const GENERIC_ERROR = "No pudimos enviar tu solicitud. Inténtalo de nuevo en unos minutos o escríbenos por correo.";

export async function submitQuoteRequest(form: FormData): Promise<SubmitQuoteResult> {
  try {
    if (!(form instanceof FormData)) return { ok: false, error: GENERIC_ERROR };

    // Un bot llena el campo invisible o envía en un instante: se le contesta como si todo saliera bien.
    const honeypot = form.get(QUOTE_FORM_FIELDS.honeypot);
    const elapsed = Number(form.get(QUOTE_FORM_FIELDS.elapsedMs));
    if ((typeof honeypot === "string" && honeypot.trim() !== "") || !Number.isFinite(elapsed) || elapsed < QUOTE_LIMITS.minFillMs) {
      return { ok: true };
    }

    const forwardedFor = (await headers()).get("x-forwarded-for");
    const ip = clientIpFromForwardedFor(forwardedFor);
    if (!allowAttempt(ip ?? "sin-ip")) {
      return { ok: false, error: "Hiciste demasiados intentos en poco tiempo. Espera unos minutos e inténtalo de nuevo." };
    }

    const parsed = quoteFieldsSchema.safeParse(quoteFieldsFromFormData(form));
    if (!parsed.success) {
      return { ok: false, error: "Revisa los campos marcados.", fieldErrors: quoteFieldErrors(parsed.error) };
    }

    let photos;
    try {
      photos = await prepareQuotePhotos(form.getAll(QUOTE_FORM_FIELDS.photos));
    } catch (e) {
      if (e instanceof QuoteRequestError) return { ok: false, error: e.message, fieldErrors: { photos: e.message } };
      throw e;
    }

    const requestId = normalizeQuoteRequestId(form.get(QUOTE_FORM_FIELDS.requestId));

    const db = getAdminDb();
    // Reintento tras corte de red (C19-COTIZA-REQID): si esta llave ya guardó su solicitud, responde ok sin cobrar otro
    // cupo ni volver a subir fotos.
    if (requestId && (await quoteRequestExists(db, requestId))) {
      console.info("[cotiza] reintento idempotente", { id: quoteRequestDocId(requestId) });
      return { ok: true };
    }

    const now = new Date();
    const quota = await reserveQuoteQuota(db, ip, now);
    if (quota === "ip") {
      return { ok: false, error: "Ya recibimos varias solicitudes desde tu conexión hoy. Si necesitas algo más, escríbenos por correo." };
    }
    if (quota === "global") {
      return { ok: false, error: "Hoy recibimos muchas solicitudes. Inténtalo mañana o escríbenos por correo." };
    }

    let created;
    try {
      created = await createQuoteRequest(db, getAdminBucket(), { fields: parsed.data, photos, now, requestId });
    } catch (e) {
      await releaseQuoteQuota(db, ip, now).catch(() => undefined);
      throw e;
    }
    if (created.alreadyCreated) {
      await releaseQuoteQuota(db, ip, now).catch(() => undefined);
      console.info("[cotiza] reintento concurrente idempotente", { id: created.id });
      return { ok: true };
    }
    // Cuántas entradas trae X-Forwarded-For (nunca las IP): con eso se confirma en producción de cuál sale la del cliente.
    const hops = forwardedFor ? forwardedFor.split(",").length : 0;
    console.info("[cotiza] solicitud recibida", { id: created.id, fotos: photos.length, xffEntradas: hops });
    return { ok: true };
  } catch (e) {
    // Mensajes de Firestore o Storage (rutas y códigos), nunca los campos del cliente.
    console.error("[cotiza] envío fallido:", e instanceof Error ? e.message.slice(0, 300) : "error desconocido");
    return { ok: false, error: GENERIC_ERROR };
  }
}
