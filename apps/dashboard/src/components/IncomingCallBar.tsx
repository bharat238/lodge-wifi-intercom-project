import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, PhoneIncoming } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { IncomingCallEvent, TurnCredentials } from '../types.ts';
import { requestMicAccess, startDeskRingtone, stopDeskRingtone } from '../utils/audio.ts';
import { formatDurationSeconds } from '../utils/format.ts';

interface IncomingCallBarProps {
  socket: Socket | null;
  incomingCall: IncomingCallEvent | null;
  activeCall: {
    callId: string;
    roomNumber: string;
    guestName: string;
    turn: TurnCredentials;
  } | null;
  onClearCall: () => void;
}

export const IncomingCallBar: React.FC<IncomingCallBarProps> = ({
  socket,
  incomingCall,
  activeCall,
  onClearCall,
}) => {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [ringCountdown, setRingCountdown] = useState(30);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Play ringtone & track 30s timeout while ringing
  useEffect(() => {
    if (!incomingCall || activeCall) {
      stopDeskRingtone();
      return;
    }
    const timeout = incomingCall.timeoutSeconds || 30;
    queueMicrotask(() => setRingCountdown(timeout));
    startDeskRingtone();
    const timer = window.setInterval(() => {
      setRingCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => {
      window.clearInterval(timer);
      stopDeskRingtone();
    };
  }, [incomingCall, activeCall]);

  // Connected timer + WebRTC relay peer initialization (LAN coturn UDP 3478)
  useEffect(() => {
    if (!activeCall || !socket) {
      return;
    }

    let cancelled = false;
    const call = activeCall;
    queueMicrotask(() => {
      setElapsedSeconds(0);
      setMuted(false);
    });

    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);

    const activeSocket = socket;

    async function setupPeer() {
      try {
        const pc = new RTCPeerConnection({
          iceServers: [
            {
              urls: call.turn.urls,
              username: call.turn.username,
              credential: call.turn.credential,
            },
          ],
          iceTransportPolicy: 'relay',
        });
        peerRef.current = pc;

        let ready = false;
        let bufferedOffer: { callId: string; sdp: string } | null = null;
        const bufferedIce: RTCIceCandidateInit[] = [];

        pc.ontrack = (event) => {
          if (audioRef.current && event.streams[0]) {
            audioRef.current.srcObject = event.streams[0];
          }
        };

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            activeSocket.emit('webrtc:ice', {
              callId: call.callId,
              candidate: {
                candidate: event.candidate.candidate,
                sdpMid: event.candidate.sdpMid,
                sdpMLineIndex: event.candidate.sdpMLineIndex,
              },
            });
          }
        };

        pc.oniceconnectionstatechange = () => {
          if (pc.iceConnectionState === 'connected') {
            activeSocket.emit('call:connected', { callId: call.callId });
          }
        };

        const handleOffer = async (payload: { callId: string; sdp: string }) => {
          if (payload.callId !== call.callId) return;
          if (!ready) {
            bufferedOffer = payload;
            return;
          }
          await pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          activeSocket.emit('webrtc:answer', {
            callId: call.callId,
            sdp: answer.sdp ?? '',
            type: 'answer',
          });
          for (const candidate of bufferedIce.splice(0)) {
            await pc.addIceCandidate(candidate).catch(() => undefined);
          }
        };

        const handleIce = async (payload: { callId: string; candidate: RTCIceCandidateInit }) => {
          if (payload.callId !== call.callId) return;
          if (!ready) {
            bufferedIce.push(payload.candidate);
            return;
          }
          await pc.addIceCandidate(payload.candidate).catch(() => undefined);
        };

        activeSocket.on('webrtc:offer', handleOffer as unknown as (...args: unknown[]) => void);
        activeSocket.on('webrtc:ice', handleIce as unknown as (...args: unknown[]) => void);

        const stream = await requestMicAccess().catch(() => null);
        if (cancelled) {
          stream?.getTracks().forEach((t) => t.stop());
          pc.close();
          return;
        }
        if (stream) {
          streamRef.current = stream;
          stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        }

        ready = true;
        if (bufferedOffer) {
          const pending = bufferedOffer;
          bufferedOffer = null;
          await handleOffer(pending);
        }
      } catch {
        // Fallback smoothly if mic/WebRTC device unavailable on test PC
      }
    }

    void setupPeer();

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      socket.off('webrtc:offer');
      socket.off('webrtc:ice');
      peerRef.current?.close();
      peerRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [activeCall, socket]);

  if (!incomingCall && !activeCall) return null;

  function handleAccept() {
    if (!socket || !incomingCall) return;
    stopDeskRingtone();
    socket.emit('call:accept', { callId: incomingCall.callId });
  }

  function handleDecline() {
    if (!socket || !incomingCall) return;
    stopDeskRingtone();
    socket.emit('call:reject', { callId: incomingCall.callId });
    onClearCall();
  }

  function handleEndCall() {
    if (!socket || !activeCall) return;
    socket.emit('call:end', { callId: activeCall.callId });
    onClearCall();
  }

  function handleToggleMute() {
    const nextMuted = !muted;
    setMuted(nextMuted);
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
  }

  return (
    <div
      role="region"
      aria-label="Room intercom call bar"
      className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:bottom-6 md:w-[540px] z-50 rounded-xl border border-[var(--border)] bg-[var(--primary)] text-[var(--on-primary)] p-4 shadow-lg"
    >
      <audio ref={audioRef} autoPlay playsInline className="hidden" />

      {activeCall ? (
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-lg bg-[var(--accent)] text-[#141413] flex items-center justify-center shrink-0">
              <Phone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold tracking-tight whitespace-nowrap">
                  Room {activeCall.roomNumber}
                </span>
                <span className="text-xs opacity-75">·</span>
                <span className="text-sm font-mono-tabular tnum font-semibold">
                  Connected {formatDurationSeconds(elapsedSeconds)}
                </span>
              </div>
              <p className="text-xs opacity-80 truncate">{activeCall.guestName}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleMute}
              className="min-h-[44px] px-3.5 rounded-lg border border-current/25 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{muted ? 'Unmute' : 'Mute'}</span>
            </button>
            <button
              type="button"
              onClick={handleEndCall}
              className="min-h-[44px] px-4 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <PhoneOff className="w-4 h-4" />
              <span>End Call</span>
            </button>
          </div>
        </div>
      ) : incomingCall ? (
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-lg bg-[var(--accent)] text-[#141413] flex items-center justify-center shrink-0 animate-pulse">
              <PhoneIncoming className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold tracking-tight whitespace-nowrap">
                  Room {incomingCall.roomNumber}
                </span>
                <span className="text-xs font-mono-tabular tnum opacity-80">
                  Ringing ({ringCountdown}s)
                </span>
              </div>
              <p className="text-xs opacity-80 truncate">{incomingCall.guestName}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDecline}
              className="min-h-[44px] px-3.5 rounded-lg border border-current/25 text-xs font-semibold hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={handleAccept}
              className="min-h-[44px] px-4 rounded-lg bg-[#2E6F40] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <Phone className="w-4 h-4" />
              <span>Accept</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
