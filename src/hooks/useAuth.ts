"use client";

import { useEffect, useState, useCallback, useRef } from 'react';
import { onAuthStateChanged, signOut, browserLocalPersistence, setPersistence } from 'firebase/auth';
import { doc, getDoc, onSnapshot, collection, query, where, getDocs } from 'firebase/firestore';
import { formatInTimeZone } from 'date-fns-tz';
import { auth, db } from '@/lib/firebaseClient';
import type { User } from '@/types';
import { AUTH_USER_LOCALSTORAGE_KEY } from '@/lib/constants/app';

const LOGIN_DATE_KEY = 'ranoro_login_date';
const TZ = 'America/Mexico_City';

function getTodayMxKey(): string {
  return formatInTimeZone(new Date(), TZ, 'yyyy-MM-dd');
}

export function useAuth() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const unsubscribeDocRef = useRef<(() => void) | null>(null);

  const cleanupDocListener = useCallback(() => {
    if (unsubscribeDocRef.current) {
      unsubscribeDocRef.current();
      unsubscribeDocRef.current = null;
    }
  }, []);

  const handleLogout = useCallback(async () => {
    cleanupDocListener();
    setCurrentUser(null);
    if (typeof window !== 'undefined') {
      localStorage.removeItem(AUTH_USER_LOCALSTORAGE_KEY);
      localStorage.removeItem(LOGIN_DATE_KEY);
    }
    if (auth) {
      await signOut(auth);
    }
  }, [cleanupDocListener]);

  useEffect(() => {
    setIsLoading(true);

    if (typeof window !== 'undefined') {
      const savedDate = localStorage.getItem(LOGIN_DATE_KEY);
      const todayKey = getTodayMxKey();
      if (savedDate && savedDate !== todayKey) {
        handleLogout().finally(() => setIsLoading(false));
        return;
      }

      const cachedUserString = localStorage.getItem(AUTH_USER_LOCALSTORAGE_KEY);
      if (cachedUserString) {
        try {
          const cachedUser = JSON.parse(cachedUserString) as User;
          setCurrentUser(cachedUser);
        } catch {
          localStorage.removeItem(AUTH_USER_LOCALSTORAGE_KEY);
        }
      }
    }

    if (!auth || !db) {
      setIsLoading(false);
      return;
    }

    setPersistence(auth, browserLocalPersistence).catch((err) => {
      console.error("[Auth] Failed to set persistence:", err);
    });

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      cleanupDocListener();

      if (firebaseUser) {
        const todayKey = getTodayMxKey();
        if (typeof window !== 'undefined') {
          const savedDate = localStorage.getItem(LOGIN_DATE_KEY);
          if (savedDate && savedDate !== todayKey) {
            await handleLogout();
            setIsLoading(false);
            return;
          }
          localStorage.setItem(LOGIN_DATE_KEY, todayKey);
        }

        try {
          let targetDocRef = doc(db, 'users', firebaseUser.uid);
          const uidDocSnap = await getDoc(targetDocRef);

          if (!uidDocSnap.exists() && firebaseUser.email) {
            const emailQuery = query(collection(db, 'users'), where('email', '==', firebaseUser.email));
            const snap = await getDocs(emailQuery);
            if (!snap.empty) {
              targetDocRef = doc(db, 'users', snap.docs[0].id);
            }
          }

          unsubscribeDocRef.current = onSnapshot(targetDocRef, (userDoc) => {
            if (userDoc.exists()) {
              const userData = { id: userDoc.id, ...userDoc.data() } as User;
              if (userData.isArchived) {
                handleLogout().then(() => {
                  if (typeof window !== "undefined") {
                    window.location.href = '/acceso-denegado';
                  }
                });
                return;
              }
              setCurrentUser(userData);
              localStorage.setItem(AUTH_USER_LOCALSTORAGE_KEY, JSON.stringify(userData));
              setIsLoading(false);
            } else {
              // Usuario autenticado sin perfil en Firestore: cerrar sesión sin borrar la cuenta Auth.
              handleLogout().finally(() => {
                if (typeof window !== "undefined") {
                  window.location.href = '/acceso-denegado';
                }
              });
            }
          }, (error) => {
            console.error("[Auth] Firestore listener error:", error);
            setIsLoading(false);
          });

        } catch (err) {
          console.error("[Auth] Verification failed:", err);
          setIsLoading(false);
        }

      } else {
        setCurrentUser(null);
        if (typeof window !== 'undefined') {
          localStorage.removeItem(AUTH_USER_LOCALSTORAGE_KEY);
          localStorage.removeItem(LOGIN_DATE_KEY);
        }
        setIsLoading(false);
      }
    }, (error) => {
      console.error("[Auth] State change error:", error);
      setIsLoading(false);
    });

    return () => {
      unsubscribeAuth();
      cleanupDocListener();
    };
  }, [cleanupDocListener, handleLogout]);

  // Auto-logout al cambio de día (también cubre suspensión de equipo vía visibilitychange)
  useEffect(() => {
    if (!currentUser) return;
    const checkDayRollover = () => {
      const savedDate = typeof window !== 'undefined' ? localStorage.getItem(LOGIN_DATE_KEY) : null;
      if (savedDate && savedDate !== getTodayMxKey()) {
        void handleLogout();
      }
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
  }, [currentUser, handleLogout]);

  return { currentUser, isLoading, handleLogout };
}
