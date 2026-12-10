import { z } from 'zod';
import { IsoDateTimeSchema, RouterHealthStatusSchema, UuidSchema } from './common.js';

export const SOCKET_EVENTS = {
  // Guest -> Server
  CALL_REQUEST: 'call:request',
  CALL_CANCEL: 'call:cancel',
  // Staff -> Server
  CALL_ACCEPT: 'call:accept',
  CALL_REJECT: 'call:reject',
  // Both -> Server
  CALL_END: 'call:end',
  WEBRTC_OFFER: 'webrtc:offer',
  WEBRTC_ANSWER: 'webrtc:answer',
  WEBRTC_ICE: 'webrtc:ice',
  // Server -> Client
  CALL_INCOMING: 'call:incoming',
  CALL_ACCEPTED: 'call:accepted',
  CALL_DECLINED: 'call:declined',
  CALL_BUSY: 'call:busy',
  CALL_ENDED: 'call:ended',
  BOOKING_REVOKED: 'booking:revoked',
  ROUTER_STATUS: 'router:status',
} as const;

// --- Client -> Server schemas ---

export const CallRequestPayloadSchema = z.strictObject({});
export type CallRequestPayload = z.infer<typeof CallRequestPayloadSchema>;

export const CallIdPayloadSchema = z.strictObject({
  callId: UuidSchema,
});
export type CallIdPayload = z.infer<typeof CallIdPayloadSchema>;

export const CallRejectPayloadSchema = z.strictObject({
  callId: UuidSchema,
  reason: z.string().trim().min(1).max(160).optional(),
});
export type CallRejectPayload = z.infer<typeof CallRejectPayloadSchema>;

export const WebRtcSdpPayloadSchema = z.strictObject({
  callId: UuidSchema,
  sdp: z.string().min(1),
});
export type WebRtcSdpPayload = z.infer<typeof WebRtcSdpPayloadSchema>;

export const IceCandidateInitSchema = z.strictObject({
  candidate: z.string().min(1),
  sdpMid: z.string().nullable().optional(),
  sdpMLineIndex: z.number().int().nonnegative().nullable().optional(),
});

export const WebRtcIcePayloadSchema = z.strictObject({
  callId: UuidSchema,
  candidate: IceCandidateInitSchema,
});
export type WebRtcIcePayload = z.infer<typeof WebRtcIcePayloadSchema>;

// --- Server -> Client schemas ---

export const TurnCredentialsSchema = z.object({
  urls: z.array(z.string().min(1)).min(1),
  username: z.string().min(1),
  credential: z.string().min(1),
  ttlSeconds: z.number().int().positive(),
});
export type TurnCredentials = z.infer<typeof TurnCredentialsSchema>;

export const CallIncomingPayloadSchema = z.object({
  callId: UuidSchema,
  bookingId: UuidSchema,
  roomNumber: z.string().min(1),
  guestName: z.string().min(1),
  startedAt: IsoDateTimeSchema,
});
export type CallIncomingPayload = z.infer<typeof CallIncomingPayloadSchema>;

export const CallAcceptedPayloadSchema = z.object({
  callId: UuidSchema,
  turn: TurnCredentialsSchema,
});
export type CallAcceptedPayload = z.infer<typeof CallAcceptedPayloadSchema>;

export const CallDeclinedPayloadSchema = z.object({
  callId: UuidSchema,
  reason: z.string().min(1).optional(),
});
export type CallDeclinedPayload = z.infer<typeof CallDeclinedPayloadSchema>;

export const CallBusyPayloadSchema = z.object({
  callId: UuidSchema.optional(),
  message: z.string().min(1),
});
export type CallBusyPayload = z.infer<typeof CallBusyPayloadSchema>;

export const CallEndedPayloadSchema = z.object({
  callId: UuidSchema,
  reason: z.enum(['hangup', 'timeout', 'revoked', 'disconnect']),
});
export type CallEndedPayload = z.infer<typeof CallEndedPayloadSchema>;

export const BookingRevokedPayloadSchema = z.object({
  bookingId: UuidSchema,
  reason: z.enum(['checkout', 'expired']),
});
export type BookingRevokedPayload = z.infer<typeof BookingRevokedPayloadSchema>;

export const RouterStatusPayloadSchema = z.object({
  status: RouterHealthStatusSchema,
  checkedAt: IsoDateTimeSchema,
  message: z.string().nullable(),
});
export type RouterStatusPayload = z.infer<typeof RouterStatusPayloadSchema>;

// --- Socket.IO typed event maps ---

export interface ClientToServerEvents {
  [SOCKET_EVENTS.CALL_REQUEST]: (payload: CallRequestPayload) => void;
  [SOCKET_EVENTS.CALL_CANCEL]: (payload: CallIdPayload) => void;
  [SOCKET_EVENTS.CALL_ACCEPT]: (payload: CallIdPayload) => void;
  [SOCKET_EVENTS.CALL_REJECT]: (payload: CallRejectPayload) => void;
  [SOCKET_EVENTS.CALL_END]: (payload: CallIdPayload) => void;
  [SOCKET_EVENTS.WEBRTC_OFFER]: (payload: WebRtcSdpPayload) => void;
  [SOCKET_EVENTS.WEBRTC_ANSWER]: (payload: WebRtcSdpPayload) => void;
  [SOCKET_EVENTS.WEBRTC_ICE]: (payload: WebRtcIcePayload) => void;
}

export interface ServerToClientEvents {
  [SOCKET_EVENTS.CALL_INCOMING]: (payload: CallIncomingPayload) => void;
  [SOCKET_EVENTS.CALL_ACCEPTED]: (payload: CallAcceptedPayload) => void;
  [SOCKET_EVENTS.CALL_DECLINED]: (payload: CallDeclinedPayload) => void;
  [SOCKET_EVENTS.CALL_BUSY]: (payload: CallBusyPayload) => void;
  [SOCKET_EVENTS.CALL_ENDED]: (payload: CallEndedPayload) => void;
  [SOCKET_EVENTS.BOOKING_REVOKED]: (payload: BookingRevokedPayload) => void;
  [SOCKET_EVENTS.ROUTER_STATUS]: (payload: RouterStatusPayload) => void;
}
