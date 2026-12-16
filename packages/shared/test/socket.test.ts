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
  CallLoggedPayloadSchema,
  CallTakenPayloadSchema,
  CallbackNewPayloadSchema,
  CallbackQueuedPayloadSchema,
  GuestRequestEventPayloadSchema,
  JobUpdatedPayloadSchema,
  RouterStatusPayloadSchema,
  SOCKET_EVENTS,
  SocketErrorPayloadSchema,
  StayUpdatedPayloadSchema,
  WebRtcIcePayloadSchema,
  WebRtcRelayPayloadSchema,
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
      'call:callback',
      'call:connected',
      'call:end',
      'webrtc:offer',
      'webrtc:answer',
      'webrtc:ice',
      'call:incoming',
      'call:ringing',
      'call:accepted',
      'call:declined',
      'call:busy',
      'call:gone',
      'call:taken',
      'call:ended',
      'call:logged',
      'callback:queued',
      'callback:new',
      'booking:revoked',
      'router:status',
      'socket:error',
      'stay:updated',
      'booking:updated',
      'job:updated',
      'request:new',
      'request:updated',
    ]);
  });

  it('validates server relay and stay lifecycle payloads', () => {
    expect(
      WebRtcRelayPayloadSchema.parse({
        callId: mockData.socket.callId.callId,
        sdp: 'v=0',
        type: 'offer',
      }),
    ).toEqual({
      callId: mockData.socket.callId.callId,
      sdp: 'v=0',
      type: 'offer',
    });
    expect(
      StayUpdatedPayloadSchema.parse({
        checkOutAt: '2026-03-01T10:00:00.000Z',
        validTillMillis: 1_772_358_000_000,
        serverTime: 1_772_000_000_000,
      }).validTillMillis,
    ).toBe(1_772_358_000_000);
    expect(
      SocketErrorPayloadSchema.safeParse({
        code: 'UNAUTHORIZED',
        message: 'Session expired',
      }).success,
    ).toBe(true);
    expect(
      SocketErrorPayloadSchema.safeParse({
        code: 'INTERNAL_ERROR',
        message: 'Request failed',
      }).success,
    ).toBe(true);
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
    expect(
      CallLoggedPayloadSchema.safeParse({
        call: {
          id: mockData.socket.callId.callId,
          bookingId: mockData.common.idParam.id,
          roomNumber: '101',
          state: 'ended',
          outcome: 'missed',
          startedAt: '2026-03-01T09:00:00.000Z',
          answeredAt: null,
          endedAt: '2026-03-01T09:00:30.000Z',
          durationSeconds: null,
        },
      }).success,
    ).toBe(true);
    expect(
      CallTakenPayloadSchema.safeParse({
        callId: mockData.socket.callId.callId,
        by: 'Reception',
      }).success,
    ).toBe(true);
    expect(CallbackQueuedPayloadSchema.safeParse({}).success).toBe(true);
    expect(
      CallbackNewPayloadSchema.safeParse({
        id: mockData.socket.callId.callId,
        roomLabel: 'Room 101',
        at: '2026-03-01T09:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      GuestRequestEventPayloadSchema.safeParse({
        bookingId: mockData.common.idParam.id,
        roomLabel: 'Room 101',
        request: {
          id: mockData.socket.callId.callId,
          type: 'WATER_BOTTLE',
          status: 'PENDING',
          createdAtMillis: 1_772_000_000_000,
        },
      }).success,
    ).toBe(true);
    expect(
      JobUpdatedPayloadSchema.safeParse({
        bookingId: mockData.common.idParam.id,
        jobId: mockData.socket.callId.callId,
        kind: 'revocation',
        status: 'verifying',
        steps: [],
      }).success,
    ).toBe(true);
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
