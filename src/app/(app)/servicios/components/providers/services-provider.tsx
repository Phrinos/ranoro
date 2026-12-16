// src/app/(app)/servicios/components/providers/services-provider.tsx
"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import type { ServiceRecord, ServiceTypeRecord, Vehicle, User } from "@/types";
import { inventoryService, vehicleService, adminService } from "@/lib/services";
import { useAuthContext } from "@/lib/contexts/auth-context";

interface DialogState<T> {
  open: boolean;
  data: T | null;
}

/**
 * Catálogos compartidos de Servicios y el diálogo del ticket. El cobro y la cancelación viven solo en el editor de la
 * orden (`servicios/[id]`): ahí se guarda primero y se cobra sobre lo guardado, en una transacción (SRV-04).
 */
interface ServicesContextType {
  vehicles: Vehicle[];
  personnel: User[];
  serviceTypes: ServiceTypeRecord[];
  currentUser: User | null;
  isLoading: boolean;
  shareDialog: DialogState<ServiceRecord>;
  openShareDialog: (service: ServiceRecord) => void;
  closeAllDialogs: (open?: boolean) => void;
}

const ServicesContext = createContext<ServicesContextType | null>(null);

const CLOSED_DIALOG = { open: false, data: null };

export function ServicesProvider({ children }: { children: React.ReactNode }) {
  const { currentUser } = useAuthContext();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [personnel, setPersonnel] = useState<User[]>([]);
  const [serviceTypes, setServiceTypes] = useState<ServiceTypeRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [shareDialog, setShareDialog] = useState<DialogState<ServiceRecord>>(CLOSED_DIALOG);

  useEffect(() => {
    setIsLoading(true);
    const unsubs = [
      vehicleService.onVehiclesUpdate(setVehicles),
      inventoryService.onServiceTypesUpdate(setServiceTypes),
      adminService.onUsersUpdate((users) => {
        setPersonnel(users);
        setIsLoading(false);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const openShareDialog = useCallback((service: ServiceRecord) => {
    setShareDialog({ open: true, data: service });
  }, []);

  const closeAllDialogs = useCallback((open?: boolean) => {
    if (open === true) return;
    setShareDialog(CLOSED_DIALOG);
  }, []);

  return (
    <ServicesContext.Provider
      value={{
        vehicles,
        personnel,
        serviceTypes,
        currentUser,
        isLoading,
        shareDialog,
        openShareDialog,
        closeAllDialogs,
      }}
    >
      {children}
    </ServicesContext.Provider>
  );
}

export function useServicesContext(): ServicesContextType {
  const ctx = useContext(ServicesContext);
  if (!ctx) throw new Error("useServicesContext must be used within <ServicesProvider>");
  return ctx;
}
