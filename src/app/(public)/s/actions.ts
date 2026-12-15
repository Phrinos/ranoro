// src/app/(public)/s/actions.ts
"use server";

import { getAdminDb, serverTimestamp } from "@/lib/firebaseAdmin";
import { computeServicePromise, shouldFixPromise } from "@/lib/service-promise";
import { getWorkshopConfig } from "@/lib/workshop/server";
import type { ServiceRecord } from "@/types";

type DataResult<T> = { data: T | null; error: string | null };
type ActionResult = { success: boolean; error?: string };

const SAFE_PUBLIC_ID = /^[a-zA-Z0-9_-]{3,80}$/;
const SIGNATURE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_SIGNATURE_LENGTH = 500_000;

function serializeData(obj: unknown): any {
  return JSON.parse(JSON.stringify(obj));
}

function assertValidPublicId(publicId: string): string {
  const clean = typeof publicId === "string" ? publicId.trim() : "";
  if (!SAFE_PUBLIC_ID.test(clean)) {
    throw new Error("Identificador de servicio inválido.");
  }
  return clean;
}

export async function getPublicServiceData(publicId: string): Promise<DataResult<ServiceRecord>> {
  const asText = (v: unknown) => (v == null ? null : String(v).trim() || null);

  try {
    const cleanId = assertValidPublicId(publicId);
    const db = getAdminDb();
    const publicRef = db.collection("publicServices").doc(cleanId);
    const publicSnap = await publicRef.get();
    if (!publicSnap.exists) {
      return { data: null, error: "El servicio no fue encontrado o el enlace es incorrecto." };
    }

    const pub = publicSnap.data() as Record<string, unknown>;

    const hasPhone = !!asText(pub.customerPhone);
    const hasAdvisorSig = !!asText(pub.serviceAdvisorSignatureDataUrl);

    if (hasPhone && hasAdvisorSig) {
      return serializeData({ data: { ...pub, id: publicSnap.id }, error: null });
    }

    const serviceId = asText(pub.serviceId) ?? cleanId;
    const mainSnap = await db.collection("serviceRecords").doc(serviceId).get();
    const main = mainSnap.exists ? (mainSnap.data() as Record<string, any>) : null;

    const phone =
      asText(pub.customerPhone) ??
      asText(main?.customerPhone) ??
      asText(main?.customer?.phone) ??
      asText(main?.customer?.phoneNumber);

    let advisorName =
      asText(pub.serviceAdvisorName) ??
      asText(main?.serviceAdvisorName);

    let advisorSig =
      asText(pub.serviceAdvisorSignatureDataUrl) ??
      asText(main?.serviceAdvisorSignatureDataUrl);

    if (!advisorSig) {
      const advisorId = asText(main?.serviceAdvisorId);
      if (advisorId) {
        const uSnap = await db.collection("users").doc(advisorId).get();
        const u = uSnap.exists ? (uSnap.data() as Record<string, unknown>) : null;
        advisorSig = asText(u?.signatureDataUrl);
        advisorName = advisorName ?? asText(u?.name);
      }
    }

    const patch: Record<string, unknown> = {};
    if (phone) patch.customerPhone = phone;
    if (advisorName) patch.serviceAdvisorName = advisorName;
    if (advisorSig) patch.serviceAdvisorSignatureDataUrl = advisorSig;

    if (Object.keys(patch).length) {
      patch.updatedAt = new Date().toISOString();
      await publicRef.set(patch, { merge: true });
      return serializeData({ data: { ...pub, ...patch, id: publicSnap.id }, error: null });
    }

    return serializeData({ data: { ...pub, id: publicSnap.id }, error: null });
  } catch (e) {
    console.error("getPublicServiceData error:", e);
    return { data: null, error: "Ocurrió un error al cargar la información del servicio." };
  }
}

export async function scheduleAppointmentAction(publicId: string, scheduledDate: string): Promise<ActionResult> {
  try {
    const cleanId = assertValidPublicId(publicId);
    if (!scheduledDate || Number.isNaN(Date.parse(scheduledDate))) {
      return { success: false, error: "Fecha de cita inválida." };
    }

    const db = getAdminDb();
    const publicRef = db.collection("publicServices").doc(cleanId);
    const { closedDates } = await getWorkshopConfig();

    await db.runTransaction(async (trx) => {
      const publicSnap = await trx.get(publicRef);
      if (!publicSnap.exists) throw new Error("El documento público del servicio no existe.");

      const serviceId = String((publicSnap.data() as Record<string, unknown>)?.serviceId || cleanId);
      const mainRef = db.collection("serviceRecords").doc(serviceId);
      const mainSnap = await trx.get(mainRef);
      if (!mainSnap.exists) throw new Error("El servicio asociado no existe.");

      const main = (mainSnap.data() ?? {}) as Record<string, unknown>;
      const currentStatus = String(main.status || "");
      if (currentStatus !== "Cotizacion" && currentStatus !== "Agendado") {
        throw new Error("Solo se pueden agendar cotizaciones o citas activas.");
      }

      const updateData = {
        status: "Agendado",
        appointmentDateTime: scheduledDate,
        appointmentStatus: "Sin Confirmar",
        updatedAt: serverTimestamp(),
      };
      // D8: agendar desde el portal es la autorización del cliente; la fecha compromiso se fija una sola vez. La copia
      // pública no la lleva todavía (la publica el portal del Corte 12).
      const promise = shouldFixPromise(main, "Agendado") ? computeServicePromise(new Date(), { closures: closedDates }) : {};

      trx.update(mainRef, { ...updateData, ...promise });
      trx.update(publicRef, updateData);
    });

    return { success: true };
  } catch (e: unknown) {
    console.error("[SERVER] scheduleAppointmentAction error:", e);
    return { success: false, error: e instanceof Error ? e.message : "Error desconocido al agendar" };
  }
}

export async function confirmAppointmentAction(publicId: string): Promise<ActionResult> {
  try {
    const cleanId = assertValidPublicId(publicId);
    const db = getAdminDb();
    const publicRef = db.collection("publicServices").doc(cleanId);

    await db.runTransaction(async (trx) => {
      const publicSnap = await trx.get(publicRef);
      if (!publicSnap.exists) throw new Error("Documento no encontrado.");

      const serviceId = String((publicSnap.data() as Record<string, unknown>)?.serviceId || cleanId);
      const mainRef = db.collection("serviceRecords").doc(serviceId);
      const mainSnap = await trx.get(mainRef);
      if (!mainSnap.exists) throw new Error("Servicio no encontrado.");

      const mainData = (mainSnap.data() || {}) as Record<string, unknown>;
      if (mainData.status !== "Agendado" || mainData.appointmentStatus === "Cancelada") {
        throw new Error("Solo se pueden confirmar citas activas en estado Agendado.");
      }

      const updateData = { appointmentStatus: "Confirmada", updatedAt: serverTimestamp() };
      trx.update(mainRef, updateData);
      trx.update(publicRef, updateData);
    });

    return { success: true };
  } catch (e: unknown) {
    console.error("confirmAppointmentAction error:", e);
    return { success: false, error: e instanceof Error ? e.message : "Error desconocido" };
  }
}

export async function cancelAppointmentAction(publicId: string): Promise<ActionResult> {
  try {
    const cleanId = assertValidPublicId(publicId);
    const db = getAdminDb();
    const publicRef = db.collection("publicServices").doc(cleanId);

    await db.runTransaction(async (trx) => {
      const publicSnap = await trx.get(publicRef);
      if (!publicSnap.exists) throw new Error("Documento no encontrado.");

      const serviceId = String((publicSnap.data() as Record<string, unknown>)?.serviceId || cleanId);
      const mainRef = db.collection("serviceRecords").doc(serviceId);
      const mainSnap = await trx.get(mainRef);
      if (!mainSnap.exists) throw new Error("Servicio no encontrado.");

      const currentStatus = String((mainSnap.data() as Record<string, unknown>)?.status || "");
      if (currentStatus !== "Cotizacion" && currentStatus !== "Agendado") {
        throw new Error("No es posible cancelar un servicio que ya ingresó a taller o fue entregado.");
      }

      const updateData = {
        status: "Cancelado",
        appointmentStatus: "Cancelada",
        updatedAt: serverTimestamp(),
      };
      trx.update(mainRef, updateData);
      trx.update(publicRef, updateData);
    });

    return { success: true };
  } catch (e: unknown) {
    console.error("cancelAppointmentAction error:", e);
    return { success: false, error: e instanceof Error ? e.message : "Error desconocido" };
  }
}

export async function saveSignatureAction(
  publicId: string,
  signature: string,
  type: "reception" | "delivery"
): Promise<ActionResult> {
  try {
    const cleanId = assertValidPublicId(publicId);
    if (type !== "reception" && type !== "delivery") {
      return { success: false, error: "Tipo de firma inválido." };
    }
    if (
      typeof signature !== "string" ||
      signature.length > MAX_SIGNATURE_LENGTH ||
      !SIGNATURE_DATA_URL_RE.test(signature)
    ) {
      return { success: false, error: "La imagen de la firma no es válida o excede el tamaño permitido." };
    }

    const db = getAdminDb();
    const publicRef = db.collection("publicServices").doc(cleanId);

    await db.runTransaction(async (trx) => {
      const publicSnap = await trx.get(publicRef);
      if (!publicSnap.exists) throw new Error("Documento no encontrado.");

      const serviceId = String((publicSnap.data() as Record<string, unknown>)?.serviceId || cleanId);
      const mainRef = db.collection("serviceRecords").doc(serviceId);
      const mainSnap = await trx.get(mainRef);
      if (!mainSnap.exists) throw new Error("Servicio no encontrado.");

      const mainData = (mainSnap.data() || {}) as Record<string, unknown>;
      const fieldName =
        type === "reception" ? "customerSignatureReception" : "customerSignatureDelivery";

      if (mainData[fieldName]) {
        throw new Error("Esta firma ya fue registrada y no puede sobrescribirse.");
      }

      const updateData = { [fieldName]: signature, updatedAt: serverTimestamp() };
      trx.update(mainRef, updateData);
      trx.update(publicRef, updateData);
    });

    return { success: true };
  } catch (e: unknown) {
    console.error("saveSignatureAction error:", e);
    return { success: false, error: e instanceof Error ? e.message : "Error desconocido" };
  }
}
