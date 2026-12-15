// src/app/(app)/servicios/actions.ts
"use server";

import { z } from "zod";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { AuthError, requireActionAuth } from "@/lib/server-auth";
import { isTechnicianRole } from "@/lib/service-permissions";
import { ServiceStateError, type ServicePayload } from "@/lib/service-record";
import {
  assignServiceFolio,
  roleHasPermission,
  saveServiceAsTechnician,
  type TechnicianSaveResult,
} from "@/lib/server/service-orders";

// En producción Next no deja pasar el mensaje de un error lanzado: las acciones devuelven el aviso en el resultado.
export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

const serviceIdSchema = z.string().trim().min(1).max(200);

function failure(e: unknown, fallback: string): { ok: false; error: string } {
  if (e instanceof AuthError || e instanceof ServiceStateError) return { ok: false, error: e.message };
  console.error("[servicios/actions]", e instanceof Error ? e.message : e);
  return { ok: false, error: fallback };
}

/** Folio RNR de una orden nueva o abierta sin folio (el editor lo pide al crearla y, si falta, al abrirla). */
export async function assignServiceFolioAction(params: {
  idToken: string;
  serviceId: string;
}): Promise<ActionResult<{ folio: string | null }>> {
  try {
    await requireActionAuth(params.idToken, { minRole: "staff" });
    const serviceId = serviceIdSchema.parse(params.serviceId);
    return { ok: true, data: { folio: await assignServiceFolio(getAdminDb(), serviceId) } };
  } catch (e) {
    return failure(e, "No se pudo asignar el folio de la orden.");
  }
}

const payloadSchema = z.record(z.string(), z.unknown());
const technicianSaveSchema = z.object({
  serviceId: serviceIdSchema,
  local: payloadSchema,
  base: payloadSchema.nullable(),
  mode: z.enum(["autosave", "explicit"]),
});

/** Guardado del Técnico: solo sus campos (TECHNICIAN_FIELDS), con el permiso services:edit de su rol. */
export async function saveServiceAsTechnicianAction(params: {
  idToken: string;
  serviceId: string;
  local: ServicePayload;
  base: ServicePayload | null;
  mode: "autosave" | "explicit";
}): Promise<ActionResult<TechnicianSaveResult>> {
  try {
    const actor = await requireActionAuth(params.idToken, { minRole: "any" });
    if (!isTechnicianRole(actor.role)) throw new AuthError(403, "Este guardado es solo para el rol Técnico.");
    const db = getAdminDb();
    if (!(await roleHasPermission(db, actor.role, "services:edit"))) {
      throw new AuthError(403, "Tu rol no puede modificar órdenes.");
    }
    const input = technicianSaveSchema.parse({
      serviceId: params.serviceId,
      local: params.local,
      base: params.base,
      mode: params.mode,
    });
    const result = await saveServiceAsTechnician(db, { uid: actor.uid }, {
      serviceId: input.serviceId,
      local: input.local as ServicePayload,
      base: input.base as ServicePayload | null,
      mode: input.mode,
    });
    return { ok: true, data: result };
  } catch (e) {
    return failure(e, "No se pudo guardar la orden.");
  }
}
