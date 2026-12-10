import { describe, expect, it } from 'vitest';
import {
  BookingRevokedPayloadSchema,
  CallAcceptedPayloadSchema,
  CallBusyPayloadSchema,
  CallDeclinedPayloadSchema,
  CallEndedPayloadSchema,
  CallIdPayloadSchema,
  CallIncomingPayloadSchema,
  CallRejectPayloadSchema,
  CallRequestPayloadSchema,
  RouterStatusPayloadSchema,
  SOCKET_EVENTS,
  WebRtcIcePayloadSchema,
  WebRtcSdpPayloadSchema,
  mockData,
} from '../src/index.js';

describe('Socket.IO contract schemas', () => {
  it('defines all documented socket event names', () => {
    expect(Object.values(SOCKET_EVENTS)).toEqual([
      'call:request',
      'call:cancel',
      'call:accept',
      'call:reject',
      'call:end',
      'webrtc:offer',
      'webrtc:answer',
      'webrtc:ice',
      'call:incoming',
      'call:accepted',
      'call:declined',
      'call:busy',
      'call:ended',
      'booking:revoked',
      'router:status',
    ]);
  });

  it('accepts all exported socket mock payloads', () => {
    expect(CallRequestPayloadSchema.parse(mockData.socket.callRequest)).toEqual(
      mockData.socket.callRequest,
    );
    expect(CallIdPayloadSchema.parse(mockData.socket.callId)).toEqual(mockData.socket.callId);
    expect(CallRejectPayloadSchema.parse(mockData.socket.callReject)).toEqual(
      mockData.socket.callReject,
    );
    expect(WebRtcSdpPayloadSchema.parse(mockData.socket.webrtcOffer)).toEqual(
      mockData.socket.webrtcOffer,
    );
    expect(WebRtcSdpPayloadSchema.parse(mockData.socket.webrtcAnswer)).toEqual(
      mockData.socket.webrtcAnswer,
    );
    expect(WebRtcIcePayloadSchema.parse(mockData.socket.webrtcIce)).toEqual(
      mockData.socket.webrtcIce,
    );
    expect(CallIncomingPayloadSchema.parse(mockData.socket.callIncoming)).toEqual(
      mockData.socket.callIncoming,
    );
    expect(CallAcceptedPayloadSchema.parse(mockData.socket.callAccepted)).toEqual(
      mockData.socket.callAccepted,
    );
    expect(CallDeclinedPayloadSchema.parse(mockData.socket.callDeclined)).toEqual(
      mockData.socket.callDeclined,
    );
    expect(CallBusyPayloadSchema.parse(mockData.socket.callBusy)).toEqual(mockData.socket.callBusy);
    expect(CallEndedPayloadSchema.parse(mockData.socket.callEnded)).toEqual(
      mockData.socket.callEnded,
    );
    expect(BookingRevokedPayloadSchema.parse(mockData.socket.bookingRevoked)).toEqual(
      mockData.socket.bookingRevoked,
    );
    expect(RouterStatusPayloadSchema.parse(mockData.socket.routerStatus)).toEqual(
      mockData.socket.routerStatus,
    );
  });

  it('rejects invalid or tampered socket payloads', () => {
    expect(CallRequestPayloadSchema.safeParse({ roomNumber: '101' }).success).toBe(false);
    expect(
      CallRequestPayloadSchema.safeParse({ bookingId: mockData.common.idParam.id }).success,
    ).toBe(false);

    expect(CallIdPayloadSchema.safeParse({ callId: 'bad-id' }).success).toBe(false);
    expect(
      WebRtcSdpPayloadSchema.safeParse({ callId: mockData.socket.callId.callId, sdp: '' }).success,
    ).toBe(false);
    expect(
      WebRtcIcePayloadSchema.safeParse({
        callId: mockData.socket.callId.callId,
        candidate: { candidate: '', sdpMLineIndex: -1 },
      }).success,
    ).toBe(false);

    expect(
      CallEndedPayloadSchema.safeParse({
        callId: mockData.socket.callId.callId,
        reason: 'unknown',
      }).success,
    ).toBe(false);

    expect(
      BookingRevokedPayloadSchema.safeParse({
        bookingId: mockData.common.idParam.id,
        reason: 'manual',
      }).success,
    ).toBe(false);
  });
});
