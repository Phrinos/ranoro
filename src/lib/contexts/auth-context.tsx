"use client";

import React, { createContext, useContext, type PropsWithChildren } from "react";
import type { User } from "@/types";
import { useAuth } from "@/hooks/useAuth";

export interface AuthContextValue {
  currentUser: User | null;
  isLoading: boolean;
  handleLogout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const authState = useAuth();
  return <AuthContext.Provider value={authState}>{children}</AuthContext.Provider>;
}

/**
 * Consume el estado de autenticación compartido desde AuthProvider.
 * Si se invoca fuera de AuthProvider devuelve un estado vacío seguro sin lanzar error.
 */
export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return {
      currentUser: null,
      isLoading: false,
      handleLogout: async () => {},
    };
  }
  return ctx;
}
