// src/hooks/useAutosave.ts
"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import { registerLeaveGuard } from "@/lib/leave-guard";

export type AutosaveStatus = "idle" | "saving" | "saved" | "error" | "unsaved" | "blocked";

interface UseAutosaveOptions<T extends FieldValues> {
  form: UseFormReturn<T>;
  /**
   * Persiste los valores actuales sin navegar. Devuelve los valores que quedaron guardados (los nuevos defaults del
   * formulario): lo que siga distinto de ellos se considera pendiente. Sin retorno = se guardó todo. `null` = no se
   * guardó nada porque al ejecutarse ya no cumplía el mínimo (estado «blocked»).
   */
  onSave: (values: T) => Promise<T | void | null>;
  /** Interval in ms between autosaves (default: 30000 = 30s) */
  interval?: number;
  /** Whether autosave & leave-guard tracking are enabled (disable for read-only, or before first hydration) */
  enabled?: boolean;
  /**
   * Dispara guardados automáticos en el intervalo y al cerrar pestaña (default: true). Con `false` (p. ej. un borrador
   * nuevo en `/servicios/nuevo`, H04), sigue avisando de cambios sin guardar al salir pero nunca crea la orden en silencio.
   */
  autoSave?: boolean;
  /** Esquema mínimo: si devuelve false, el autoguardado espera (estado «blocked») y no escribe nada. */
  canSave?: (values: T) => boolean;
}

interface UseAutosaveReturn {
  status: AutosaveStatus;
  lastSavedAt: Date | null;
  /** Trigger an immediate save (returns a promise) */
  saveNow: () => Promise<void>;
  /** Avisa que la página guardó por su cuenta (sin el hook): el indicador muestra «Guardado» con la hora. */
  markSaved: () => void;
  /** Whether the form has unsaved changes */
  hasUnsavedChanges: boolean;
}

/**
 * Copia profunda de arreglos y objetos planos (las fechas se copian; File, Timestamp y demás instancias se comparten).
 * `getValues()` solo copia el primer nivel y react-hook-form muta en sitio los objetos anidados: sin esto, lo que se
 * teclea en una partida mientras se guarda entraría a la «foto» del guardado y quedaría marcado como guardado sin serlo.
 */
export function cloneFormValues<V>(value: V): V {
  if (value instanceof Date) return new Date(value.getTime()) as V;
  if (Array.isArray(value)) return value.map((v) => cloneFormValues(v)) as V;
  if (value !== null && typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) out[key] = cloneFormValues(v);
    return out as V;
  }
  return value;
}

export function useAutosave<T extends FieldValues>({
  form,
  onSave,
  interval = 30_000,
  enabled = true,
  autoSave = true,
  canSave,
}: UseAutosaveOptions<T>): UseAutosaveReturn {
  const [rawStatus, setStatus] = useState<AutosaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const savingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Por ref: si `onSave`/`canSave` cambian de identidad en cada render, el intervalo se reiniciaría con cada tecla.
  const onSaveRef = useRef(onSave);
  const canSaveRef = useRef(canSave);
  useEffect(() => {
    onSaveRef.current = onSave;
    canSaveRef.current = canSave;
  });

  const { formState: { isDirty, dirtyFields } } = form;
  const hasUnsavedChanges = isDirty && Object.keys(dirtyFields).length > 0;

  // Derivado del estado sucio del formulario (incluye limpiezas externas como resolver un conflicto).
  const status: AutosaveStatus =
    hasUnsavedChanges && (rawStatus === "saved" || rawStatus === "idle")
      ? "unsaved"
      : !hasUnsavedChanges && (rawStatus === "unsaved" || rawStatus === "blocked")
        ? lastSavedAt
          ? "saved"
          : "idle"
        : rawStatus;

  const markSaved = useCallback(() => {
    setLastSavedAt(new Date());
    setStatus("saved");
  }, []);

  const performSave = useCallback(async () => {
    if (savingRef.current) return;
    if (!hasUnsavedChanges) return;

    const values = cloneFormValues(form.getValues());
    const canSaveNow = canSaveRef.current;
    if (canSaveNow && !canSaveNow(values)) {
      setStatus("blocked");
      return;
    }

    savingRef.current = true;
    setStatus("saving");

    try {
      const persisted = await onSaveRef.current(values);
      if (persisted === null) {
        setStatus("blocked");
        return;
      }
      // Lo que se tecleó mientras se guardaba sigue sucio (se compara contra lo guardado, no contra lo actual).
      form.reset(persisted ?? values, { keepValues: true, keepErrors: true });
      setLastSavedAt(new Date());
      setStatus("saved");
    } catch (err) {
      console.error("[Autosave] Save failed:", err);
      setStatus("error");
    } finally {
      savingRef.current = false;
    }
  }, [form, hasUnsavedChanges]);

  // Interval autosave
  useEffect(() => {
    if (!enabled || !autoSave) return;

    timerRef.current = setInterval(() => {
      if (hasUnsavedChanges && !savingRef.current) {
        performSave();
      }
    }, interval);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [enabled, autoSave, interval, hasUnsavedChanges, performSave]);

  // Warn on page unload if there are unsaved changes
  useEffect(() => {
    if (!enabled) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        if (autoSave) performSave();
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [enabled, autoSave, hasUnsavedChanges, performSave]);

  // El menú pregunta antes de navegar mientras haya cambios pendientes (la navegación interna no dispara beforeunload).
  useEffect(() => {
    if (!enabled || !hasUnsavedChanges) return;
    return registerLeaveGuard(() => true);
  }, [enabled, hasUnsavedChanges]);

  return {
    status,
    lastSavedAt,
    saveNow: performSave,
    markSaved,
    hasUnsavedChanges,
  };
}
