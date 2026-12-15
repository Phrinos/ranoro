import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import { customAlphabet } from "nanoid";
import {
  Car, Clock, CheckCircle, XCircle, Wrench, Package, AlertCircle, ClipboardCheck, Hammer, Layers, SprayCan, Sparkles,
  Droplets, type LucideIcon,
} from 'lucide-react';
import type { PaymentMethod } from '@/types';
import { getBodyworkStage, type BodyworkStageId, type ServiceSubStatus } from './bodywork';
export { formatMXN as formatCurrency } from './money';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Alfabeto sin caracteres ambiguos (0/O, 1/I) para un folio legible.
// 8 chars sobre 32 símbolos ≈ 1.1e12 combinaciones: colisión despreciable.
// Se usa como document ID de ventas/servicios, por eso NO puede colisionar.
const folioNanoid = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 8);

export function generateTicketId(): string {
  return `RNR-${folioNanoid()}`;
}

export function normalizeDataUrl(dataUrl: string): string {
  if (!dataUrl) return '';
  if (dataUrl.startsWith('data:') || dataUrl.startsWith('http')) {
    return dataUrl;
  }
  return `data:image/png;base64,${dataUrl}`;
}


export const capitalizeWords = (str: string | null | undefined): string => {
  if (!str) return '';
  // \b\w no conoce los acentos: «martínez» salía «MartíNez».
  return str
    .toLocaleLowerCase('es-MX')
    .replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase('es-MX'));
};


/** Variantes de `Badge` que usa el estado de una orden. */
export type StatusColor = 'teal' | 'destructive' | 'blue' | 'waiting' | 'success' | 'outline-solid' | 'secondary';

export interface StatusInfo {
  color: StatusColor;
  icon: LucideIcon;
  label: string;
}

const STAGE_ICONS: Record<BodyworkStageId, LucideIcon> = {
  reception: Car,
  appraisal: ClipboardCheck,
  disassembly: Wrench,
  straightening: Hammer,
  preparation: Layers,
  paint: SprayCan,
  polish: Sparkles,
  assembly: Wrench,
  wash: Droplets,
  delivery: CheckCircle,
};

// Subestados de mecánica (vigentes y legados) que aún guardan las órdenes de antes del pivote (SRV-20, PIVOT-18).
const SUBSTATUS_INFO: Readonly<Partial<Record<ServiceSubStatus, StatusInfo>>> = {
  'En Diagnóstico': { color: 'waiting', icon: ClipboardCheck, label: 'En Diagnóstico' },
  'Esperando Refacciones': { color: 'waiting', icon: Package, label: 'Espera Refacciones' },
  'En Reparación': { color: 'blue', icon: Wrench, label: 'En Reparación' },
  'Pruebas Finales': { color: 'blue', icon: ClipboardCheck, label: 'Pruebas Finales' },
  Lavado: { color: 'blue', icon: Droplets, label: 'Lavado' },
  'Listo para Entrega': { color: 'success', icon: CheckCircle, label: 'Listo para Entrega' },
  Ingresado: { color: 'destructive', icon: Car, label: 'Ingresado' },
  'En Espera de Refacciones': { color: 'waiting', icon: Package, label: 'Espera Refacciones' },
  Reparando: { color: 'blue', icon: Wrench, label: 'Reparando' },
  Completado: { color: 'success', icon: CheckCircle, label: 'Listo para Entrega' },
};

/**
 * Etiqueta, color e ícono (componente de lucide) del estado de una orden. En una orden de carrocería en el taller manda
 * la etapa (`bodyworkStage`); en una de mecánica, el subestado.
 */
export function getStatusInfo(status: unknown, subStatus?: string | null, bodyworkStage?: string | null): StatusInfo {
    switch (status) {
        case 'Agendado':
            if (subStatus === 'Confirmada') {
                return { color: 'teal', icon: CheckCircle, label: 'Cita Confirmada' };
            }
            if (subStatus === 'Cancelada') {
                return { color: 'destructive', icon: XCircle, label: 'Cita Cancelada' };
            }
            if (subStatus === 'Sin Confirmar') {
                return { color: 'waiting', icon: Clock, label: 'Cita sin confirmar' };
            }
            return { color: 'blue', icon: Clock, label: 'Agendado' };
        case 'Autorizado':
            return { color: 'waiting', icon: CheckCircle, label: 'Autorizado' };
        case 'En Taller': {
            const stage = getBodyworkStage(bodyworkStage);
            if (stage) {
                return { color: stage.id === 'delivery' ? 'success' : 'blue', icon: STAGE_ICONS[stage.id], label: stage.label };
            }
            const fromSubStatus = subStatus && Object.hasOwn(SUBSTATUS_INFO, subStatus)
                ? SUBSTATUS_INFO[subStatus as ServiceSubStatus]
                : undefined;
            return fromSubStatus ?? { color: 'blue', icon: Wrench, label: 'En Taller' };
        }
        case 'Entregado':
            return { color: 'success', icon: CheckCircle, label: 'Entregado' };
        case 'Cancelado':
            return { color: 'destructive', icon: XCircle, label: 'Cancelado' };
        case 'Cotizacion':
            return { color: 'outline-solid', icon: AlertCircle, label: 'Cotización' };
        default:
            return { color: 'secondary', icon: AlertCircle, label: 'Desconocido' };
    }
}

export function getPaymentMethodVariant(method?: PaymentMethod): 'success' | 'purple' | 'lightPurple' {
    if (!method) return 'success';
    switch(method) {
        case 'Efectivo': return 'success';
        case 'Tarjeta': 
        case 'Tarjeta MSI': 
        case 'Tarjeta 3 MSI':
        case 'Tarjeta 6 MSI':
            return 'purple';
        case 'Transferencia':
        case 'Transferencia/Contadora':
            return 'lightPurple';
        default: return 'success';
    }
}

export function formatNumber(
  value: number | string | null | undefined,
  options?: Intl.NumberFormatOptions
) {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (num === null || num === undefined || isNaN(num)) {
    return '';
  }
  return num.toLocaleString('es-MX', options);
}


/** `outputType` 'image/png' conserva la transparencia (logos); JPEG la rellena de negro. */
export const optimizeImage = (
  file: File | string,
  maxWidthOrHeight: number,
  quality = 0.9,
  outputType: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg'
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const processImage = (src: string) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;

        if (width > height) {
          if (width > maxWidthOrHeight) {
            height = Math.round(height * (maxWidthOrHeight / width));
            width = maxWidthOrHeight;
          }
        } else {
          if (height > maxWidthOrHeight) {
            width = Math.round(width * (maxWidthOrHeight / height));
            height = maxWidthOrHeight;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return reject(new Error('Failed to get canvas context.'));
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL(outputType, quality));
      };
      img.onerror = (error) => reject(error);
      img.src = src;
    };

    if (file instanceof File) {
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          processImage(event.target.result as string);
        } else {
          reject(new Error('Failed to read file.'));
        }
      };
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(file);
    } else {
      // file es una URL string — la cargamos directamente
      processImage(file);
    }
  });
};
