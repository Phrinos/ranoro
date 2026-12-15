// scripts/lib/public-copy-access.ts
// ¿Una copia de `publicServices` abre el portal /s/[id]? Espejo puro de getPublicService (src/lib/server/public-service.ts:
// isSafePublicId + orderOfPublicCopy + isCurrentPublicLink) sobre un índice de las órdenes leído una sola vez, para
// clasificar miles de copias sin una consulta por copia. Lo usa scripts/limpiar-copias-publicas.ts --borrar-sin-acceso
// (D34); tests/unit/public-copy-access.test.ts lo compara contra getPublicService con las mismas órdenes y copias.
import { isCurrentPublicLink } from '../../src/lib/public-service.ts';

/** El SAFE_PUBLIC_ID del portal: ese módulo es server-only y Node no lo carga (la prueba exige que coincidan). */
export const PORTAL_SAFE_ID = /^[a-zA-Z0-9_-]{3,80}$/;

const isSafeId = (v: unknown): v is string => typeof v === 'string' && PORTAL_SAFE_ID.test(v);

export const NO_ACCESS_REASONS = ['without_order', 'duplicate', 'old_in_order_id', 'orphan', 'shared_link', 'invalid_link'] as const;
export type NoAccessReason = (typeof NO_ACCESS_REASONS)[number];

export const NO_ACCESS_LABELS: Record<NoAccessReason, string> = {
  without_order: 'sin orden: sin serviceId y ninguna orden la reclama (ni por publicId ni por su id)',
  duplicate: 'duplicada: su orden tiene otro enlace vigente',
  old_in_order_id: 'vieja en el id de una orden que ya tiene otro publicId',
  orphan: 'huérfana: su serviceId apunta a una orden que ya no existe',
  shared_link: 'sin serviceId y su enlace lo comparten varias órdenes',
  invalid_link: 'su id no es un enlace que el portal acepte',
};

/** `serviceId`: la orden a la que el portal llega (existe), o null si no llega a ninguna. */
export type PublicCopyAccess =
  | { access: true; serviceId: string }
  | { access: false; reason: NoAccessReason; serviceId: string | null };

/** Lo que el portal consulta de `serviceRecords`. */
export interface OrderIndex {
  /** `publicId` de cada orden que existe, por id, tal cual está guardado (undefined si no lo tiene). */
  publicIdOf: ReadonlyMap<string, unknown>;
  /** Órdenes cuyo `publicId` es exactamente esa cadena: lo que devuelve `where('publicId', '==', enlace)`. */
  byPublicId: ReadonlyMap<string, readonly string[]>;
}

export function buildOrderIndex(orders: Iterable<{ id: string; publicId: unknown }>): OrderIndex {
  const publicIdOf = new Map<string, unknown>();
  const byPublicId = new Map<string, string[]>();
  for (const order of orders) {
    publicIdOf.set(order.id, order.publicId);
    if (typeof order.publicId === 'string') byPublicId.set(order.publicId, [...(byPublicId.get(order.publicId) ?? []), order.id]);
  }
  return { publicIdOf, byPublicId };
}

/**
 * Resuelve la orden de la copia `linkId` como el portal: su `serviceId` si es un id válido (si esa orden no existe, no
 * hay acceso); si no lo trae, la única orden cuyo `publicId` es el enlace; si no hay ninguna, la orden con el mismo id.
 * Da acceso solo si el enlace es el vigente de esa orden.
 */
export function classifyPublicCopy(linkId: string, copy: Record<string, unknown>, orders: OrderIndex): PublicCopyAccess {
  if (!isSafeId(linkId)) return { access: false, reason: 'invalid_link', serviceId: null };
  let serviceId: string;
  if (isSafeId(copy.serviceId)) {
    if (!orders.publicIdOf.has(copy.serviceId)) return { access: false, reason: 'orphan', serviceId: null };
    serviceId = copy.serviceId;
  } else {
    const byLink = orders.byPublicId.get(linkId) ?? [];
    if (byLink.length > 1) return { access: false, reason: 'shared_link', serviceId: null };
    if (byLink.length === 1) serviceId = byLink[0];
    else if (orders.publicIdOf.has(linkId)) serviceId = linkId;
    else return { access: false, reason: 'without_order', serviceId: null };
  }
  if (isCurrentPublicLink(linkId, { publicId: orders.publicIdOf.get(serviceId) })) return { access: true, serviceId };
  return { access: false, reason: serviceId === linkId ? 'old_in_order_id' : 'duplicate', serviceId };
}
