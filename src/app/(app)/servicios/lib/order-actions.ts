// Cliente de las Server Actions de órdenes (src/app/(app)/servicios/actions.ts): adjunta el ID token y convierte el
// resultado en excepción con el aviso para el usuario.
import { getIdTokenOrThrow } from "@/lib/client-auth";
import { sameValue, toServicePayload, type PlannedField, type ServicePayload } from "@/lib/service-record";
import type { SaveServiceInput, SaveServiceResult } from "@/lib/services/service.service";
import type { ServiceRecord } from "@/types";
import { assignServiceFolioAction, saveServiceAsTechnicianAction } from "../actions";

const folioRequests = new Map<string, Promise<string | null>>();

/** Folio RNR de una orden recién creada. Una sola llamada en vuelo por orden; si falla se puede volver a pedir. */
export function requestServiceFolio(serviceId: string): Promise<string | null> {
  const pending = folioRequests.get(serviceId);
  if (pending) return pending;
  const request = (async () => {
    const idToken = await getIdTokenOrThrow();
    const result = await assignServiceFolioAction({ idToken, serviceId });
    if (!result.ok) throw new Error(result.error);
    return result.data.folio;
  })();
  folioRequests.set(serviceId, request);
  request.catch(() => folioRequests.delete(serviceId));
  return request;
}

// Firmas del cliente en data URL (hasta 500 KB cada una): el Técnico no las escribe y, en local y base, rebasarían el
// límite de 1 MB del cuerpo de una Server Action. No viajan; si las cambió, se avisan como no guardadas (plan.locked) y
// el editor trae lo del servidor, igual que con el resto de los campos fuera de su lista blanca.
const TECHNICIAN_UNSENT_FIELDS = ["customerSignatureReception", "customerSignatureDelivery"] as const satisfies readonly PlannedField[];

function withoutUnsentFields(payload: ServicePayload): ServicePayload {
  const out = { ...payload };
  for (const f of TECHNICIAN_UNSENT_FIELDS) delete out[f];
  return out;
}

/** saveService del Técnico: la misma fusión, en el servidor y con su lista blanca. */
export async function saveServiceAsTechnician({ values, base, mode }: SaveServiceInput): Promise<SaveServiceResult> {
  const serviceId = typeof values.id === "string" ? values.id : "";
  const fullLocal = toServicePayload(values);
  const unsentChanged = base ? TECHNICIAN_UNSENT_FIELDS.filter((f) => !sameValue(fullLocal[f], base[f])) : [];
  const idToken = await getIdTokenOrThrow();
  // JSON: fechas a ISO y sin undefined, para cruzar a la Server Action.
  const result = await saveServiceAsTechnicianAction({
    idToken,
    serviceId,
    local: JSON.parse(JSON.stringify(withoutUnsentFields(fullLocal))),
    base: base ? JSON.parse(JSON.stringify(withoutUnsentFields(base))) : null,
    mode,
  });
  if (!result.ok) throw new Error(result.error);
  const plan = result.data.plan;
  for (const f of unsentChanged) {
    if (!plan.pulls.includes(f)) plan.pulls.push(f);
    if (!plan.locked?.includes(f)) plan.locked = [...(plan.locked ?? []), f];
  }
  return { ...result.data, plan, record: result.data.record as ServiceRecord };
}
