// scripts/lib/mantenimiento.ts
// Lógica pura de los scripts que reemplazan la pestaña Opciones › Mantenimiento (D28, Corte 18): qué citas se pueden
// cancelar por vencidas y qué fecha de último servicio le toca a cada vehículo. Sin Firestore: la prueba
// (tests/unit/mantenimiento-scripts.test.ts) la ejerce con datos en memoria.
import { toDeliveryDate } from '../../src/lib/service-delivery-date.ts';

type Loose = Record<string, unknown>;

export const DIAS_CITA_VENCIDA = 30;
const DIA_MS = 86_400_000;

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export type MotivoNoCancelable = 'no_agendado' | 'sin_fecha' | 'reciente' | 'con_pagos' | 'con_anticipo' | 'con_factura' | 'con_caja';

/**
 * Una cita «Agendado» cuya fecha ya pasó hace más de `dias` días y que no mueve dinero ni factura: sin pagos (el
 * anticipo del Corte 21 vive en `payments`), sin `depositAmount`, sin CFDI ni intento de timbrado y sin movimientos de
 * caja ligados (`movimientosDeCaja`). Cancelar con dinero de por medio es de «Cancelar orden» (D31), con motivo.
 */
export function clasificarCitaVencida(
  orden: Loose,
  ahora: Date,
  opciones: { dias?: number; movimientosDeCaja?: number } = {},
): { cancelable: true } | { cancelable: false; motivo: MotivoNoCancelable } {
  const dias = opciones.dias ?? DIAS_CITA_VENCIDA;
  if (orden.status !== 'Agendado') return { cancelable: false, motivo: 'no_agendado' };
  const fecha = toDeliveryDate(orden.appointmentDateTime);
  if (!fecha) return { cancelable: false, motivo: 'sin_fecha' };
  if (ahora.getTime() - fecha.getTime() <= dias * DIA_MS) return { cancelable: false, motivo: 'reciente' };
  if (Array.isArray(orden.payments) && orden.payments.length > 0) return { cancelable: false, motivo: 'con_pagos' };
  if (Number(orden.depositAmount) > 0) return { cancelable: false, motivo: 'con_anticipo' };
  if (texto(orden.invoicingAttemptKey) || (texto(orden.invoiceId) && !['canceled', 'cancelled', 'failed'].includes(String(orden.invoiceStatus)))) {
    return { cancelable: false, motivo: 'con_factura' };
  }
  if ((opciones.movimientosDeCaja ?? 0) > 0) return { cancelable: false, motivo: 'con_caja' };
  return { cancelable: true };
}

/** Los campos que deja cancelar una orden en la app (service.service › cancelService), con la firma del script. */
export function camposDeCancelacion(orden: Loose, motivo: string, ahoraIso: string, autor: { uid: string; name: string }): Loose {
  return {
    status: 'Cancelado',
    cancellationReason: motivo,
    cancellationTimestamp: ahoraIso,
    cancelledByUid: autor.uid,
    cancelledByName: autor.name,
    previousStatus: texto(orden.status) || null,
  };
}

export interface FilaVehiculo {
  id: string;
  lastServiceDate: unknown;
}

export interface CambioUltimoServicio {
  id: string;
  antes: string | null;
  despues: string;
}

/** `Entregado` con `deliveryDateTime` legible: lo único que cuenta como «último servicio» (acta 004). */
export function ultimaEntregaPorVehiculo(ordenes: Iterable<Loose>): Map<string, Date> {
  const out = new Map<string, Date>();
  for (const o of ordenes) {
    const vehicleId = texto(o.vehicleId);
    if (!vehicleId || o.status !== 'Entregado') continue;
    const fecha = toDeliveryDate(o.deliveryDateTime);
    if (!fecha) continue;
    const actual = out.get(vehicleId);
    if (!actual || fecha > actual) out.set(vehicleId, fecha);
  }
  return out;
}

/**
 * Vehículos con alguna orden `Entregado` sin `deliveryDateTime` legible. Su última entrega real es desconocida: tomar la
 * anterior con fecha podía regresar `lastServiceDate` meses atrás. Se dejan fuera hasta correr rellenar-fecha-entrega.ts.
 */
export function vehiculosConEntregaSinFecha(ordenes: Iterable<Loose>): Set<string> {
  const out = new Set<string>();
  for (const o of ordenes) {
    const vehicleId = texto(o.vehicleId);
    if (vehicleId && o.status === 'Entregado' && !toDeliveryDate(o.deliveryDateTime)) out.add(vehicleId);
  }
  return out;
}

/**
 * Qué vehículos cambian de `lastServiceDate`. Idempotente: el que ya tiene ese instante (en cualquier formato) se
 * salta. No se tocan: un vehículo con fecha pero sin ninguna entrega (`sinEntregas`: la fecha puede venir de un alta
 * manual), uno con alguna entrega sin fecha (`entregaSinFecha`) y uno cuya fecha actual no es texto (`formatoNoTexto`:
 * el informe no podría guardarla para la reversa).
 */
export function planearUltimoServicio(
  vehiculos: Iterable<FilaVehiculo>,
  ultimas: ReadonlyMap<string, Date>,
  conEntregaSinFecha: ReadonlySet<string> = new Set(),
) {
  const cambios: CambioUltimoServicio[] = [];
  const sinEntregas: string[] = [];
  const entregaSinFecha: string[] = [];
  const formatoNoTexto: string[] = [];
  let correctos = 0;
  for (const v of vehiculos) {
    if (conEntregaSinFecha.has(v.id)) {
      entregaSinFecha.push(v.id);
      continue;
    }
    const objetivo = ultimas.get(v.id);
    const actual = toDeliveryDate(v.lastServiceDate);
    if (!objetivo) {
      if (v.lastServiceDate !== undefined && v.lastServiceDate !== null && v.lastServiceDate !== '') sinEntregas.push(v.id);
      continue;
    }
    if (actual && actual.getTime() === objetivo.getTime()) {
      correctos++;
      continue;
    }
    const vacio = v.lastServiceDate === undefined || v.lastServiceDate === null || v.lastServiceDate === '';
    if (!vacio && typeof v.lastServiceDate !== 'string') {
      formatoNoTexto.push(v.id);
      continue;
    }
    cambios.push({ id: v.id, antes: vacio ? null : String(v.lastServiceDate), despues: objetivo.toISOString() });
  }
  return { cambios, sinEntregas, entregaSinFecha, formatoNoTexto, correctos };
}
