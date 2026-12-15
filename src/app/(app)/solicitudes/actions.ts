// src/app/(app)/solicitudes/actions.ts
"use server";

import { z } from "zod";
import { BODY_PANELS } from "@/lib/bodywork";
import { getAdminBucket, getAdminDb } from "@/lib/firebaseAdmin";
import { AuthError, requireActionAuth } from "@/lib/server-auth";
import { roleHasPermission } from "@/lib/server/service-orders";
import { QuoteRequestError, convertQuoteRequest, type ConvertQuoteResult } from "@/lib/server/quote-requests";
import { QUOTE_LIMITS } from "@/lib/quote-requests/shared";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

const PANEL_IDS = BODY_PANELS.map((p) => p.id) as [string, ...string[]];

const convertSchema = z.object({
  requestId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,128}$/),
  assignments: z.array(z.enum(PANEL_IDS).nullable()).max(QUOTE_LIMITS.maxPhotos),
});

/**
 * «Convertir en cotización»: crea la orden de carrocería con las piezas y las fotos de la solicitud. Solo el staff con
 * services:create (las reglas no le dejan al Técnico leer solicitudes ni crear órdenes).
 */
export async function convertQuoteRequestAction(params: {
  idToken: string;
  requestId: string;
  assignments: Array<string | null>;
}): Promise<ActionResult<ConvertQuoteResult>> {
  try {
    const actor = await requireActionAuth(params.idToken, { minRole: "staff" });
    const db = getAdminDb();
    if (!(await roleHasPermission(db, actor.role, "services:create"))) {
      throw new AuthError(403, "Tu rol no puede crear cotizaciones.");
    }
    const input = convertSchema.parse({ requestId: params.requestId, assignments: params.assignments });
    const user = await db.collection("users").doc(actor.uid).get();
    const name = typeof user.get("name") === "string" && user.get("name").trim() ? String(user.get("name")).trim() : "Staff";
    const signature = user.get("signatureDataUrl");
    const result = await convertQuoteRequest(
      db,
      getAdminBucket(),
      { uid: actor.uid, name, signatureDataUrl: typeof signature === "string" ? signature : null },
      { requestId: input.requestId, assignments: input.assignments },
    );
    return { ok: true, data: result };
  } catch (e) {
    if (e instanceof AuthError || e instanceof QuoteRequestError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "La solicitud o las fotos no son válidas." };
    console.error("[solicitudes/actions] conversión fallida:", e instanceof Error ? e.message.slice(0, 300) : "error desconocido");
    return { ok: false, error: "No se pudo convertir la solicitud. Inténtalo de nuevo." };
  }
}
