import type { CallStatus, SessionDescriptionPayload } from '../../firebase/types';

export interface IceCandidatePayload {
  candidate: string;
  sdpMid: string;
  sdpMLineIndex: number;
}

export type ActiveCallState = 'idle' | 'calling' | 'incoming' | 'in_call';

export const INCOMING_CALL_MAX_AGE_MS = 60_000;
export const CALL_DISCONNECTED_WARNING_MS = 5_000;
export const CALL_ENDED_BANNER_MS = 1_500;
export const CALL_BYE_CLOSE_DELAY_MS = 200;
export const CONTROL_CHANNEL_LABEL = 'control';
export const CONTROL_CHANNEL_ID = 0;
export const CONTROL_BYE_MESSAGE = 'bye';

const ALLOWED_STATUS_TRANSITIONS: Record<CallStatus, readonly CallStatus[]> = {
  ringing: ['answered', 'declined', 'ended', 'missed'],
  answered: ['ended'],
  ended: [],
  declined: [],
  missed: [],
};

export function isValidCallTransition(from: CallStatus, to: CallStatus): boolean {
  return ALLOWED_STATUS_TRANSITIONS[from].includes(to);
}

export function isTerminalCallStatus(status: CallStatus): boolean {
  return status === 'ended' || status === 'declined' || status === 'missed';
}

export function isFreshIncomingCall(
  createdAtMs: number,
  nowMs: number,
  maxAgeMs: number = INCOMING_CALL_MAX_AGE_MS,
): boolean {
  if (createdAtMs <= 0) {
    return false;
  }
  return nowMs - createdAtMs <= maxAgeMs;
}

export function canAcceptIncomingCall(
  state: ActiveCallState,
  activeCallId: string | null,
  candidateCallId: string,
): boolean {
  if (activeCallId && activeCallId === candidateCallId) {
    return false;
  }
  return state === 'idle';
}

export class IceCandidateBuffer {
  private remoteDescriptionSet = false;
  private pending: IceCandidatePayload[] = [];
  private seen = new Set<string>();

  public isReady(): boolean {
    return this.remoteDescriptionSet;
  }

  public getPendingCount(): number {
    return this.pending.length;
  }

  public addOrBuffer(
    candidate: IceCandidatePayload,
    applyNow: (item: IceCandidatePayload) => void,
  ): 'applied' | 'buffered' | 'duplicate' {
    const key = `${candidate.candidate}|${candidate.sdpMid}|${candidate.sdpMLineIndex}`;
    if (!candidate.candidate || this.seen.has(key)) {
      return 'duplicate';
    }
    this.seen.add(key);

    if (!this.remoteDescriptionSet) {
      this.pending.push(candidate);
      return 'buffered';
    }

    applyNow(candidate);
    return 'applied';
  }

  public markRemoteDescriptionSet(applyNow: (item: IceCandidatePayload) => void): number {
    this.remoteDescriptionSet = true;
    const toFlush = this.pending;
    this.pending = [];
    for (const candidate of toFlush) {
      applyNow(candidate);
    }
    return toFlush.length;
  }

  public reset(): void {
    this.remoteDescriptionSet = false;
    this.pending = [];
    this.seen.clear();
  }
}

export function getCallMediaErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = String((error as { name?: unknown }).name);
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Microphone permission was denied. Allow microphone access in your browser settings and try again.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'No microphone was found on this computer. Connect a microphone and try again.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'The microphone is already in use by another app.';
    }
    if (name === 'OverconstrainedError') {
      return 'Could not start audio with the available microphone.';
    }
  }
  return 'Could not start voice call audio. Check your microphone and network connection.';
}

export interface DataChannelLike {
  readyState: string;
  send(data: string): void;
  close(): void;
  onmessage: ((ev: MessageEvent) => unknown) | null;
}

export interface PeerConnectionLike {
  addTrack(track: MediaStreamTrack, stream: MediaStream): void;
  createDataChannel?(label: string, options?: RTCDataChannelInit): DataChannelLike;
  createOffer(): Promise<RTCSessionDescriptionInit>;
  createAnswer(): Promise<RTCSessionDescriptionInit>;
  setLocalDescription(description: RTCSessionDescriptionInit): Promise<void>;
  setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void>;
  addIceCandidate(candidate: RTCIceCandidateInit): Promise<void>;
  close(): void;
  onicecandidate: ((this: RTCPeerConnection, ev: RTCPeerConnectionIceEvent) => unknown) | null;
  ontrack: ((this: RTCPeerConnection, ev: RTCTrackEvent) => unknown) | null;
  onconnectionstatechange: ((this: RTCPeerConnection, ev: Event) => unknown) | null;
  connectionState?: RTCPeerConnectionState;
}

export interface RtcSessionCallbacks {
  onLocalCandidate: (candidate: IceCandidatePayload) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onRemoteBye?: () => void;
  onConnectionStateChange?: (state: string) => void;
  onCandidateError?: (error: unknown) => void;
}

export class RtcAudioSession {
  private readonly pc: PeerConnectionLike;
  private readonly localStream: MediaStream;
  private readonly buffer = new IceCandidateBuffer();
  private readonly onCandidateError?: (error: unknown) => void;
  private controlChannel: DataChannelLike | null = null;
  private closed = false;

  constructor(
    pc: PeerConnectionLike,
    localStream: MediaStream,
    callbacks: RtcSessionCallbacks,
  ) {
    this.pc = pc;
    this.localStream = localStream;
    this.onCandidateError = callbacks.onCandidateError;

    for (const track of localStream.getAudioTracks()) {
      this.pc.addTrack(track, localStream);
    }

    // Create negotiated control data channel before offer/answer exchange.
    if (typeof this.pc.createDataChannel === 'function') {
      const channel = this.pc.createDataChannel(CONTROL_CHANNEL_LABEL, {
        negotiated: true,
        id: CONTROL_CHANNEL_ID,
      });
      channel.onmessage = (event: MessageEvent) => {
        if (this.closed) {
          return;
        }
        if (typeof event.data === 'string' && event.data === CONTROL_BYE_MESSAGE) {
          callbacks.onRemoteBye?.();
        }
      };
      this.controlChannel = channel;
    }

    this.pc.onicecandidate = (event) => {
      if (this.closed || !event.candidate) {
        return;
      }
      callbacks.onLocalCandidate({
        candidate: event.candidate.candidate,
        sdpMid: event.candidate.sdpMid ?? '',
        sdpMLineIndex: event.candidate.sdpMLineIndex ?? 0,
      });
    };

    this.pc.ontrack = (event) => {
      if (this.closed) {
        return;
      }
      const stream = event.streams[0];
      if (stream) {
        callbacks.onRemoteStream(stream);
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (this.closed) {
        return;
      }
      callbacks.onConnectionStateChange?.(this.pc.connectionState ?? 'unknown');
    };
  }

  public async createOffer(): Promise<SessionDescriptionPayload> {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    return {
      type: offer.type ?? 'offer',
      sdp: offer.sdp ?? '',
    };
  }

  public async acceptOfferAndCreateAnswer(
    offer: SessionDescriptionPayload,
  ): Promise<SessionDescriptionPayload> {
    await this.pc.setRemoteDescription({
      type: offer.type as RTCSdpType,
      sdp: offer.sdp,
    });
    this.flushBufferedCandidates();

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    return {
      type: answer.type ?? 'answer',
      sdp: answer.sdp ?? '',
    };
  }

  public async setAnswer(answer: SessionDescriptionPayload): Promise<void> {
    if (this.buffer.isReady()) {
      return;
    }
    await this.pc.setRemoteDescription({
      type: answer.type as RTCSdpType,
      sdp: answer.sdp,
    });
    this.flushBufferedCandidates();
  }

  public addRemoteCandidate(candidate: IceCandidatePayload): void {
    if (this.closed) {
      return;
    }
    this.buffer.addOrBuffer(candidate, (item) => {
      void this.pc
        .addIceCandidate({
          candidate: item.candidate,
          sdpMid: item.sdpMid || null,
          sdpMLineIndex: item.sdpMLineIndex,
        })
        .catch((err) => {
          this.onCandidateError?.(err);
        });
    });
  }

  public sendBye(): boolean {
    if (this.closed || !this.controlChannel || this.controlChannel.readyState !== 'open') {
      return false;
    }
    try {
      this.controlChannel.send(CONTROL_BYE_MESSAGE);
      return true;
    } catch {
      return false;
    }
  }

  public setMuted(muted: boolean): void {
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
  }

  public close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.pc.onicecandidate = null;
    this.pc.ontrack = null;
    this.pc.onconnectionstatechange = null;
    if (this.controlChannel) {
      this.controlChannel.onmessage = null;
      try {
        this.controlChannel.close();
      } catch {
        // ignore already closed channel
      }
      this.controlChannel = null;
    }
    for (const track of this.localStream.getTracks()) {
      track.stop();
    }
    this.pc.close();
    this.buffer.reset();
  }

  private flushBufferedCandidates(): void {
    this.buffer.markRemoteDescriptionSet((item) => {
      void this.pc
        .addIceCandidate({
          candidate: item.candidate,
          sdpMid: item.sdpMid || null,
          sdpMLineIndex: item.sdpMLineIndex,
        })
        .catch((err) => {
          this.onCandidateError?.(err);
        });
    });
  }
}

export async function createMicrophoneStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new Error('This browser does not support microphone audio calls.');
  }
  return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
}

export function createPeerConnection(iceServers: RTCIceServer[]): RTCPeerConnection {
  return new RTCPeerConnection({ iceServers });
}
