// src/lib/workshop/use-workshop-config.ts
"use client";

import { useEffect, useSyncExternalStore } from 'react';
import {
  getServerWorkshopConfigState,
  getWorkshopConfigState,
  loadWorkshopConfig,
  subscribeWorkshopConfig,
  type WorkshopConfigState,
} from './client';

/**
 * Configuración del taller para componentes de cliente. Hasta que llega workshopConfig/main devuelve los valores de
 * BUSINESS (status 'loading'); el SSR siempre pinta esos valores, así que no hay desajuste de hidratación.
 */
export function useWorkshopConfig(): WorkshopConfigState {
  const state = useSyncExternalStore(subscribeWorkshopConfig, getWorkshopConfigState, getServerWorkshopConfigState);
  useEffect(() => {
    void loadWorkshopConfig();
  }, []);
  return state;
}
