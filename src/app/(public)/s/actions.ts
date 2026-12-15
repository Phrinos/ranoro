// src/app/(public)/s/actions.ts
"use server";

import { FieldValue, type DocumentReference, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";
import { getAdminDb, serverTimestamp } from "@/lib/firebaseAdmin";
import { checkAppointmentInstant } from "@/lib/appointment-slots";
import { formatDayKey, isDayKey } from "@/lib/date-mx";
import { isCurrentPublicLink, stalePublicFields, toPublicServiceData } from "@/lib/public-service";
import { isSafePublicId, orderOfPublicCopy, type OrderReader } from "@/lib/server/public-service";
import { displayServiceFolio } from "@/lib/service-folio";
import { computeServicePromise, promiseWithdrawalEntry, shouldFixPromise, type PromiseLogEntry } from "@/lib/service-promise";
import { createRateLimiter } from "@/lib/rate-limit";
import { getWorkshopConfig } from "@/lib/workshop/server";

type ActionResult = { success: boolean; error?: string };

const SIGNATURE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_SIGNATURE_LENGTH = 500_000;
const APPOINTMENT_SUBSTATUSES = new Set(["Sin Confirmar", "Confirmada", "Cancelada"]);
const PROMISE_FIELDS = ["promisedDeliveryDate", "promiseStartedAt", "promisedBusinessDays"] as const;

/** Error con un mensaje que sí se le puede mostrar al cliente; cualquier otro se reporta genérico. */
class PortalError extends Error {}

// Un cliente real agenda, confirma, cancela o firma unas cuantas veces; alternar agendar y cancelar sin fin llenaría la
// bitácora y haría saltar la orden en la Agenda.
const allowPortalWrite = createRateLimiter({ windowMs: 10 * 60_000, max: 12 });

function assertValidPublicId(publicId: unknown): string {
  const clean = typeof publicId === "string" ? publicId.trim() : "";
  if (!isSafePublicId(clean)) throw new PortalError("El enlace del servicio no es válido.");
  if (!allowPortalWrite(clean)) {
    throw new PortalError("Hiciste demasiados cambios en poco tiempo. Espera unos minutos e inténtalo de nuevo.");
  }
  return clean;
}

function failure(e: unknown, fallback: string): ActionResult {
  if (e instanceof PortalError) return { success: false, error: e.message };
  console.error("[portal /s] acción fallida:", e instanceof Error ? e.message : String(e));
  return { success: false, error: fallback };
}

interface PortalOrder {
  publicRef: DocumentReference;
  publicSnap: DocumentSnapshot;
  mainRef: DocumentReference;
  serviceId: string;
  main: Record<string, unknown>;
}

async function readOrder(trx: Transaction, publicId: string): Promise<PortalOrder> {
  const db = getAdminDb();
  const publicRef = db.collection("publicServices").doc(publicId);
  const publicSnap = await trx.get(publicRef);
  if (!publicSnap.exists) throw new PortalError("El servicio no fue encontrado o el enlace es incorrecto.");
  const inTransaction: OrderReader = { doc: (ref) => trx.get(ref), query: (query) => trx.get(query) };
  const mainSnap = await orderOfPublicCopy(db, publicId, publicSnap.data() ?? {}, inTransaction);
  if (!mainSnap) throw new PortalError("El servicio asociado ya no existe.");
  const main = (mainSnap.data() ?? {}) as Record<string, unknown>;
  if (!isCurrentPublicLink(publicId, main)) throw new PortalError("El servicio no fue encontrado o el enlace es incorrecto.");
  return { publicRef, publicSnap, mainRef: mainSnap.ref, serviceId: mainSnap.id, main };
}

/**
 * Escribe el cambio en la orden y la copia pública con la lista blanca (Corte 12): la copia sale de la orden ya
 * cambiada, lo que se borró de la orden también se borra de la copia y lo que una copia vieja traiga de más se quita.
 */
function writeOrder(trx: Transaction, order: PortalOrder, update: Record<string, unknown>, removed: readonly string[] = []): void {
  const mainUpdate: Record<string, unknown> = { ...update, updatedAt: serverTimestamp() };
  for (const field of removed) mainUpdate[field] = FieldValue.delete();
  trx.update(order.mainRef, mainUpdate);

  const next: Record<string, unknown> = { ...order.main, ...update, id: order.serviceId };
  for (const field of removed) delete next[field];
  const publicData: Record<string, unknown> = { ...toPublicServiceData(next), isPublic: true, updatedAt: serverTimestamp() };
  for (const field of removed) if (!(field in publicData)) publicData[field] = FieldValue.delete();
  for (const field of stalePublicFields(order.publicSnap.data(), next)) publicData[field] = FieldValue.delete();
  trx.set(order.publicRef, publicData, { merge: true });
}

/** Lo que hace el cliente desde el portal queda en la bitácora de la orden (no inicia sesión: no hay uid). */
function portalAudit(trx: Transaction, order: PortalOrder, actionType: "Editar" | "Cancelar", description: string): void {
  trx.create(getAdminDb().collection("auditLogs").doc(), {
    actionType,
    description,
    entityType: "Servicio",
    entityId: order.serviceId,
    userId: "",
    userName: "Cliente (portal)",
    createdAt: new Date().toISOString(),
  });
}

const folioOf = (order: PortalOrder) => displayServiceFolio({ ...order.main, id: order.serviceId });

/**
 * El cliente agenda o mueve su cita (D4: una ronda del horario, en un día hábil y en el futuro). Agendar es su
 * autorización (D8): en carrocería fija la fecha compromiso una sola vez. La cita llega a la Agenda como orden
 * «Agendado» sin confirmar (D27).
 */
export async function scheduleAppointmentAction(publicId: string, scheduledDate: string): Promise<ActionResult> {
  try {
    const cleanId = assertValidPublicId(publicId);
    const { closedDates } = await getWorkshopConfig();
    const check = checkAppointmentInstant(scheduledDate, { closures: closedDates });
    if (!check.ok) throw new PortalError(check.reason);
    const appointmentDateTime = new Date(scheduledDate).toISOString();

    await getAdminDb().runTransaction(async (trx) => {
      const order = await readOrder(trx, cleanId);
      const status = String(order.main.status || "");
      if (status !== "Cotizacion" && status !== "Agendado") {
        throw new PortalError("Esta orden ya no admite citas: el vehículo ya está en el taller o la orden se cerró.");
      }
      const promise = shouldFixPromise(order.main, "Agendado") ? computeServicePromise(new Date(), { closures: closedDates }) : null;
      // El subestado de cita es legado: si quedó «Confirmada» de la cita anterior, contradiría la nueva sin confirmar.
      const removed = APPOINTMENT_SUBSTATUSES.has(String(order.main.subStatus ?? "")) ? ["subStatus"] : [];
      writeOrder(trx, order, { status: "Agendado", appointmentDateTime, appointmentStatus: "Sin Confirmar", ...promise }, removed);
      const promiseText = promise ? ` Fecha compromiso: ${formatDayKey(promise.promisedDeliveryDate, "dd/MM/yyyy")}.` : "";
      portalAudit(trx, order, "Editar", `El cliente agendó su cita desde el portal para la orden #${folioOf(order)} (${check.dayKey} ${check.time}).${promiseText}`);
    });

    return { success: true };
  } catch (e: unknown) {
    return failure(e, "No se pudo agendar la cita. Inténtalo de nuevo.");
  }
}

export async function confirmAppointmentAction(publicId: string): Promise<ActionResult> {
  try {
    const cleanId = assertValidPublicId(publicId);
    await getAdminDb().runTransaction(async (trx) => {
      const order = await readOrder(trx, cleanId);
      if (order.main.status !== "Agendado" || order.main.appointmentStatus === "Cancelada") {
        throw new PortalError("Solo se puede confirmar una cita activa.");
      }
      writeOrder(trx, order, { appointmentStatus: "Confirmada" });
      portalAudit(trx, order, "Editar", `El cliente confirmó desde el portal su cita de la orden #${folioOf(order)}.`);
    });
    return { success: true };
  } catch (e: unknown) {
    return failure(e, "No se pudo confirmar la cita. Inténtalo de nuevo.");
  }
}

/**
 * El cliente cancela su cita (SRV-19): la orden vuelve a Cotización, sin cita, y puede volver a agendar. Como retira su
 * autorización, la fecha compromiso también se retira (D8 la cuenta desde la autorización; la siguiente la fija de
 * nuevo) y el motivo queda en la bitácora.
 */
export async function cancelAppointmentAction(publicId: string): Promise<ActionResult> {
  try {
    const cleanId = assertValidPublicId(publicId);
    await getAdminDb().runTransaction(async (trx) => {
      const order = await readOrder(trx, cleanId);
      if (order.main.status !== "Agendado") {
        throw new PortalError(
          order.main.status === "Cotizacion"
            ? "Esta cotización no tiene una cita que cancelar."
            : "La cita ya no se puede cancelar: el vehículo ya está en el taller o la orden se cerró.",
        );
      }
      const removed: string[] = ["appointmentDateTime", "appointmentStatus", ...PROMISE_FIELDS];
      if (APPOINTMENT_SUBSTATUSES.has(String(order.main.subStatus ?? ""))) removed.push("subStatus");
      const update: Record<string, unknown> = { status: "Cotizacion" };
      const previousDate = order.main.promisedDeliveryDate;
      if (isDayKey(previousDate)) {
        const log = Array.isArray(order.main.promiseLog) ? (order.main.promiseLog as PromiseLogEntry[]) : [];
        const entry = promiseWithdrawalEntry({
          previousDate,
          reason: "El cliente canceló su cita desde el portal; la orden volvió a cotización.",
          actor: null,
          now: new Date(),
        });
        update.promiseLog = [...log, entry];
      }
      writeOrder(trx, order, update, removed);
      const previous = isDayKey(previousDate) ? ` Se retiró la fecha compromiso del ${formatDayKey(previousDate, "dd/MM/yyyy")}.` : "";
      portalAudit(trx, order, "Cancelar", `El cliente canceló su cita desde el portal: la orden #${folioOf(order)} volvió a Cotización.${previous}`);
    });
    return { success: true };
  } catch (e: unknown) {
    return failure(e, "No se pudo cancelar la cita. Inténtalo de nuevo.");
  }
}

export async function saveSignatureAction(publicId: string, signature: string, type: "reception" | "delivery"): Promise<ActionResult> {
  try {
    const cleanId = assertValidPublicId(publicId);
    if (type !== "reception" && type !== "delivery") throw new PortalError("Tipo de firma inválido.");
    if (typeof signature !== "string" || signature.length > MAX_SIGNATURE_LENGTH || !SIGNATURE_DATA_URL_RE.test(signature)) {
      throw new PortalError("La imagen de la firma no es válida o excede el tamaño permitido.");
    }

    await getAdminDb().runTransaction(async (trx) => {
      const order = await readOrder(trx, cleanId);
      const status = String(order.main.status || "");
      const allowed = type === "reception" ? status === "En Taller" || status === "Entregado" : status === "Entregado";
      if (!allowed) throw new PortalError("Esta firma todavía no corresponde al estado de tu orden.");
      const fieldName = type === "reception" ? "customerSignatureReception" : "customerSignatureDelivery";
      if (order.main[fieldName]) throw new PortalError("Esta firma ya fue registrada y no puede sobrescribirse.");
      writeOrder(trx, order, { [fieldName]: signature });
      const moment = type === "reception" ? "de recepción" : "de entrega";
      portalAudit(trx, order, "Editar", `El cliente firmó desde el portal la autorización ${moment} de la orden #${folioOf(order)}.`);
    });

    return { success: true };
  } catch (e: unknown) {
    return failure(e, "No se pudo guardar la firma. Inténtalo de nuevo.");
  }
}
