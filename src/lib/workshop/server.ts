// src/lib/workshop/server.ts
import 'server-only';
import { getAdminDb } from '@/lib/firebaseAdmin';
import { WORKSHOP_CONFIG_COLLECTION, WORKSHOP_CONFIG_DOC_ID, WORKSHOP_DEFAULTS, mergeWorkshopConfig, type WorkshopConfig } from './config';

const CACHE_TTL_MS = 60_000;
let cached: { config: WorkshopConfig; at: number } | null = null;

/**
 * Configuración del taller en servidor (Admin SDK), con caché de un minuto por instancia. Si la lectura falla devuelve
 * los valores de BUSINESS: sus flags son los conservadores (mecánica y facturación apagadas). `fresh` salta la caché:
 * lo usa quien va a actuar según un flag (timbrar un CFDI con `features.facturacion`).
 */
export async function getWorkshopConfig(options: { fresh?: boolean } = {}): Promise<WorkshopConfig> {
  if (!options.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.config;
  try {
    const snap = await getAdminDb().collection(WORKSHOP_CONFIG_COLLECTION).doc(WORKSHOP_CONFIG_DOC_ID).get();
    const config = mergeWorkshopConfig(snap.exists ? snap.data() : undefined);
    cached = { config, at: Date.now() };
    return config;
  } catch (error) {
    console.error('getWorkshopConfig: no se pudo leer workshopConfig/main; se usan los valores de BUSINESS.', error instanceof Error ? error.message : String(error));
    return WORKSHOP_DEFAULTS;
  }
}

/** Solo para pruebas. */
export function resetWorkshopConfigCache(): void {
  cached = null;
}
