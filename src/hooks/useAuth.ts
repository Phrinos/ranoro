"use client";

import { useEffect, useState, useCallback, useRef } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, getDoc, getDocFromServer, onSnapshot, type DocumentSnapshot } from 'firebase/firestore';
import { formatInTimeZone } from 'date-fns-tz';
import { auth, db, clearFirestoreCache, flushPendingWrites } from '@/lib/firebaseClient';
import type { User } from '@/types';
import { AUTH_USER_LOCALSTORAGE_KEY } from '@/lib/constants/app';
import {
  ACCESS_DENIED_PATH,
  LOGIN_PATH,
  authEndedDestination,
  confirmAccess,
  isStaleSession,
  retryDelayMs,
  verdictFromRead,
  type AccessProbe,
  type ProfileRead,
  type ProfileVerdict,
} from '@/lib/auth/session-guard';

const LOGIN_DATE_KEY = 'ranoro_login_date';
const TZ = 'America/Mexico_City';
const UNSYNCED_LOGOUT_MESSAGE =
  'Hay cambios que todavía no llegan al servidor (revisa la conexión). Si sales ahora se pierden. ¿Salir de todos modos?';

function getTodayMxKey(): string {
  return formatInTimeZone(new Date(), TZ, 'yyyy-MM-dd');
}

function mxDayKey(isoOrHttpDate: string | undefined): string | null {
  if (!isoOrHttpDate) return null;
  const date = new Date(isoOrHttpDate);
  return Number.isNaN(date.getTime()) ? null : formatInTimeZone(date, TZ, 'yyyy-MM-dd');
}

interface EndSessionOptions {
  /**
   * false cuando Auth ya cerró la sesión (otra pestaña salió, o la cuenta se deshabilitó): un signOut aquí borraría del
   * almacén la sesión que otra pestaña acaba de abrir.
   */
  signOut?: boolean;
  /**
   * Cierre automático (cambio de día): si hay escrituras sin confirmar, se conserva la caché con su cola para que se
   * manden en el siguiente acceso de esa persona, en vez de perderlas.
   */
  keepUnsyncedWrites?: boolean;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Sin localStorage la sesión sigue; solo se pierde el cierre automático al cambiar de día.
  }
}

function toRead(snap: DocumentSnapshot): ProfileRead {
  return { exists: snap.exists(), fromCache: snap.metadata.fromCache, data: snap.exists() ? snap.data() : undefined };
}

/**
 * Sesión de Firebase Auth + perfil `users/{uid}` en vivo. Expulsa a /acceso-denegado solo con un dato definitivo
 * (ver `session-guard.ts`); un permission-denied pasajero se confirma con el servidor y se reintenta. Cada evento de
 * Auth abre una «generación»: lo que llega de una generación vieja (otro evento, desmontaje, cierre de sesión) se
 * descarta, así no queda ningún listener huérfano (AUTH-24, SHARED-22). El perfil ya no se guarda en localStorage
 * (AUTH-16): con datos de nómina y firma no debe vivir en claro en el navegador.
 */
export function useAuth() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const genRef = useRef(0);
  const leavingRef = useRef(false);
  const uidRef = useRef<string | null>(null);
  const unsubscribeDocRef = useRef<(() => void) | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** > 0 mientras se renueva el token para confirmar un acceso (y un turno de tareas después). */
  const probingRef = useRef(0);

  const stopProfile = useCallback(() => {
    unsubscribeDocRef.current?.();
    unsubscribeDocRef.current = null;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  /** Cierra la sesión, borra la caché de Firestore y recarga en `destination` (la instancia de Firestore ya no sirve). */
  const endSession = useCallback(
    async (destination: string, { signOut: doSignOut = true, keepUnsyncedWrites = false }: EndSessionOptions = {}) => {
      if (leavingRef.current) return;
      leavingRef.current = true;
      genRef.current += 1;
      stopProfile();
      setIsLoading(true);
      writeStorage(AUTH_USER_LOCALSTORAGE_KEY, null);
      writeStorage(LOGIN_DATE_KEY, null);
      // Antes del signOut: después Firestore cambia de usuario y deja de mandar la cola de esta persona.
      const synced = keepUnsyncedWrites ? await flushPendingWrites() : true;
      if (doSignOut && auth) {
        try {
          await signOut(auth);
        } catch (error) {
          console.error('[Auth] No se pudo cerrar la sesión de Firebase:', error);
        }
      }
      if (synced) await clearFirestoreCache();
      else console.warn('[Auth] Hay escrituras sin confirmar: la caché se conserva para mandarlas en el siguiente acceso.');
      window.location.replace(destination);
    },
    [stopProfile],
  );

  /** «Salir»: espera a que el servidor confirme lo que está en cola; si no se puede (sin red), pregunta antes de perderlo. */
  const handleLogout = useCallback(async () => {
    if (leavingRef.current) return;
    if (!(await flushPendingWrites()) && !window.confirm(UNSYNCED_LOGOUT_MESSAGE)) return;
    await endSession(LOGIN_PATH);
  }, [endSession]);

  useEffect(() => {
    if (typeof window === 'undefined' || !auth || !db) {
      setIsLoading(false);
      return;
    }
    const firebaseAuth = auth;
    let unmounted = false;
    writeStorage(AUTH_USER_LOCALSTORAGE_KEY, null);
    // Sin setPersistence: la persistencia por defecto (IndexedDB) es la misma en todas las pestañas. Mover la sesión a
    // localStorage hacía que abrir otra pestaña la regresara a IndexedDB y la primera recibiera «sin sesión».

    const unsubscribeAuth = onAuthStateChanged(
      firebaseAuth,
      (firebaseUser) => {
        const gen = ++genRef.current;
        stopProfile();
        if (leavingRef.current) return;

        if (!firebaseUser) {
          const destination = authEndedDestination({
            hadSession: uidRef.current !== null,
            probing: probingRef.current > 0,
            sessionMarker: readStorage(LOGIN_DATE_KEY) !== null,
          });
          uidRef.current = null;
          if (destination) {
            // Otra pestaña salió, o Auth cerró la sesión porque la cuenta ya no entra, con la app abierta o cerrada (ver
            // authEndedDestination). Se borra la caché igual que al salir.
            void endSession(destination, { signOut: false });
            return;
          }
          setCurrentUser(null);
          setIsLoading(false);
          return;
        }

        const todayKey = getTodayMxKey();
        if (isStaleSession(readStorage(LOGIN_DATE_KEY), todayKey, mxDayKey(firebaseUser.metadata.lastSignInTime))) {
          void endSession(LOGIN_PATH, { keepUnsyncedWrites: true });
          return;
        }
        writeStorage(LOGIN_DATE_KEY, todayKey);

        if (uidRef.current !== firebaseUser.uid) {
          uidRef.current = firebaseUser.uid;
          setCurrentUser(null);
          setIsLoading(true);
        }

        const isCurrent = () => !unmounted && gen === genRef.current && !leavingRef.current;
        const ref = doc(db, 'users', firebaseUser.uid);
        const probe: AccessProbe = {
          refreshToken: async () => {
            probingRef.current += 1;
            try {
              return await firebaseUser.getIdToken(true);
            } finally {
              // Auth avisa del cierre en una microtarea: la marca sigue puesta hasta la siguiente tarea.
              setTimeout(() => {
                probingRef.current -= 1;
              }, 0);
            }
          },
          readFromServer: async () => toRead(await getDocFromServer(ref)),
        };
        let failedListens = 0;

        /** Aplica el veredicto; devuelve false si esta generación ya terminó o se expulsó. */
        const apply = (verdict: ProfileVerdict): boolean => {
          if (!isCurrent()) return false;
          if (verdict.kind === 'expel') {
            void endSession(ACCESS_DENIED_PATH);
            return false;
          }
          if (verdict.kind === 'active') {
            setCurrentUser({ ...verdict.data, id: firebaseUser.uid } as User);
            setIsLoading(false);
          }
          return true;
        };

        const listen = () => {
          if (!isCurrent()) return;
          unsubscribeDocRef.current = onSnapshot(
            ref,
            { includeMetadataChanges: true },
            (snap) => {
              const verdict = verdictFromRead(toRead(snap));
              if (verdict.kind === 'active' && !snap.metadata.fromCache) failedListens = 0;
              apply(verdict);
            },
            (error) => {
              // Firestore ya canceló esta escucha: se confirma con el servidor y se vuelve a escuchar.
              unsubscribeDocRef.current = null;
              console.warn('[Auth] La escucha del perfil falló:', error.code);
              void confirmAccess(probe, error).then((verdict) => {
                if (!apply(verdict)) return;
                const delay = verdict.kind === 'active' ? 0 : retryDelayMs(failedListens++);
                retryTimerRef.current = setTimeout(listen, delay);
              });
            },
          );
        };

        void (async () => {
          let verdict: ProfileVerdict;
          try {
            verdict = verdictFromRead(toRead(await getDoc(ref)));
          } catch (error) {
            verdict = await confirmAccess(probe, error);
          }
          if (apply(verdict)) listen();
        })();
      },
      (error) => {
        console.error('[Auth] State change error:', error);
        setIsLoading(false);
      },
    );

    return () => {
      unmounted = true;
      genRef.current += 1;
      unsubscribeAuth();
      stopProfile();
    };
  }, [endSession, stopProfile]);

  // Cierre automático al cambiar de día en CDMX (también al volver de una suspensión del equipo).
  useEffect(() => {
    if (!currentUser) return;
    const checkDayRollover = () => {
      const savedDate = readStorage(LOGIN_DATE_KEY);
      if (savedDate && savedDate !== getTodayMxKey()) void endSession(LOGIN_PATH, { keepUnsyncedWrites: true });
    };

    const now = new Date();
    const midnight = new Date(now);
    midnight.setDate(midnight.getDate() + 1);
    midnight.setHours(0, 0, 0, 0);
    const timer = setTimeout(checkDayRollover, midnight.getTime() - now.getTime());

    const onVisible = () => {
      if (document.visibilityState === 'visible') checkDayRollover();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [currentUser, endSession]);

  return { currentUser, isLoading, handleLogout };
}
