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
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { lodgeConfigConverter, stayConverter } from '../firebase/converters';
import { getUserFacingErrorMessage } from '../firebase/errors';
import { getFirebaseServices } from '../firebase/init';
import type { StayDoc } from '../firebase/types';
import { playDingSound } from '../lib/audio';
import { syncServerTime } from '../lib/serverTime';
import { useAuth } from '../features/auth/AuthContext';

export interface AppContextValue {
  soundEnabled: boolean;
  enableSound: () => void;
  online: boolean;
  serverOffsetMs: number;
  clockVerified: boolean;
  serverNowMs: number;
  hotelName: string;
  hotelNameLoading: boolean;
  hotelNameError: string | null;
  retryHotelName: () => void;
  getCachedStay: (stayId: string) => StayDoc | undefined;
  lookupStay: (stayId: string) => Promise<StayDoc | null>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const { staff } = useAuth();
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [clockVerified, setClockVerified] = useState(false);
  const [serverNowMs, setServerNowMs] = useState(() => Date.now());
  const [hotelName, setHotelName] = useState('');
  const [hotelNameLoading, setHotelNameLoading] = useState(false);
  const [hotelNameError, setHotelNameError] = useState<string | null>(null);
  const [hotelRetryKey, setHotelRetryKey] = useState(0);

  const stayCacheRef = useRef<Map<string, StayDoc>>(new Map());
  const pendingLookupsRef = useRef<Map<string, Promise<StayDoc | null>>>(new Map());

  const enableSound = useCallback(() => {
    setSoundEnabled(true);
    void playDingSound();
  }, []);

  // Online/offline tracking
  useEffect(() => {
    const handleOnline = (): void => setOnline(true);
    const handleOffline = (): void => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Server time sync on mount and on every return to foreground
  useEffect(() => {
    const services = getFirebaseServices();
    if (!services) {
      return;
    }

    let cancelled = false;
    const performSync = async (): Promise<void> => {
      const result = await syncServerTime(services.projectId);
      if (cancelled) {
        return;
      }
      setServerOffsetMs(result.offsetMs);
      setClockVerified(result.verified);
      setServerNowMs(Date.now() + result.offsetMs);
    };

    void performSync();

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        void performSync();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // 1-second local clock tick using stored server offset (zero extra Firestore reads)
  useEffect(() => {
    const interval = globalThis.setInterval(() => {
      setServerNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => globalThis.clearInterval(interval);
  }, [serverOffsetMs]);

  // Listen to lodge/config hotel name once staff is signed in
  useEffect(() => {
    const services = getFirebaseServices();
    if (!services || !staff) {
      setHotelName('');
      setHotelNameLoading(false);
      setHotelNameError(null);
      return;
    }

    setHotelNameLoading(true);
    setHotelNameError(null);

    const configRef = doc(services.db, 'lodge', 'config').withConverter(lodgeConfigConverter);
    const unsubscribe = onSnapshot(
      configRef,
      (snapshot) => {
        setHotelName(snapshot.exists() ? snapshot.data().hotelName.trim() : '');
        setHotelNameLoading(false);
        setHotelNameError(null);
      },
      (err) => {
        setHotelNameError(getUserFacingErrorMessage(err, 'Could not load lodge settings.'));
        setHotelNameLoading(false);
      },
    );

    return () => unsubscribe();
  }, [staff, hotelRetryKey]);

  const retryHotelName = useCallback(() => {
    setHotelRetryKey((k) => k + 1);
  }, []);

  const getCachedStay = useCallback((stayId: string): StayDoc | undefined => {
    return stayCacheRef.current.get(stayId);
  }, []);

  const lookupStay = useCallback(async (stayId: string): Promise<StayDoc | null> => {
    const cleanId = stayId.trim();
    if (!cleanId) {
      return null;
    }
    const cached = stayCacheRef.current.get(cleanId);
    if (cached) {
      return cached;
    }
    const existingPromise = pendingLookupsRef.current.get(cleanId);
    if (existingPromise) {
      return existingPromise;
    }

    const services = getFirebaseServices();
    if (!services) {
      return null;
    }

    const promise = (async () => {
      try {
        const ref = doc(services.db, 'stays', cleanId).withConverter(stayConverter);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const stay = snap.data();
          stayCacheRef.current.set(cleanId, stay);
          return stay;
        }
        return null;
      } catch {
        return null;
      } finally {
        pendingLookupsRef.current.delete(cleanId);
      }
    })();

    pendingLookupsRef.current.set(cleanId, promise);
    return promise;
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      soundEnabled,
      enableSound,
      online,
      serverOffsetMs,
      clockVerified,
      serverNowMs,
      hotelName,
      hotelNameLoading,
      hotelNameError,
      retryHotelName,
      getCachedStay,
      lookupStay,
    }),
    [
      soundEnabled,
      enableSound,
      online,
      serverOffsetMs,
      clockVerified,
      serverNowMs,
      hotelName,
      hotelNameLoading,
      hotelNameError,
      retryHotelName,
      getCachedStay,
      lookupStay,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside AppProvider');
  }
  return ctx;
}
