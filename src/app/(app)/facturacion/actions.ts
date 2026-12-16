'use server';

// Panel de facturación. Ver el historial y descargar: staff con `billing:manage` (validado aquí, no solo en la UI:
// BILL-07). La llave de Facturapi, cancelar un CFDI y actualizar su estado: solo el Superadministrador.
import { getAdminDb } from '@/lib/firebaseAdmin';
import { AuthError, requireActionAuth, type AuthedActor } from '@/lib/server-auth';
import { roleHasPermission } from '@/lib/server/service-orders';
import {
  InvoiceAdminError,
  cancelInvoice,
  listInvoices,
  readBillingConfig,
  reconcileInvoiceAttempts,
  refreshInvoiceStatus,
  saveBillingKey,
  type BillingConfigState,
  type InvoiceActor,
  type ReconcileSummary,
} from '@/lib/server/invoice-admin';
import { isCancelMotive, type InvoiceRow } from '@/lib/billing/invoice-row';

type Failure = { success: false; error: string };

function failure(error: unknown, where: string): Failure {
  if (error instanceof AuthError || error instanceof InvoiceAdminError) return { success: false, error: error.message };
  console.error(`[facturacion] ${where}:`, error instanceof Error ? error.message.slice(0, 300) : 'error desconocido');
  return { success: false, error: 'No se pudo completar la acción. Inténtalo de nuevo.' };
}

async function actorOf(actor: AuthedActor): Promise<InvoiceActor> {
  const snap = await getAdminDb().collection('users').doc(actor.uid).get();
  const name = snap.get('name');
  return { uid: actor.uid, name: typeof name === 'string' && name.trim() ? name.trim() : actor.role };
}

async function requireBillingViewer(idToken: string): Promise<AuthedActor> {
  const actor = await requireActionAuth(idToken, { minRole: 'staff' });
  if (!(await roleHasPermission(getAdminDb(), actor.role, 'billing:manage'))) {
    throw new AuthError(403, 'No tienes permiso para ver la facturación.');
  }
  return actor;
}

export async function getBillingConfigAction(idToken: string): Promise<({ success: true } & BillingConfigState) | Failure> {
  try {
    await requireActionAuth(idToken, { minRole: 'superadmin' });
    return { success: true, ...(await readBillingConfig(getAdminDb())) };
  } catch (error) {
    return failure(error, 'leer configuración');
  }
}

export async function saveBillingConfigAction(
  idToken: string,
  values: { secretKey: string }
): Promise<({ success: true } & BillingConfigState) | Failure> {
  try {
    const actor = await requireActionAuth(idToken, { minRole: 'superadmin' });
    const key = typeof values?.secretKey === 'string' ? values.secretKey : '';
    return { success: true, ...(await saveBillingKey(getAdminDb(), key, await actorOf(actor))) };
  } catch (error) {
    return failure(error, 'guardar configuración');
  }
}

export async function listInvoicesAction(
  idToken: string,
  after: string | null = null
): Promise<{ success: true; rows: InvoiceRow[]; nextCursor: string | null } | Failure> {
  try {
    await requireBillingViewer(idToken);
    const cursor = typeof after === 'string' && after.length <= 40 ? after : null;
    return { success: true, ...(await listInvoices(getAdminDb(), cursor)) };
  } catch (error) {
    return failure(error, 'historial');
  }
}

export async function cancelInvoiceAction(
  idToken: string,
  params: { invoiceId: string; motive: string }
): Promise<{ success: true; row: InvoiceRow } | Failure> {
  try {
    const actor = await requireActionAuth(idToken, { minRole: 'superadmin' });
    if (!isCancelMotive(params?.motive)) return { success: false, error: 'Elige el motivo de la cancelación.' };
    const row = await cancelInvoice(getAdminDb(), String(params.invoiceId ?? ''), params.motive, await actorOf(actor));
    return { success: true, row };
  } catch (error) {
    return failure(error, 'cancelar CFDI');
  }
}

export async function refreshInvoiceStatusAction(idToken: string, invoiceId: string): Promise<{ success: true; row: InvoiceRow } | Failure> {
  try {
    const actor = await requireActionAuth(idToken, { minRole: 'superadmin' });
    return { success: true, row: await refreshInvoiceStatus(getAdminDb(), String(invoiceId ?? ''), await actorOf(actor)) };
  } catch (error) {
    return failure(error, 'actualizar estado');
  }
}

/** Registra los CFDI de intentos que no se pudieron confirmar y libera los que no timbraron (acta 014). */
export async function reconcileInvoiceAttemptsAction(idToken: string): Promise<({ success: true } & ReconcileSummary) | Failure> {
  try {
    const actor = await requireActionAuth(idToken, { minRole: 'superadmin' });
    return { success: true, ...(await reconcileInvoiceAttempts(getAdminDb(), await actorOf(actor))) };
  } catch (error) {
    return failure(error, 'conciliar intentos');
  }
}
