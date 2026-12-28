import { describe, expect, it, vi } from 'vitest';
import {
  CONTROL_BYE_MESSAGE,
  CONTROL_CHANNEL_ID,
  CONTROL_CHANNEL_LABEL,
  INCOMING_CALL_MAX_AGE_MS,
  IceCandidateBuffer,
  RtcAudioSession,
  canAcceptIncomingCall,
  getCallMediaErrorMessage,
  isFreshIncomingCall,
  isTerminalCallStatus,
  isValidCallTransition,
  type DataChannelLike,
  type IceCandidatePayload,
  type PeerConnectionLike,
} from './rtc';

function createFakeStream(): MediaStream {
  const track = {
    enabled: true,
    stop: vi.fn(),
  } as unknown as MediaStreamTrack;
  return {
    getAudioTracks: () => [track],
    getTracks: () => [track],
  } as unknown as MediaStream;
}

function createFakeDataChannel(readyState = 'open'): DataChannelLike {
  return {
    readyState,
    send: vi.fn(),
    close: vi.fn(),
    onmessage: null,
  };
}

function createFakePeerConnection(channel?: DataChannelLike): PeerConnectionLike {
  return {
    addTrack: vi.fn(),
    createDataChannel: vi.fn(() => channel ?? createFakeDataChannel()),
    createOffer: vi.fn(async () => ({ type: 'offer' as RTCSdpType, sdp: 'v=0 offer' })),
    createAnswer: vi.fn(async () => ({ type: 'answer' as RTCSdpType, sdp: 'v=0 answer' })),
    setLocalDescription: vi.fn(async () => undefined),
    setRemoteDescription: vi.fn(async () => undefined),
    addIceCandidate: vi.fn(async () => undefined),
    close: vi.fn(),
    onicecandidate: null,
    ontrack: null,
    onconnectionstatechange: null,
    connectionState: 'new',
  };
}

describe('rtc status helpers', () => {
  it('enforces valid WebRTC call status transitions', () => {
    expect(isValidCallTransition('ringing', 'answered')).toBe(true);
    expect(isValidCallTransition('ringing', 'declined')).toBe(true);
    expect(isValidCallTransition('ringing', 'missed')).toBe(true);
    expect(isValidCallTransition('ringing', 'ended')).toBe(true);
    expect(isValidCallTransition('answered', 'ended')).toBe(true);
    expect(isValidCallTransition('answered', 'ringing')).toBe(false);
    expect(isValidCallTransition('ended', 'answered')).toBe(false);
    expect(isValidCallTransition('declined', 'answered')).toBe(false);
    expect(isValidCallTransition('missed', 'answered')).toBe(false);
  });

  it('identifies terminal statuses correctly', () => {
    expect(isTerminalCallStatus('ringing')).toBe(false);
    expect(isTerminalCallStatus('answered')).toBe(false);
    expect(isTerminalCallStatus('ended')).toBe(true);
    expect(isTerminalCallStatus('declined')).toBe(true);
    expect(isTerminalCallStatus('missed')).toBe(true);
  });

  it('ignores second ringing call when busy', () => {
    expect(canAcceptIncomingCall('idle', null, 'c1')).toBe(true);
    expect(canAcceptIncomingCall('incoming', 'c1', 'c2')).toBe(false);
    expect(canAcceptIncomingCall('calling', 'c1', 'c2')).toBe(false);
    expect(canAcceptIncomingCall('in_call', 'c1', 'c2')).toBe(false);
    expect(canAcceptIncomingCall('idle', 'c1', 'c1')).toBe(false);
  });

  it('ignores ringing calls older than 60 seconds or missing createdAt', () => {
    const now = 1_000_000;
    expect(isFreshIncomingCall(now - INCOMING_CALL_MAX_AGE_MS, now)).toBe(true);
    expect(isFreshIncomingCall(now - INCOMING_CALL_MAX_AGE_MS - 1, now)).toBe(false);
    expect(isFreshIncomingCall(now - 120_000, now)).toBe(false);
    expect(isFreshIncomingCall(now + 2_000, now)).toBe(true);
    expect(isFreshIncomingCall(0, now)).toBe(false);
    expect(isFreshIncomingCall(-100, now)).toBe(false);
  });

  it('maps microphone errors to clear staff messages', () => {
    expect(getCallMediaErrorMessage({ name: 'NotAllowedError' })).toContain('denied');
    expect(getCallMediaErrorMessage({ name: 'NotFoundError' })).toContain('No microphone');
    expect(getCallMediaErrorMessage({ name: 'NotReadableError' })).toContain('already in use');
  });
});

describe('IceCandidateBuffer', () => {
  const c1: IceCandidatePayload = { candidate: 'cand-1', sdpMid: '0', sdpMLineIndex: 0 };
  const c2: IceCandidatePayload = { candidate: 'cand-2', sdpMid: '0', sdpMLineIndex: 0 };

  it('buffers candidates before remote description and flushes in order', () => {
    const buffer = new IceCandidateBuffer();
    const applied: string[] = [];

    expect(buffer.addOrBuffer(c1, (c) => applied.push(c.candidate))).toBe('buffered');
    expect(buffer.addOrBuffer(c2, (c) => applied.push(c.candidate))).toBe('buffered');
    expect(buffer.addOrBuffer(c1, (c) => applied.push(c.candidate))).toBe('duplicate');
    expect(applied).toEqual([]);
    expect(buffer.getPendingCount()).toBe(2);

    const flushed = buffer.markRemoteDescriptionSet((c) => applied.push(c.candidate));
    expect(flushed).toBe(2);
    expect(applied).toEqual(['cand-1', 'cand-2']);
    expect(buffer.getPendingCount()).toBe(0);

    const c3: IceCandidatePayload = { candidate: 'cand-3', sdpMid: '0', sdpMLineIndex: 0 };
    expect(buffer.addOrBuffer(c3, (c) => applied.push(c.candidate))).toBe('applied');
    expect(applied).toEqual(['cand-1', 'cand-2', 'cand-3']);
  });
});

describe('RtcAudioSession', () => {
  it('buffers remote candidates until answer is set, then flushes them to PeerConnection', async () => {
    const channel = createFakeDataChannel('open');
    const pc = createFakePeerConnection(channel);
    const stream = createFakeStream();
    const session = new RtcAudioSession(pc, stream, {
      onLocalCandidate: vi.fn(),
      onRemoteStream: vi.fn(),
    });

    await session.createOffer();
    session.addRemoteCandidate({ candidate: 'early-cand', sdpMid: '0', sdpMLineIndex: 0 });
    expect(pc.addIceCandidate).not.toHaveBeenCalled();

    await session.setAnswer({ type: 'answer', sdp: 'v=0 answer' });
    expect(pc.setRemoteDescription).toHaveBeenCalledWith({
      type: 'answer',
      sdp: 'v=0 answer',
    });
    expect(pc.addIceCandidate).toHaveBeenCalledWith({
      candidate: 'early-cand',
      sdpMid: '0',
      sdpMLineIndex: 0,
    });

    session.setMuted(true);
    expect(stream.getAudioTracks()[0].enabled).toBe(false);

    session.close();
    expect(channel.close).toHaveBeenCalledTimes(1);
    expect(pc.close).toHaveBeenCalledTimes(1);
    expect(stream.getTracks()[0].stop).toHaveBeenCalledTimes(1);
  });

  it('creates negotiated control channel before offer/answer and handles bye both ways', () => {
    const channel = createFakeDataChannel('open');
    const pc = createFakePeerConnection(channel);
    const stream = createFakeStream();
    const onRemoteBye = vi.fn();

    const session = new RtcAudioSession(pc, stream, {
      onLocalCandidate: vi.fn(),
      onRemoteStream: vi.fn(),
      onRemoteBye,
    });

    expect(pc.createDataChannel).toHaveBeenCalledWith(CONTROL_CHANNEL_LABEL, {
      negotiated: true,
      id: CONTROL_CHANNEL_ID,
    });

    expect(session.sendBye()).toBe(true);
    expect(channel.send).toHaveBeenCalledWith(CONTROL_BYE_MESSAGE);

    channel.onmessage?.({ data: 'ping' } as MessageEvent);
    expect(onRemoteBye).not.toHaveBeenCalled();

    channel.onmessage?.({ data: CONTROL_BYE_MESSAGE } as MessageEvent);
    expect(onRemoteBye).toHaveBeenCalledTimes(1);

    session.close();
    expect(session.sendBye()).toBe(false);
  });
});
