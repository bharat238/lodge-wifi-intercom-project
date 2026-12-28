import { useCallback, useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { stayConverter } from '../../firebase/converters';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import type { StayDoc } from '../../firebase/types';

export interface StaysState {
  stays: StayDoc[];
  loading: boolean;
  error: string | null;
  retry: () => void;
}

/**
 * Single shared listener for the existing Stays query (orderBy checkInAt desc, limit 50).
 * Keeps the Today summary row and Stays tab in sync with zero extra Firestore reads.
 */
export function useStays(enabled: boolean): StaysState {
  const [stays, setStays] = useState<StayDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!services || !enabled) {
      setStays([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    const q = query(
      collection(services.db, 'stays').withConverter(stayConverter),
      orderBy('checkInAt', 'desc'),
      limit(50),
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setStays(snapshot.docs.map((d) => d.data()));
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(getUserFacingErrorMessage(err, 'Could not load stays.'));
        setLoading(false);
      },
    );

    return () => unsubscribe();
  }, [enabled, retryKey]);

  const retry = useCallback(() => {
    setRetryKey((k) => k + 1);
  }, []);

  return { stays, loading, error, retry };
}
