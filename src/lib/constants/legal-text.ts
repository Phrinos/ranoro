// src/lib/constants/legal-text.ts
// Condiciones que el cliente firma en el portal /s/[id] (Corte 12, PIVOT-13). Salen de la fuente única del negocio:
// plazo de 7 días hábiles contados desde el ingreso del vehículo (D8, Corte 21), promoción por pieza (D7), anticipo del
// 50 % y su devolución (D30, D31) y una sola garantía de 6 meses (D9, reemplaza las de 30, 60 y 90 días).
// Texto legal: lo revisa el abogado junto con el aviso de privacidad antes del ship (D17).
import { BUSINESS, PROMO } from './business';
import { formatMXN } from '../money';
import { DEPOSIT_RATE } from '../bodywork-flow';

export interface LegalClauses {
  title: string;
  clauses: string[];
}

const PROMO_TEXT = `La promoción de ${formatMXN(PROMO.pricePerPanelMXN)} por ${PROMO.unit} incluye IVA. ${PROMO.conditions.join(' ')}`;

const DEPOSIT_PERCENT = `${Math.round(DEPOSIT_RATE * 100)} %`;

/** D30 y D31: el anticipo y cuándo se devuelve. `short` cabe en el ticket de 80 mm y en los avisos del portal. */
export const DEPOSIT_TERMS = {
  full: `El anticipo es del ${DEPOSIT_PERCENT} del total de la orden, IVA incluido, y el saldo se paga al entregar el vehículo. Si cancelo antes de que el taller pida la pintura, el anticipo se me devuelve completo; una vez pedida la pintura, el anticipo no es reembolsable.`,
  short: 'Si cancelas antes de que pidamos la pintura, te devolvemos el anticipo completo; ya pedida la pintura, el anticipo no es reembolsable.',
} as const;

/** Aviso único sobre objetos de valor (hoja de servicio, portal y términos del sitio). */
export const VALUABLES_NOTICE =
  'El taller no se hace responsable por objetos de valor dejados en el interior del vehículo.';

/**
 * Lo que el cliente acepta al firmar la recepción de una orden de enderezado y pintura. `deposit`: la orden lleva
 * anticipo (todas desde el Corte 21; las de antes no tienen esa cláusula).
 */
export function bodyworkIntakeConditions(options: { promo: boolean; deposit?: boolean }): LegalClauses {
  return {
    title: 'Condiciones de ingreso',
    clauses: [
      'Al firmar, acepto las condiciones del vehículo anotadas en esta orden y autorizo los trabajos de enderezado y pintura descritos.',
      VALUABLES_NOTICE,
      `La fecha compromiso de entrega es de ${PROMO.maxBusinessDays} días hábiles (lunes a sábado, sin días de descanso obligatorio ni cierres del taller) contados desde que mi vehículo ingresa al taller, ya con la pintura y las piezas listas. La fecha queda fija y solo cambia por un motivo que queda registrado en la orden.`,
      ...(options.deposit ? [DEPOSIT_TERMS.full] : []),
      ...(options.promo ? [PROMO_TEXT] : []),
    ],
  };
}

/** Órdenes de mecánica (D13: la mecánica se apaga, no se borra; las órdenes viejas conservan sus condiciones). */
export const MECHANICAL_INTAKE_CONDITIONS: LegalClauses = {
  title: 'Condiciones de ingreso',
  clauses: [
    'Al firmar, acepto estas condiciones de servicio y autorizo que se realicen estos trabajos.',
    VALUABLES_NOTICE,
    'Los trabajos de diagnóstico tienen un costo independiente de la reparación. Si la reparación es autorizada, el costo del diagnóstico puede ser bonificado total o parcialmente.',
    'El tiempo estimado de entrega puede variar debido a la disponibilidad de refacciones o a la complejidad de trabajos no previstos inicialmente.',
  ],
};

/** Cláusulas compartidas de la garantía única (D9): una sola fuente para términos del sitio, hoja y portal. */
export const WARRANTY_TERMS: readonly string[] = [
  `${BUSINESS.warranty.text.replace(/\.$/, '')}, a partir de la entrega del vehículo, sobre los trabajos realizados y anotados en la orden.`,
  'Cualquier reclamo o ajuste posterior a la entrega del vehículo deberá presentarse en el taller con la orden de servicio.',
  'Para validar la garantía es indispensable que el vehículo no haya sido intervenido por un tercero después de nuestro trabajo.',
  'La garantía no cubre daños ocasionados por mal uso, accidentes o negligencia del propietario o de terceros.',
];

/** La única garantía del taller (D9). */
export const WARRANTY_CONDITIONS: LegalClauses = {
  title: 'Garantía',
  clauses: [
    'Al firmar, recibo el vehículo a mi entera satisfacción y me sujeto a las siguientes condiciones de garantía.',
    ...WARRANTY_TERMS,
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
