// src/lib/bodywork.ts
// Catálogo de enderezado y pintura: piezas, tratamientos y etapas del taller (D7, D27). Los ids se guardan en
// Firestore: no se renombran; para retirar uno, se deja de ofrecer en la UI.

import type { ServiceSubStatus } from '@/types';

export type ServiceLine = 'bodywork' | 'mechanical';

export const SERVICE_LINE_LABELS: Record<ServiceLine, string> = {
  bodywork: 'Enderezado y pintura',
  mechanical: 'Mecánica',
};

export type BodyPanelZone = 'front' | 'side' | 'rear' | 'top' | 'other';

export const BODY_PANELS = [
  { id: 'front_bumper', label: 'Defensa delantera', zone: 'front' },
  { id: 'hood', label: 'Cofre', zone: 'front' },
  { id: 'front_fender_left', label: 'Salpicadera delantera izquierda', zone: 'side' },
  { id: 'front_fender_right', label: 'Salpicadera delantera derecha', zone: 'side' },
  { id: 'front_door_left', label: 'Puerta delantera izquierda', zone: 'side' },
  { id: 'front_door_right', label: 'Puerta delantera derecha', zone: 'side' },
  { id: 'rear_door_left', label: 'Puerta trasera izquierda', zone: 'side' },
  { id: 'rear_door_right', label: 'Puerta trasera derecha', zone: 'side' },
  { id: 'rocker_left', label: 'Estribo izquierdo', zone: 'side' },
  { id: 'rocker_right', label: 'Estribo derecho', zone: 'side' },
  { id: 'quarter_panel_left', label: 'Costado trasero izquierdo', zone: 'side' },
  { id: 'quarter_panel_right', label: 'Costado trasero derecho', zone: 'side' },
  { id: 'mirror_left', label: 'Espejo izquierdo', zone: 'side' },
  { id: 'mirror_right', label: 'Espejo derecho', zone: 'side' },
  { id: 'roof', label: 'Toldo', zone: 'top' },
  { id: 'trunk_lid', label: 'Tapa de cajuela o portón trasero', zone: 'rear' },
  { id: 'rear_bumper', label: 'Defensa trasera', zone: 'rear' },
  { id: 'pickup_bed', label: 'Caja de pick-up', zone: 'rear' },
  { id: 'other', label: 'Otra pieza', zone: 'other' },
] as const satisfies ReadonlyArray<{ id: string; label: string; zone: BodyPanelZone }>;

export type BodyPanelId = (typeof BODY_PANELS)[number]['id'];

// D7: la promoción cubre piezas con daño reparable; no reemplazo, pinturas especiales ni daño estructural.
export const TREATMENTS = [
  {
    id: 'repair_paint',
    label: 'Reparación y pintura',
    description: 'Golpe, abolladura o rayón reparable, con preparación y pintura de la pieza.',
    promoEligible: true,
  },
  {
    id: 'replacement',
    label: 'Reemplazo de pieza',
    description: 'La pieza se cambia en lugar de repararse.',
    promoEligible: false,
  },
  {
    id: 'special_paint',
    label: 'Pintura especial',
    description: 'Acabado tricapa, perlado o mate.',
    promoEligible: false,
  },
  {
    id: 'structural',
    label: 'Daño estructural',
    description: 'Chasis, largueros u otras partes de la estructura.',
    promoEligible: false,
  },
] as const satisfies ReadonlyArray<{ id: string; label: string; description: string; promoEligible: boolean }>;

export type TreatmentId = (typeof TREATMENTS)[number]['id'];

// D27, en orden: el cliente ve la etapa y la línea de progreso.
export const BODYWORK_STAGES = [
  { id: 'reception', label: 'Recepción' },
  { id: 'appraisal', label: 'Valuación' },
  { id: 'disassembly', label: 'Desarmado' },
  { id: 'straightening', label: 'Enderezado' },
  { id: 'preparation', label: 'Preparación' },
  { id: 'paint', label: 'Pintura' },
  { id: 'polish', label: 'Pulido' },
  { id: 'assembly', label: 'Armado' },
  { id: 'wash', label: 'Lavado' },
  { id: 'delivery', label: 'Entrega' },
] as const satisfies ReadonlyArray<{ id: string; label: string }>;

export type BodyworkStageId = (typeof BODYWORK_STAGES)[number]['id'];

// Subestados de taller de la operación mecánica: los de la unión ServiceSubStatus y los que de verdad guarda el
// selector de la orden (SUB_STATUS_OPTIONS de status-controls-card), que no están en la unión. Los de cita
// (Sin Confirmar, Confirmada, Cancelada) no son etapas.
export const LEGACY_SUBSTATUS_TO_STAGE: Readonly<Partial<Record<ServiceSubStatus | (string & {}), BodyworkStageId>>> = {
  Ingresado: 'reception',
  'Sin sub-estado': 'reception',
  'En Diagnóstico': 'appraisal',
  'En Espera de Refacciones': 'disassembly',
  'Esperando Refacciones': 'disassembly',
  Reparando: 'straightening',
  'En Reparación': 'straightening',
  'Pruebas Finales': 'assembly',
  Lavado: 'wash',
  'Listo para Entrega': 'delivery',
  Completado: 'delivery',
};

export function getBodyPanel(id: string | null | undefined) {
  return BODY_PANELS.find((panel) => panel.id === id) ?? null;
}

export function getTreatment(id: string | null | undefined) {
  return TREATMENTS.find((treatment) => treatment.id === id) ?? null;
}

export function isPromoEligible(treatmentId: string | null | undefined): boolean {
  return getTreatment(treatmentId)?.promoEligible ?? false;
}

export function getBodyworkStage(id: string | null | undefined) {
  return BODYWORK_STAGES.find((stage) => stage.id === id) ?? null;
}

/** Posición 1..10 de la etapa (0 si no es una etapa conocida). */
export function stageNumber(id: string | null | undefined): number {
  return BODYWORK_STAGES.findIndex((stage) => stage.id === id) + 1;
}

/** Avance de 0 a 1 para la línea de progreso. */
export function stageProgress(id: string | null | undefined): number {
  return stageNumber(id) / BODYWORK_STAGES.length;
}

/** Etapa equivalente de una orden de antes del pivote, a partir de su estado y subestado. */
export function legacyStageFor(status?: string | null, subStatus?: string | null): BodyworkStageId | null {
  if (status === 'Entregado') return 'delivery';
  if (status !== 'En Taller') return null;
  const fromSubStatus = subStatus && Object.hasOwn(LEGACY_SUBSTATUS_TO_STAGE, subStatus) ? LEGACY_SUBSTATUS_TO_STAGE[subStatus] : undefined;
  return fromSubStatus ?? 'reception';
}
