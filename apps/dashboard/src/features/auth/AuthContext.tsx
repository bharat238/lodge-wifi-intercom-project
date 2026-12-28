import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { staffConverter } from '../../firebase/converters';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import type { StaffDoc } from '../../firebase/types';
import { INACTIVITY_SIGNOUT_MS } from '../../lib/constants';

export interface AuthContextValue {
  staff: StaffDoc | null;
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  isManagerOrAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<StaffDoc | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const inactivityTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  const logout = useCallback(async () => {
    const services = getFirebaseServices();
    if (!services) {
      return;
    }
    setAuthError(null);
    await signOut(services.auth);
    setStaff(null);
  }, []);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    const unsubscribe = onAuthStateChanged(services.auth, async (user) => {
      if (cancelled) {
        return;
      }
      if (!user) {
        setStaff(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const staffRef = doc(services.db, 'staff', user.uid).withConverter(staffConverter);
        const snap = await getDoc(staffRef);
        if (cancelled) {
          return;
        }
        if (!snap.exists() || !snap.data().active) {
          setAuthError('This account is not allowed. Ask the manager.');
          await signOut(services.auth);
          setStaff(null);
        } else {
          setStaff(snap.data());
          setAuthError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setAuthError(getUserFacingErrorMessage(err, 'Could not verify staff account.'));
          await signOut(services.auth);
          setStaff(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Auto sign-out after 12 hours of inactivity
  useEffect(() => {
    if (!staff) {
      if (inactivityTimerRef.current !== null) {
        globalThis.clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
      return;
    }

    const resetTimer = (): void => {
      if (inactivityTimerRef.current !== null) {
        globalThis.clearTimeout(inactivityTimerRef.current);
      }
      inactivityTimerRef.current = globalThis.setTimeout(() => {
        void logout().then(() => {
          setAuthError('Signed out after 12 hours of inactivity.');
        });
      }, INACTIVITY_SIGNOUT_MS);
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const;
    for (const eventName of events) {
      window.addEventListener(eventName, resetTimer, { passive: true });
    }
    resetTimer();

    return () => {
      for (const eventName of events) {
        window.removeEventListener(eventName, resetTimer);
      }
      if (inactivityTimerRef.current !== null) {
        globalThis.clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
    };
  }, [staff, logout]);

  const login = useCallback(async (email: string, password: string) => {
    const services = getFirebaseServices();
    if (!services) {
      throw new Error('Firebase is not configured.');
    }
    setAuthError(null);
    setLoading(true);
    try {
      await signInWithEmailAndPassword(services.auth, email.trim(), password);
    } catch (err) {
      setAuthError(getUserFacingErrorMessage(err, 'Could not sign in.'));
      setLoading(false);
      throw err;
    }
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      staff,
      loading,
      authError,
      clearAuthError,
      login,
      logout,
      isManagerOrAdmin: staff?.role === 'manager' || staff?.role === 'admin',
    }),
    [staff, loading, authError, clearAuthError, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
