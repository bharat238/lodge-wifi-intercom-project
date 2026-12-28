import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { useAppContext } from '../../contexts/AppContext';
import { useAuth } from '../auth/AuthContext';
import { guestRequestConverter } from '../../firebase/converters';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import type { GuestRequestDoc } from '../../firebase/types';
import { playDingSound, speakAnnouncement } from '../../lib/audio';
import {
  REQUEST_REPEAT_INTERVAL_MS,
  getSpokenRequestPhrase,
} from '../../lib/constants';
import { RequestAlertScheduler } from './alertScheduler';

export interface OpenRequestsState {
  requests: GuestRequestDoc[];
  guestNames: Record<string, string>;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

export function useOpenRequests(): OpenRequestsState {
  const { staff } = useAuth();
  const { soundEnabled, lookupStay } = useAppContext();

  const [requests, setRequests] = useState<GuestRequestDoc[]>([]);
  const [guestNames, setGuestNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const schedulerRef = useRef<RequestAlertScheduler | null>(null);
  const cancelSpeakRef = useRef<(() => void) | null>(null);

  // Create alert scheduler once
  useEffect(() => {
    const scheduler = new RequestAlertScheduler({
      intervalMs: REQUEST_REPEAT_INTERVAL_MS,
      onAnnounce: (event, done) => {
        if (event.isFirst) {
          void playDingSound().then(() => {
            cancelSpeakRef.current = speakAnnouncement(event.phrase, done);
          });
        } else {
          cancelSpeakRef.current = speakAnnouncement(event.phrase, done);
        }
      },
    });
    schedulerRef.current = scheduler;

    return () => {
      cancelSpeakRef.current?.();
      cancelSpeakRef.current = null;
      scheduler.dispose();
      schedulerRef.current = null;
    };
  }, []);

  // Sync soundEnabled flag with scheduler
  useEffect(() => {
    if (!soundEnabled) {
      cancelSpeakRef.current?.();
      cancelSpeakRef.current = null;
    }
    schedulerRef.current?.setSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  // Listen to open requests
  useEffect(() => {
    const services = getFirebaseServices();
    if (!services || !staff) {
      setRequests([]);
      setLoading(false);
      setError(null);
      schedulerRef.current?.syncOpenRequests([]);
      return;
    }

    setLoading(true);
    setError(null);

    const q = query(
      collection(services.db, 'requests').withConverter(guestRequestConverter),
      where('status', '==', 'open'),
      orderBy('createdAt', 'asc'),
      limit(100),
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => d.data());
        setRequests(docs);
        setLoading(false);
        setError(null);

        schedulerRef.current?.syncOpenRequests(
          docs.map((req) => ({
            id: req.id,
            phrase: getSpokenRequestPhrase(req.type, req.roomNumber, req.note),
          })),
        );

        // Cache guest names without re-reading already loaded stays
        for (const req of docs) {
          void lookupStay(req.stayId).then((stay) => {
            if (!stay) {
              return;
            }
            setGuestNames((prev) => {
              if (prev[req.stayId] === stay.guestName) {
                return prev;
              }
              return { ...prev, [req.stayId]: stay.guestName };
            });
          });
        }
      },
      (err) => {
        setError(getUserFacingErrorMessage(err, 'Could not load open requests.'));
        setLoading(false);
      },
    );

    return () => unsubscribe();
  }, [staff, retryKey, lookupStay]);

  // Update browser tab title with open count badge
  useEffect(() => {
    if (requests.length > 0) {
      document.title = `(${requests.length}) LodgeLink`;
    } else {
      document.title = 'LodgeLink';
    }
    return () => {
      document.title = 'LodgeLink';
    };
  }, [requests.length]);

  const retry = useCallback(() => {
    setRetryKey((k) => k + 1);
  }, []);

  return { requests, guestNames, loading, error, retry };
}
