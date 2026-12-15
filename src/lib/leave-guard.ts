// Pantallas con cambios sin guardar. `beforeunload` solo cubre recargar o cerrar la pestaña; la navegación interna
// del App Router no lo dispara, así que el menú pregunta aquí antes de salir.

type LeaveGuard = () => boolean;

const guards = new Set<LeaveGuard>();

/** Registra una pantalla con cambios pendientes; devuelve la función que la quita. */
export function registerLeaveGuard(guard: LeaveGuard): () => void {
  guards.add(guard);
  return () => {
    guards.delete(guard);
  };
}

export function hasPendingChanges(): boolean {
  for (const guard of guards) {
    if (guard()) return true;
  }
  return false;
}

export const LEAVE_CONFIRM_MESSAGE = 'Hay cambios sin guardar en esta pantalla. Si sales ahora se pierden. ¿Salir de todos modos?';

/** true si se puede salir: no hay cambios pendientes o la persona confirmó. */
export function confirmLeave(ask: (message: string) => boolean): boolean {
  return !hasPendingChanges() || ask(LEAVE_CONFIRM_MESSAGE);
}
