// «Convertir en cotización» (Corte 11): de una solicitud del sitio a una orden de carrocería en `Cotizacion`, con una
// partida por pieza (el caso de la promoción, D7, como `newBodyworkItem`) y las fotos del cliente como «antes» de la
// pieza que el asesor eligió. El vehículo se liga después en el editor: la solicitud solo trae marca y modelo en texto.
import { getBodyPanel, getTreatment } from '@/lib/bodywork';
import { PROMO } from '@/lib/constants/business';
import { round2 } from '@/lib/money';
import { OTHER_PANEL_ID, quoteVehicleLabel, type QuoteRequest } from './shared';

/** A qué pieza va cada foto (índice de `request.photos`); null = fotos generales de la solicitud. */
export type PhotoAssignments = ReadonlyArray<string | null>;

export interface QuoteOrderItem {
  id: string;
  name: string;
  itemName: string;
  sellingPrice: number;
  suppliesUsed: never[];
  panel: string;
  treatment: 'repair_paint';
  promoApplied: true;
  listPrice: null;
}

export interface QuoteOrderPhotoReport {
  category: 'before' | 'reception';
  panel: string | null;
  itemId?: string;
  title: string;
  description: string;
  photos: string[];
}

export const QUOTE_GENERAL_PHOTOS_TITLE = 'Fotos que mandó el cliente';

/** «Defensa delantera» o lo que escribió el cliente en «Otra pieza». */
function itemNameFor(panel: string, request: Pick<QuoteRequest, 'otherPanel'>): string {
  if (panel === OTHER_PANEL_ID) return request.otherPanel?.trim() || getBodyPanel(panel)?.label || 'Otra pieza';
  return getBodyPanel(panel)?.label ?? panel;
}

export function quoteOrderItems(request: Pick<QuoteRequest, 'panels' | 'otherPanel'>): QuoteOrderItem[] {
  const treatment = getTreatment('repair_paint')?.label ?? 'Reparación y pintura';
  return Array.from(new Set(request.panels ?? [])).map((panel, index) => ({
    id: `item_${index + 1}`,
    name: treatment,
    itemName: itemNameFor(panel, request),
    sellingPrice: PROMO.pricePerPanelMXN,
    suppliesUsed: [],
    panel,
    treatment: 'repair_paint',
    promoApplied: true,
    listPrice: null,
  }));
}

/**
 * Reportes de fotos de la orden: uno «antes» por pieza con las fotos que el asesor le asignó (así salen en la pestaña
 * «Carrocería y pintura») y uno de recepción con las que no son de una pieza. Una asignación a una pieza que la
 * solicitud no trae cuenta como general.
 */
export function quoteOrderPhotoReports(
  items: ReadonlyArray<Pick<QuoteOrderItem, 'id' | 'panel' | 'itemName'>>,
  urls: ReadonlyArray<string>,
  assignments: PhotoAssignments,
): QuoteOrderPhotoReport[] {
  const byPanel = new Map<string, string[]>();
  const general: string[] = [];
  urls.forEach((url, index) => {
    const panel = assignments[index] ?? null;
    if (panel && items.some((i) => i.panel === panel)) byPanel.set(panel, [...(byPanel.get(panel) ?? []), url]);
    else general.push(url);
  });

  const reports: QuoteOrderPhotoReport[] = [];
  for (const item of items) {
    const photos = byPanel.get(item.panel);
    if (!photos?.length) continue;
    reports.push({
      category: 'before',
      panel: item.panel,
      ...(item.panel === OTHER_PANEL_ID ? { itemId: item.id } : {}),
      title: `${item.itemName} · antes`,
      description: 'Foto que mandó el cliente desde «Cotiza con fotos».',
      photos,
    });
  }
  if (general.length) {
    reports.push({
      category: 'reception',
      panel: null,
      title: QUOTE_GENERAL_PHOTOS_TITLE,
      description: 'Desde «Cotiza con fotos» del sitio.',
      photos: general,
    });
  }
  return reports;
}

/** Teléfono de la orden como lo guardan los vehículos: 10 dígitos en México, o el internacional completo. */
export function orderPhoneOf(normalized: string | null | undefined): string | null {
  if (!normalized) return null;
  return normalized.length === 12 && normalized.startsWith('52') ? normalized.slice(2) : normalized;
}

/**
 * Nota interna de la orden: color y lo que dijo el cliente. El correo NO va: la orden no tiene campo de correo y las
 * notas las lee cualquier usuario activo (también el Técnico); se queda en la solicitud, que solo ve el staff.
 */
export function quoteOrderNotes(request: Pick<QuoteRequest, 'vehicle' | 'description'>): string {
  const lines = ['Solicitud de «Cotiza con fotos» del sitio.'];
  if (request.vehicle?.color) lines.push(`Color: ${request.vehicle.color}.`);
  if (request.description) lines.push(`El cliente dice: ${request.description}`);
  return lines.join('\n');
}

export interface QuoteOrderInput {
  request: QuoteRequest;
  serviceId: string;
  publicId: string;
  photoUrls: ReadonlyArray<string>;
  assignments: PhotoAssignments;
  advisor: { id: string; name: string; signatureDataUrl?: string | null };
  now: Date;
}

/** Campos de la orden nueva (sin los centinelas de Firestore, que pone quien escribe). */
export function quoteOrderFields({ request, serviceId, publicId, photoUrls, assignments, advisor, now }: QuoteOrderInput): Record<string, unknown> {
  const items = quoteOrderItems(request);
  return {
    id: serviceId,
    publicId,
    status: 'Cotizacion',
    serviceLine: 'bodywork',
    serviceDate: now.toISOString(),
    vehicleId: '',
    vehicleIdentifier: quoteVehicleLabel(request.vehicle),
    customerName: request.customerName,
    customerPhone: orderPhoneOf(request.customerPhone),
    serviceItems: items,
    totalCost: round2(items.reduce((sum, i) => sum + i.sellingPrice, 0)),
    photoReports: quoteOrderPhotoReports(items, photoUrls, assignments),
    notes: quoteOrderNotes(request),
    serviceAdvisorId: advisor.id,
    serviceAdvisorName: advisor.name,
    serviceAdvisorSignatureDataUrl: advisor.signatureDataUrl ?? null,
    quoteRequestId: request.id,
  };
}
