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
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { useAppContext } from '../../contexts/AppContext';
import { useAuth } from '../auth/AuthContext';
import { runtimeConfig } from '../../firebase/config';
import { callConverter, iceCandidateConverter } from '../../firebase/converters';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import type { CallDoc, StayDoc } from '../../firebase/types';
import { createRingtoneController, playSoftBeep } from '../../lib/audio';
import { CALL_RING_TIMEOUT_MS } from '../../lib/constants';
import {
  buildWaitingQueue,
  isFreshCallDoc,
  type QueueableCall,
} from './callWaiting';
import {
  CALL_BYE_CLOSE_DELAY_MS,
  CALL_DISCONNECTED_WARNING_MS,
  CALL_ENDED_BANNER_MS,
  RtcAudioSession,
  canAcceptIncomingCall,
  createMicrophoneStream,
  createPeerConnection,
  getCallMediaErrorMessage,
  isTerminalCallStatus,
  type ActiveCallState,
  type IceCandidatePayload,
} from './rtc';

export interface ActiveCallInfo {
  callId: string;
  stayId: string;
  roomNumber: string;
  guestName: string;
  direction: CallDoc['direction'];
}

export interface WaitingCallInfo {
  callId: string;
  stayId: string;
  roomNumber: string;
  guestName: string;
  createdAtMs: number;
  queuedAtMs: number;
}

interface QueueableCallDoc extends QueueableCall {
  doc: CallDoc;
}

export interface CallContextValue {
  callState: ActiveCallState;
  showCallEnded: boolean;
  activeCall: ActiveCallInfo | null;
  incomingCall: ActiveCallInfo | null;
  waitingCalls: WaitingCallInfo[];
  waitingNowMs: number;
  callError: string | null;
  muted: boolean;
  elapsedSeconds: number;
  liveCallDocs: CallDoc[];
  clearCallError: () => void;
  startOutgoingCall: (stay: StayDoc) => Promise<void>;
  answerIncomingCall: () => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  declineWaitingCall: (callId: string) => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMute: () => void;
}

const CallContext = createContext<CallContextValue | null>(null);

export function CallProvider({ children }: { children: ReactNode }) {
  const { staff } = useAuth();
  const { hotelName, lookupStay, online, serverOffsetMs } = useAppContext();

  const [callState, setCallState] = useState<ActiveCallState>('idle');
  const [showCallEnded, setShowCallEnded] = useState(false);
  const [activeCall, setActiveCall] = useState<ActiveCallInfo | null>(null);
  const [incomingCall, setIncomingCall] = useState<ActiveCallInfo | null>(null);
  const [incomingDoc, setIncomingDoc] = useState<CallDoc | null>(null);
  const [waitingCalls, setWaitingCalls] = useState<WaitingCallInfo[]>([]);
  const [waitingNowMs, setWaitingNowMs] = useState<number>(() => Date.now());
  const [callError, setCallError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [liveCallDocs, setLiveCallDocs] = useState<CallDoc[]>([]);

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringtoneRef = useRef(createRingtoneController());
  const sessionRef = useRef<RtcAudioSession | null>(null);
  const callDocUnsubRef = useRef<Unsubscribe | null>(null);
  const candidatesUnsubRef = useRef<Unsubscribe | null>(null);
  const missedTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const disconnectTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const endedBannerTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const byeCloseTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const callStartMsRef = useRef<number | null>(null);
  const callStateRef = useRef<ActiveCallState>('idle');
  const showCallEndedRef = useRef(false);
  const activeCallIdRef = useRef<string | null>(null);
  const incomingDocRef = useRef<CallDoc | null>(null);
  const latestRingingDocsRef = useRef<CallDoc[]>([]);
  const guestNamesRef = useRef<Map<string, string>>(new Map());
  const lookupInFlightRef = useRef<Set<string>>(new Set());
  const markedBusyIdsRef = useRef<Set<string>>(new Set());
  const beepedWaitingIdsRef = useRef<Set<string>>(new Set());
  const decliningWaitingIdsRef = useRef<Set<string>>(new Set());
  const serverOffsetMsRef = useRef(serverOffsetMs);

  useEffect(() => {
    serverOffsetMsRef.current = serverOffsetMs;
  }, [serverOffsetMs]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    showCallEndedRef.current = showCallEnded;
  }, [showCallEnded]);

  useEffect(() => {
    activeCallIdRef.current = activeCall?.callId ?? incomingDoc?.id ?? null;
  }, [activeCall, incomingDoc]);

  useEffect(() => {
    incomingDocRef.current = incomingDoc;
  }, [incomingDoc]);

  const clearDisconnectTimer = useCallback(() => {
    if (disconnectTimerRef.current !== null) {
      globalThis.clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
  }, []);

  const clearEndedBanner = useCallback(() => {
    if (endedBannerTimerRef.current !== null) {
      globalThis.clearTimeout(endedBannerTimerRef.current);
      endedBannerTimerRef.current = null;
    }
    showCallEndedRef.current = false;
    setShowCallEnded(false);
  }, []);

  const triggerCallEndedBanner = useCallback(() => {
    if (endedBannerTimerRef.current !== null) {
      globalThis.clearTimeout(endedBannerTimerRef.current);
    }
    showCallEndedRef.current = true;
    setShowCallEnded(true);
    endedBannerTimerRef.current = globalThis.setTimeout(() => {
      endedBannerTimerRef.current = null;
      showCallEndedRef.current = false;
      setShowCallEnded(false);
    }, CALL_ENDED_BANNER_MS);
  }, []);

  const cleanupSession = useCallback(
    (options?: { showEndedBanner?: boolean; preserveSession?: RtcAudioSession | null }) => {
      ringtoneRef.current.stop();
      clearDisconnectTimer();
      if (missedTimerRef.current !== null) {
        globalThis.clearTimeout(missedTimerRef.current);
        missedTimerRef.current = null;
      }
      if (byeCloseTimerRef.current !== null) {
        globalThis.clearTimeout(byeCloseTimerRef.current);
        byeCloseTimerRef.current = null;
      }
      callDocUnsubRef.current?.();
      callDocUnsubRef.current = null;
      candidatesUnsubRef.current?.();
      candidatesUnsubRef.current = null;

      const currentSession = sessionRef.current;
      sessionRef.current = null;
      if (currentSession && currentSession !== options?.preserveSession) {
        currentSession.close();
      }

      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = null;
      }
      callStartMsRef.current = null;
      incomingDocRef.current = null;
      setElapsedSeconds(0);
      setMuted(false);
      setActiveCall(null);
      setIncomingCall(null);
      setIncomingDoc(null);
      callStateRef.current = 'idle';
      setCallState('idle');
      setCallError(null);

      if (options?.showEndedBanner) {
        triggerCallEndedBanner();
      }
    },
    [clearDisconnectTimer, triggerCallEndedBanner],
  );

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupSession();
      if (endedBannerTimerRef.current !== null) {
        globalThis.clearTimeout(endedBannerTimerRef.current);
        endedBannerTimerRef.current = null;
      }
    };
  }, [cleanupSession]);

  // Call duration timer while in_call
  useEffect(() => {
    if (callState !== 'in_call') {
      return;
    }
    if (callStartMsRef.current === null) {
      callStartMsRef.current = Date.now();
    }
    const interval = globalThis.setInterval(() => {
      if (callStartMsRef.current !== null) {
        setElapsedSeconds(Math.floor((Date.now() - callStartMsRef.current) / 1000));
      }
    }, 1000);
    return () => globalThis.clearInterval(interval);
  }, [callState]);

  const handleConnectionStateChange = useCallback(
    (state: string) => {
      if (state === 'connected') {
        clearDisconnectTimer();
        setCallError(null);
        return;
      }
      if (state === 'disconnected') {
        clearDisconnectTimer();
        disconnectTimerRef.current = globalThis.setTimeout(() => {
          disconnectTimerRef.current = null;
          if (sessionRef.current) {
            setCallError('Audio connection interrupted. Waiting to reconnect...');
          }
        }, CALL_DISCONNECTED_WARNING_MS);
        return;
      }
      if (state === 'failed') {
        clearDisconnectTimer();
        setCallError('Call connection lost due to network error.');
      }
    },
    [clearDisconnectTimer],
  );

  const handleRemoteBye = useCallback(
    (callId: string) => {
      if (callId) {
        decliningWaitingIdsRef.current.add(callId);
      }
      cleanupSession({ showEndedBanner: true });
      const services = getFirebaseServices();
      if (services && callId) {
        void updateDoc(doc(services.db, 'calls', callId), {
          status: 'ended',
          endedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
    },
    [cleanupSession],
  );

  const ensureGuestName = useCallback(
    (stayId: string) => {
      if (!stayId || guestNamesRef.current.has(stayId) || lookupInFlightRef.current.has(stayId)) {
        return;
      }
      lookupInFlightRef.current.add(stayId);
      void lookupStay(stayId)
        .then((stay) => {
          if (!stay) {
            return;
          }
          guestNamesRef.current.set(stayId, stay.guestName);
          setIncomingCall((prev) =>
            prev && prev.stayId === stayId ? { ...prev, guestName: stay.guestName } : prev,
          );
          setWaitingCalls((prev) =>
            prev.map((item) =>
              item.stayId === stayId ? { ...item, guestName: stay.guestName } : item,
            ),
          );
        })
        .finally(() => {
          lookupInFlightRef.current.delete(stayId);
        });
    },
    [lookupStay],
  );

  const ringIncomingCandidate = useCallback(
    (candidate: CallDoc) => {
      clearEndedBanner();
      incomingDocRef.current = candidate;
      callStateRef.current = 'incoming';
      activeCallIdRef.current = candidate.id;
      setIncomingDoc(candidate);
      setCallState('incoming');
      setIncomingCall({
        callId: candidate.id,
        stayId: candidate.stayId,
        roomNumber: candidate.roomNumber,
        guestName: guestNamesRef.current.get(candidate.stayId) ?? 'Guest',
        direction: candidate.direction,
      });
      setCallError(null);
      ringtoneRef.current.start();
      ensureGuestName(candidate.stayId);
    },
    [clearEndedBanner, ensureGuestName],
  );

  const syncWaitingAndPromote = useCallback(() => {
    const services = getFirebaseServices();
    const docs = latestRingingDocsRef.current;
    const nowMs = Date.now() + serverOffsetMsRef.current;

    // Drop stale declining markers once Firestore no longer returns those docs.
    const liveIds = new Set(docs.map((d) => d.id));
    for (const id of decliningWaitingIdsRef.current) {
      if (!liveIds.has(id)) {
        decliningWaitingIdsRef.current.delete(id);
      }
    }

    const queueable: QueueableCallDoc[] = docs
      .filter((d) => !decliningWaitingIdsRef.current.has(d.id))
      .map((d) => ({
        id: d.id,
        direction: d.direction,
        status: d.status,
        createdAtMs: d.createdAt.toMillis(),
        lineBusy: d.lineBusy,
        queuedAtMs: d.queuedAt?.toMillis(),
        doc: d,
      }));

    const queue = buildWaitingQueue(queueable, {
      currentCallId: activeCallIdRef.current,
      nowMs,
    });

    // When idle and "Call ended" has finished, ring the oldest waiting call (never auto-answer).
    if (callStateRef.current === 'idle' && !showCallEndedRef.current) {
      const next = queue[0];
      if (
        next &&
        canAcceptIncomingCall(callStateRef.current, activeCallIdRef.current, next.id)
      ) {
        ringIncomingCandidate(next.doc);
        const remaining = queue.slice(1);
        setWaitingCalls(
          remaining.map((item) => {
            ensureGuestName(item.doc.stayId);
            return {
              callId: item.id,
              stayId: item.doc.stayId,
              roomNumber: item.doc.roomNumber,
              guestName: guestNamesRef.current.get(item.doc.stayId) ?? 'Guest',
              createdAtMs: item.createdAtMs,
              queuedAtMs: item.queuedAtMs ?? item.createdAtMs,
            };
          }),
        );
        return;
      }
      setWaitingCalls([]);
      return;
    }

    // While busy (incoming, calling, connected) or during "Call ended", keep new calls queued.
    setWaitingNowMs(nowMs);
    const nextWaiting: WaitingCallInfo[] = [];
    for (const item of queue) {
      if (services && !item.lineBusy && !markedBusyIdsRef.current.has(item.id)) {
        markedBusyIdsRef.current.add(item.id);
        void updateDoc(doc(services.db, 'calls', item.id), {
          lineBusy: true,
          queuedAt: serverTimestamp(),
        }).catch(() => {
          markedBusyIdsRef.current.delete(item.id);
        });
      }

      if (!beepedWaitingIdsRef.current.has(item.id)) {
        beepedWaitingIdsRef.current.add(item.id);
        playSoftBeep();
      }

      ensureGuestName(item.doc.stayId);
      nextWaiting.push({
        callId: item.id,
        stayId: item.doc.stayId,
        roomNumber: item.doc.roomNumber,
        guestName: guestNamesRef.current.get(item.doc.stayId) ?? 'Guest',
        createdAtMs: item.createdAtMs,
        queuedAtMs: item.queuedAtMs ?? item.createdAtMs,
      });
    }
    setWaitingCalls(nextWaiting);
  }, [ensureGuestName, ringIncomingCandidate]);

  // Re-evaluate waiting queue when call state or "Call ended" banner finishes.
  useEffect(() => {
    if (!staff) {
      return;
    }
    syncWaitingAndPromote();
  }, [staff, callState, showCallEnded, syncWaitingAndPromote]);

  // Tick waiting time display and drop expired waiting calls once per second.
  const hasWaitingCalls = waitingCalls.length > 0;
  useEffect(() => {
    if (!hasWaitingCalls) {
      return;
    }
    const interval = globalThis.setInterval(() => {
      const nowMs = Date.now() + serverOffsetMsRef.current;
      setWaitingNowMs(nowMs);
      syncWaitingAndPromote();
    }, 1000);
    return () => globalThis.clearInterval(interval);
  }, [hasWaitingCalls, syncWaitingAndPromote]);

  // Incoming ringing calls listener
  useEffect(() => {
    const services = getFirebaseServices();
    if (!services || !staff) {
      latestRingingDocsRef.current = [];
      setLiveCallDocs([]);
      setWaitingCalls([]);
      return;
    }

    const q = query(
      collection(services.db, 'calls').withConverter(callConverter),
      where('status', '==', 'ringing'),
      where('direction', '==', 'guest_to_reception'),
      limit(10),
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => d.data());
        latestRingingDocsRef.current = docs;
        setLiveCallDocs(docs);

        const nowMs = Date.now() + serverOffsetMsRef.current;

        // If we had an incoming call ringing and it is no longer ringing or fresh, stop ringing.
        const currentIncoming = incomingDocRef.current;
        if (callStateRef.current === 'incoming' && currentIncoming) {
          const stillRinging = docs.some(
            (d) =>
              d.id === currentIncoming.id &&
              isFreshCallDoc({ createdAtMs: d.createdAt.toMillis(), lineBusy: d.lineBusy }, nowMs),
          );
          if (!stillRinging) {
            cleanupSession();
            return;
          }
        }

        syncWaitingAndPromote();
      },
      (err) => {
        setCallError(getUserFacingErrorMessage(err, 'Could not listen for incoming calls.'));
      },
    );

    return () => unsubscribe();
  }, [staff, cleanupSession, syncWaitingAndPromote]);

  const attachRemoteStream = useCallback((stream: MediaStream) => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) {
      return;
    }
    audioEl.srcObject = stream;
    void audioEl.play().catch(() => {
      setCallError('Audio playback was blocked. Click Enable sound and try again.');
    });
  }, []);

  const answerIncomingCall = useCallback(async () => {
    const services = getFirebaseServices();
    const targetDoc = incomingDocRef.current;
    const info = incomingCall;
    if (!services || !targetDoc || !info) {
      return;
    }

    ringtoneRef.current.stop();
    clearEndedBanner();
    setCallError(null);

    if (!online) {
      setCallError('You are offline. Cannot answer the call right now.');
      return;
    }

    let localStream: MediaStream;
    try {
      localStream = await createMicrophoneStream();
    } catch (err) {
      setCallError(getCallMediaErrorMessage(err));
      return;
    }

    const pc = createPeerConnection(runtimeConfig.iceServers);
    const calleeCandidatesRef = collection(
      services.db,
      'calls',
      targetDoc.id,
      'calleeCandidates',
    );
    const callerCandidatesRef = collection(
      services.db,
      'calls',
      targetDoc.id,
      'callerCandidates',
    ).withConverter(iceCandidateConverter);

    const session = new RtcAudioSession(pc, localStream, {
      onLocalCandidate: (candidate) => {
        void addDoc(calleeCandidatesRef, candidate).catch(() => {
          // Ignore individual candidate write failures if call is ending.
        });
      },
      onRemoteStream: attachRemoteStream,
      onRemoteBye: () => handleRemoteBye(targetDoc.id),
      onConnectionStateChange: handleConnectionStateChange,
    });
    sessionRef.current = session;

    try {
      const answer = await session.acceptOfferAndCreateAnswer(targetDoc.offer);

      candidatesUnsubRef.current = onSnapshot(callerCandidatesRef, (snapshot) => {
        for (const change of snapshot.docChanges()) {
          if (change.type === 'added') {
            const c = change.doc.data();
            session.addRemoteCandidate({
              candidate: c.candidate,
              sdpMid: c.sdpMid,
              sdpMLineIndex: c.sdpMLineIndex,
            });
          }
        }
      });

      const callRef = doc(services.db, 'calls', targetDoc.id).withConverter(callConverter);
      incomingDocRef.current = null;
      await updateDoc(callRef, {
        answer,
        status: 'answered',
      });
      if (sessionRef.current !== session) return;

      callStartMsRef.current = Date.now();
      setActiveCall(info);
      setIncomingCall(null);
      setIncomingDoc(null);
      setCallState('in_call');

      callDocUnsubRef.current = onSnapshot(callRef, (snap) => {
        if (!snap.exists()) {
          cleanupSession({ showEndedBanner: true });
          return;
        }
        if (isTerminalCallStatus(snap.data().status)) {
          cleanupSession({ showEndedBanner: true });
        }
      });
    } catch (err) {
      cleanupSession();
      setCallError(getUserFacingErrorMessage(err, 'Could not answer the call.'));
    }
  }, [
    incomingCall,
    online,
    attachRemoteStream,
    cleanupSession,
    clearEndedBanner,
    handleConnectionStateChange,
    handleRemoteBye,
  ]);

  const declineIncomingCall = useCallback(async () => {
    const services = getFirebaseServices();
    const targetDoc = incomingDocRef.current;
    if (targetDoc) {
      decliningWaitingIdsRef.current.add(targetDoc.id);
    }
    cleanupSession();
    if (!services || !targetDoc) {
      return;
    }

    try {
      await updateDoc(doc(services.db, 'calls', targetDoc.id), {
        status: 'declined',
        endedAt: serverTimestamp(),
      });
    } catch (err) {
      decliningWaitingIdsRef.current.delete(targetDoc.id);
      setCallError(getUserFacingErrorMessage(err, 'Could not decline the call.'));
    }
  }, [cleanupSession]);

  const declineWaitingCall = useCallback(async (callId: string) => {
    const services = getFirebaseServices();
    if (!services || !callId) {
      return;
    }

    decliningWaitingIdsRef.current.add(callId);
    setWaitingCalls((prev) => prev.filter((item) => item.callId !== callId));

    try {
      await updateDoc(doc(services.db, 'calls', callId), {
        status: 'declined',
        endedAt: serverTimestamp(),
      });
    } catch (err) {
      decliningWaitingIdsRef.current.delete(callId);
      setCallError(getUserFacingErrorMessage(err, 'Could not decline waiting call.'));
    }
  }, []);

  const startOutgoingCall = useCallback(
    async (stay: StayDoc) => {
      const services = getFirebaseServices();
      if (!services || !staff) {
        return;
      }
      if (callStateRef.current !== 'idle') {
        setCallError('Finish the current call before starting another one.');
        return;
      }
      if (!online) {
        setCallError('You are offline. Cannot place a call.');
        return;
      }

      clearEndedBanner();
      setCallError(null);

      let localStream: MediaStream;
      try {
        localStream = await createMicrophoneStream();
      } catch (err) {
        setCallError(getCallMediaErrorMessage(err));
        return;
      }

      const pendingLocalCandidates: IceCandidatePayload[] = [];
      let createdCallId: string | null = null;

      const pc = createPeerConnection(runtimeConfig.iceServers);
      const session = new RtcAudioSession(pc, localStream, {
        onLocalCandidate: (candidate) => {
          if (!createdCallId) {
            pendingLocalCandidates.push(candidate);
            return;
          }
          void addDoc(
            collection(services.db, 'calls', createdCallId, 'callerCandidates'),
            candidate,
          ).catch(() => undefined);
        },
        onRemoteStream: attachRemoteStream,
        onRemoteBye: () => {
          if (createdCallId) {
            handleRemoteBye(createdCallId);
          } else {
            cleanupSession({ showEndedBanner: true });
          }
        },
        onConnectionStateChange: handleConnectionStateChange,
      });
      sessionRef.current = session;

      try {
        const offer = await session.createOffer();
        const docRef = await addDoc(collection(services.db, 'calls'), {
          stayId: stay.code,
          roomNumber: stay.roomNumber,
          hotelName: hotelName.trim() || 'Reception',
          direction: 'reception_to_guest',
          status: 'ringing',
          createdAt: serverTimestamp(),
          offer,
        });
        createdCallId = docRef.id;

        // Flush any ICE candidates collected before addDoc resolved
        const callerCandidatesCol = collection(
          services.db,
          'calls',
          createdCallId,
          'callerCandidates',
        );
        for (const candidate of pendingLocalCandidates) {
          void addDoc(callerCandidatesCol, candidate).catch(() => undefined);
        }
        pendingLocalCandidates.length = 0;

        setActiveCall({
          callId: createdCallId,
          stayId: stay.code,
          roomNumber: stay.roomNumber,
          guestName: stay.guestName,
          direction: 'reception_to_guest',
        });
        setCallState('calling');

        // Listen for guest ICE candidates
        const calleeCandidatesCol = collection(
          services.db,
          'calls',
          createdCallId,
          'calleeCandidates',
        ).withConverter(iceCandidateConverter);

        candidatesUnsubRef.current = onSnapshot(calleeCandidatesCol, (snapshot) => {
          for (const change of snapshot.docChanges()) {
            if (change.type === 'added') {
              const c = change.doc.data();
              session.addRemoteCandidate({
                candidate: c.candidate,
                sdpMid: c.sdpMid,
                sdpMLineIndex: c.sdpMLineIndex,
              });
            }
          }
        });

        // Listen for answer or end/decline
        const callDocRef = doc(services.db, 'calls', createdCallId).withConverter(callConverter);
        callDocUnsubRef.current = onSnapshot(callDocRef, (snap) => {
          if (!snap.exists()) {
            cleanupSession({ showEndedBanner: true });
            return;
          }
          const data = snap.data();
          if (data.status === 'answered' && data.answer) {
            if (missedTimerRef.current !== null) {
              globalThis.clearTimeout(missedTimerRef.current);
              missedTimerRef.current = null;
            }
            void session.setAnswer(data.answer).catch(() => {
              setCallError('Could not complete audio handshake.');
            });
            if (callStartMsRef.current === null) {
              callStartMsRef.current = Date.now();
            }
            setCallState('in_call');
          } else if (isTerminalCallStatus(data.status)) {
            if (data.status === 'declined') {
              cleanupSession();
              setCallError('The guest declined the call.');
            } else if (data.status === 'missed') {
              cleanupSession();
              setCallError('No answer from the guest.');
            } else {
              cleanupSession({ showEndedBanner: true });
            }
          }
        });

        // Auto mark as missed after 45 seconds if unanswered
        missedTimerRef.current = globalThis.setTimeout(() => {
          if (callStateRef.current === 'calling' && createdCallId) {
            void updateDoc(doc(services.db, 'calls', createdCallId), {
              status: 'missed',
              endedAt: serverTimestamp(),
            }).catch(() => undefined);
            cleanupSession();
            setCallError('No answer after 45 seconds.');
          }
        }, CALL_RING_TIMEOUT_MS);
      } catch (err) {
        cleanupSession();
        setCallError(getUserFacingErrorMessage(err, 'Could not start the call.'));
      }
    },
    [
      staff,
      hotelName,
      online,
      attachRemoteStream,
      cleanupSession,
      clearEndedBanner,
      handleConnectionStateChange,
      handleRemoteBye,
    ],
  );

  const endActiveCall = useCallback(async () => {
    const services = getFirebaseServices();
    const callId = activeCall?.callId ?? null;
    if (callId) {
      decliningWaitingIdsRef.current.add(callId);
    }
    const activeSession = sessionRef.current;
    const sentBye = activeSession?.sendBye() ?? false;

    if (sentBye && activeSession) {
      cleanupSession({ showEndedBanner: true, preserveSession: activeSession });
      byeCloseTimerRef.current = globalThis.setTimeout(() => {
        byeCloseTimerRef.current = null;
        activeSession.close();
      }, CALL_BYE_CLOSE_DELAY_MS);
    } else {
      cleanupSession({ showEndedBanner: true });
    }

    if (!services || !callId) {
      return;
    }

    try {
      await updateDoc(doc(services.db, 'calls', callId), {
        status: 'ended',
        endedAt: serverTimestamp(),
      });
    } catch (err) {
      setCallError(getUserFacingErrorMessage(err, 'Could not update call status.'));
    }
  }, [activeCall, cleanupSession]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      sessionRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const clearCallError = useCallback(() => {
    setCallError(null);
  }, []);

  const value = useMemo<CallContextValue>(
    () => ({
      callState,
      showCallEnded,
      activeCall,
      incomingCall,
      waitingCalls,
      waitingNowMs,
      callError,
      muted,
      elapsedSeconds,
      liveCallDocs,
      clearCallError,
      startOutgoingCall,
      answerIncomingCall,
      declineIncomingCall,
      declineWaitingCall,
      endActiveCall,
      toggleMute,
    }),
    [
      callState,
      showCallEnded,
      activeCall,
      incomingCall,
      waitingCalls,
      waitingNowMs,
      callError,
      muted,
      elapsedSeconds,
      liveCallDocs,
      clearCallError,
      startOutgoingCall,
      answerIncomingCall,
      declineIncomingCall,
      declineWaitingCall,
      endActiveCall,
      toggleMute,
    ],
  );

  return (
    <CallContext.Provider value={value}>
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      {children}
    </CallContext.Provider>
  );
}

export function useCalls(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error('useCalls must be used inside CallProvider');
  }
  return ctx;
}
