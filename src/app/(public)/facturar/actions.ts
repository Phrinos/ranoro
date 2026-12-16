'use server';

// Portal público de autofacturación (sin login). Solo lee la IP confiable y delega en src/lib/server/invoicing.ts:
// el flag de pausa (D16), la búsqueda (D35), las reglas, el límite compartido y el timbrado idempotente viven allí.
import { headers } from 'next/headers';
import { clientIpFromForwardedFor } from '@/lib/client-ip';
import { getAdminDb } from '@/lib/firebaseAdmin';
import type { CreateInvoiceResult, FindTicketResult, TicketQuery } from '@/lib/billing/portal';
import { createInvoiceForTicket, findTicketForInvoice } from '@/lib/server/invoicing';

async function clientIp(): Promise<string | null> {
  return clientIpFromForwardedFor((await headers()).get('x-forwarded-for'));
}

/** La orden por el enlace de su portal (`{ link }`) o la venta por su folio y su monto (`{ folio, total }`). */
export async function findTicketAction(query: TicketQuery): Promise<FindTicketResult> {
  return findTicketForInvoice({ db: getAdminDb(), query, ip: await clientIp() });
}

/**
 * Timbra el ticket de esa consulta. No recibe el id del ticket: el servidor lo vuelve a buscar, así el portal nunca lo
 * conoce (acta 012).
 */
export async function createInvoiceAction(customer: unknown, query: TicketQuery): Promise<CreateInvoiceResult> {
  return createInvoiceForTicket({ db: getAdminDb(), customer, query, ip: await clientIp() });
}
