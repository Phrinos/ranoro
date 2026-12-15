// src/lib/constants/legal-text.ts
// Condiciones que el cliente firma en el portal /s/[id] (Corte 12, PIVOT-13). Salen de la fuente única del negocio:
// plazo de 7 días hábiles (D8), promoción por pieza (D7) y una sola garantía de 6 meses (D9, reemplaza las de 30, 60 y
// 90 días). Texto legal: lo revisa el abogado junto con el aviso de privacidad antes del ship (D17).
import { BUSINESS, PROMO } from './business';
import { formatMXN } from '../money';

export interface LegalClauses {
  title: string;
  clauses: string[];
}

const PROMO_TEXT = `La promoción de ${formatMXN(PROMO.pricePerPanelMXN)} por ${PROMO.unit} incluye IVA. ${PROMO.conditions.join(' ')}`;

/** Lo que el cliente acepta al firmar la recepción de una orden de enderezado y pintura. */
export function bodyworkIntakeConditions(options: { promo: boolean }): LegalClauses {
  return {
    title: 'Condiciones de ingreso',
    clauses: [
      'Al firmar, acepto las condiciones del vehículo anotadas en esta orden y autorizo los trabajos de enderezado y pintura descritos.',
      'El taller no se hace responsable por objetos de valor dejados en el interior del vehículo.',
      `La fecha compromiso de entrega es de ${PROMO.maxBusinessDays} días hábiles (lunes a sábado, sin días de descanso obligatorio) contados desde que autorizo la cotización. La fecha queda fija y solo cambia por un motivo que queda registrado en la orden.`,
      ...(options.promo ? [PROMO_TEXT] : []),
    ],
  };
}

/** Órdenes de mecánica (D13: la mecánica se apaga, no se borra; las órdenes viejas conservan sus condiciones). */
export const MECHANICAL_INTAKE_CONDITIONS: LegalClauses = {
  title: 'Condiciones de ingreso',
  clauses: [
    'Al firmar, acepto estas condiciones de servicio y autorizo que se realicen estos trabajos.',
    'El taller no se hace responsable por objetos de valor dejados en el interior del vehículo.',
    'Los trabajos de diagnóstico tienen un costo independiente de la reparación. Si la reparación es autorizada, el costo del diagnóstico puede ser bonificado total o parcialmente.',
    'El tiempo estimado de entrega puede variar debido a la disponibilidad de refacciones o a la complejidad de trabajos no previstos inicialmente.',
  ],
};

/** La única garantía del taller (D9). */
export const WARRANTY_CONDITIONS: LegalClauses = {
  title: 'Garantía',
  clauses: [
    'Al firmar, recibo el vehículo a mi entera satisfacción y me sujeto a las siguientes condiciones de garantía.',
    `${BUSINESS.warranty.text.replace(/\.$/, '')}, que cubre únicamente los trabajos realizados y especificados en esta orden.`,
    'Cualquier reclamo o ajuste posterior a la entrega del vehículo deberá presentarse con esta orden de servicio.',
    'Para validar la garantía es indispensable que el vehículo no haya sido intervenido por un tercero después de nuestro trabajo.',
    'La garantía no cubre daños ocasionados por mal uso, accidentes o negligencia del propietario o de terceros.',
  ],
};

/** Lo que dice el diálogo de firma del portal. */
export const SIGNATURE_STATEMENTS = {
  receptionBodywork:
    'Acepto que las condiciones del vehículo anotadas en mi orden son correctas y autorizo los trabajos de enderezado y pintura descritos.',
  receptionMechanical:
    'Acepto que las condiciones del vehículo anotadas en mi orden de servicio son correctas y autorizo a realizar los diagnósticos y/o reparaciones.',
  delivery: `Recibo mi vehículo a mi entera satisfacción y acepto la garantía de ${BUSINESS.warranty.months} meses en ${BUSINESS.warranty.coverage} indicada en mi orden.`,
} as const;
