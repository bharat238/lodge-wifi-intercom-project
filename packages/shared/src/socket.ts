import { z } from 'zod';
import {
  BookingStatusSchema,
  IsoDateTimeSchema,
  RevocationJobStepSchema,
  RevocationJobStatusSchema,
  UuidSchema,
} from './common.js';
import { GuestRequestSchema } from './guest.js';

export const SOCKET_EVENTS = {
  // Guest -> Server
  CALL_REQUEST: 'call:request',
  CALL_CANCEL: 'call:cancel',
  // Staff -> Server
  CALL_ACCEPT: 'call:accept',
  CALL_REJECT: 'call:reject',
  CALL_CALLBACK: 'call:callback',
  CALL_CONNECTED: 'call:connected',
  // Both -> Server
  CALL_END: 'call:end',
  WEBRTC_OFFER: 'webrtc:offer',
  WEBRTC_ANSWER: 'webrtc:answer',
  WEBRTC_ICE: 'webrtc:ice',
  // Server -> Client
  CALL_INCOMING: 'call:incoming',
  CALL_RINGING: 'call:ringing',
  CALL_ACCEPTED: 'call:accepted',
  CALL_DECLINED: 'call:declined',
  CALL_BUSY: 'call:busy',
  CALL_GONE: 'call:gone',
  CALL_TAKEN: 'call:taken',
  CALL_ENDED: 'call:ended',
  CALL_LOGGED: 'call:logged',
  CALLBACK_QUEUED: 'callback:queued',
  CALLBACK_NEW: 'callback:new',
  BOOKING_REVOKED: 'booking:revoked',
  ROUTER_STATUS: 'router:status',
  SOCKET_ERROR: 'socket:error',
  STAY_UPDATED: 'stay:updated',
  BOOKING_UPDATED: 'booking:updated',
  JOB_UPDATED: 'job:updated',
  REQUEST_NEW: 'request:new',
  REQUEST_UPDATED: 'request:updated',
} as const;

// --- Client -> Server schemas ---

export const CallRequestPayloadSchema = z.strictObject({});
export type CallRequestPayload = z.infer<typeof CallRequestPayloadSchema>;

export const CallIdPayloadSchema = z.strictObject({
  callId: UuidSchema,
});
export type CallIdPayload = z.infer<typeof CallIdPayloadSchema>;

export const EmptySocketPayloadSchema = z.strictObject({});
export type EmptySocketPayload = z.infer<typeof EmptySocketPayloadSchema>;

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

export const GuestWebRtcOfferPayloadSchema = z.strictObject({
  sdp: z.string().min(1),
  type: z.literal('offer'),
});
export type GuestWebRtcOfferPayload = z.infer<typeof GuestWebRtcOfferPayloadSchema>;

export const StaffWebRtcAnswerPayloadSchema = z.strictObject({
  callId: UuidSchema,
  sdp: z.string().min(1),
  type: z.literal('answer'),
});
export type StaffWebRtcAnswerPayload = z.infer<typeof StaffWebRtcAnswerPayloadSchema>;

export const WebRtcRelayPayloadSchema = z.strictObject({
  callId: UuidSchema,
  sdp: z.string().min(1),
  type: z.enum(['offer', 'answer']),
});
export type WebRtcRelayPayload = z.infer<typeof WebRtcRelayPayloadSchema>;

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

export const GuestWebRtcIcePayloadSchema = z.strictObject({
  candidate: IceCandidateInitSchema,
});
export type GuestWebRtcIcePayload = z.infer<typeof GuestWebRtcIcePayloadSchema>;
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
  roomLabel: z.string().min(1).optional(),
  guestName: z.string().min(1),
  startedAt: IsoDateTimeSchema,
  ringSeconds: z.number().int().positive().optional(),
});
export type CallIncomingPayload = z.infer<typeof CallIncomingPayloadSchema>;

export const CallRingingPayloadSchema = z.strictObject({
  callId: UuidSchema,
});
export type CallRingingPayload = z.infer<typeof CallRingingPayloadSchema>;

export const CallAcceptedPayloadSchema = z.object({
  callId: UuidSchema,
  turnUrl: z.string().min(1),
  turnUrls: z.array(z.string().min(1)).min(1),
  turnUsername: z.string().min(1),
  turnPassword: z.string().min(1),
  ttl: z.number().int().positive(),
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
  reason: z.enum([
    'hangup',
    'timeout',
    'revoked',
    'disconnect',
    'declined',
    'missed',
    'cancelled',
    'failed',
  ]),
  outcome: z
    .enum(['answered', 'missed', 'declined', 'cancelled', 'busy', 'failed', 'ended_at_checkout'])
    .optional(),
  durationSeconds: z.number().int().nonnegative().optional(),
});
export type CallEndedPayload = z.infer<typeof CallEndedPayloadSchema>;

export const CallTakenPayloadSchema = z.strictObject({
  callId: UuidSchema,
  by: z.string().min(1),
});
export type CallTakenPayload = z.infer<typeof CallTakenPayloadSchema>;

export const CallLoggedPayloadSchema = z.strictObject({
  call: z.strictObject({
    id: UuidSchema,
    bookingId: UuidSchema,
    roomNumber: z.string().min(1),
    state: z.literal('ended'),
    outcome: z.enum([
      'answered',
      'missed',
      'declined',
      'cancelled',
      'busy',
      'failed',
      'ended_at_checkout',
    ]),
    startedAt: IsoDateTimeSchema,
    answeredAt: IsoDateTimeSchema.nullable(),
    endedAt: IsoDateTimeSchema,
    durationSeconds: z.number().int().nonnegative().nullable(),
  }),
});
export type CallLoggedPayload = z.infer<typeof CallLoggedPayloadSchema>;

export const CallbackQueuedPayloadSchema = EmptySocketPayloadSchema;
export type CallbackQueuedPayload = z.infer<typeof CallbackQueuedPayloadSchema>;

export const CallbackNewPayloadSchema = z.strictObject({
  id: UuidSchema,
  roomLabel: z.string().min(1),
  at: IsoDateTimeSchema,
});
export type CallbackNewPayload = z.infer<typeof CallbackNewPayloadSchema>;

export const BookingRevokedPayloadSchema = z.union([
  z.strictObject({
    bookingId: UuidSchema.optional(),
    reason: z.enum(['checkout', 'expired']),
  }),
  z.strictObject({
    bookingId: UuidSchema,
    jobId: UuidSchema,
    status: RevocationJobStatusSchema,
    steps: z.array(RevocationJobStepSchema),
    errorCode: z.string().min(1).optional(),
  }),
]);
export type BookingRevokedPayload = z.infer<typeof BookingRevokedPayloadSchema>;

export const SocketErrorPayloadSchema = z.strictObject({
  code: z.enum([
    'UNAUTHORIZED',
    'VALIDATION_ERROR',
    'RATE_LIMITED',
    'CALL_GONE',
    'FORBIDDEN',
    'INTERNAL_ERROR',
    'NOT_YET_CHECKED_IN',
    'STAY_ENDED',
  ]),
  message: z.string().min(1),
});
export type SocketErrorPayload = z.infer<typeof SocketErrorPayloadSchema>;

export const StayUpdatedPayloadSchema = z.strictObject({
  checkOutAt: IsoDateTimeSchema,
  validTillMillis: z.number().int().positive(),
  serverTime: z.number().int().nonnegative(),
});
export type StayUpdatedPayload = z.infer<typeof StayUpdatedPayloadSchema>;
export const RouterStatusPayloadSchema = z.object({
  ok: z.boolean(),
  latencyMs: z.number().int().nonnegative().nullable(),
  at: IsoDateTimeSchema,
});
export type RouterStatusPayload = z.infer<typeof RouterStatusPayloadSchema>;

export const BookingUpdatedPayloadSchema = z.strictObject({
  bookingId: UuidSchema,
  status: BookingStatusSchema,
});
export type BookingUpdatedPayload = z.infer<typeof BookingUpdatedPayloadSchema>;

export const JobUpdatedPayloadSchema = z.strictObject({
  bookingId: UuidSchema,
  jobId: UuidSchema,
  kind: z.enum(['provision', 'revocation']),
  status: z.enum(['queued', 'running', 'verifying', 'failed_retrying', 'done']),
  steps: z.array(RevocationJobStepSchema).optional(),
  errorCode: z.string().min(1).optional(),
});
export type JobUpdatedPayload = z.infer<typeof JobUpdatedPayloadSchema>;

export const GuestRequestEventPayloadSchema = z.strictObject({
  bookingId: UuidSchema,
  roomLabel: z.string().min(1),
  request: GuestRequestSchema,
});
export type GuestRequestEventPayload = z.infer<typeof GuestRequestEventPayloadSchema>;

// --- Socket.IO typed event maps ---

export interface ClientToServerEvents {
  [SOCKET_EVENTS.CALL_REQUEST]: (payload: CallRequestPayload) => void;
  [SOCKET_EVENTS.CALL_CANCEL]: (payload: CallIdPayload | EmptySocketPayload) => void;
  [SOCKET_EVENTS.CALL_ACCEPT]: (payload: CallIdPayload) => void;
  [SOCKET_EVENTS.CALL_REJECT]: (payload: CallRejectPayload) => void;
  [SOCKET_EVENTS.CALL_CALLBACK]: (payload: EmptySocketPayload) => void;
  [SOCKET_EVENTS.CALL_CONNECTED]: (payload: CallIdPayload) => void;
  [SOCKET_EVENTS.CALL_END]: (payload: CallIdPayload | EmptySocketPayload) => void;
  [SOCKET_EVENTS.WEBRTC_OFFER]: (payload: GuestWebRtcOfferPayload | WebRtcSdpPayload) => void;
  [SOCKET_EVENTS.WEBRTC_ANSWER]: (payload: StaffWebRtcAnswerPayload | WebRtcSdpPayload) => void;
  [SOCKET_EVENTS.WEBRTC_ICE]: (payload: GuestWebRtcIcePayload | WebRtcIcePayload) => void;
}

export interface ServerToClientEvents {
  [SOCKET_EVENTS.CALL_INCOMING]: (payload: CallIncomingPayload) => void;
  [SOCKET_EVENTS.CALL_RINGING]: (payload: CallRingingPayload) => void;
  [SOCKET_EVENTS.CALL_ACCEPTED]: (payload: CallAcceptedPayload) => void;
  [SOCKET_EVENTS.CALL_DECLINED]: (payload: CallDeclinedPayload) => void;
  [SOCKET_EVENTS.CALL_BUSY]: (payload: CallBusyPayload) => void;
  [SOCKET_EVENTS.CALL_GONE]: (payload: CallIdPayload) => void;
  [SOCKET_EVENTS.CALL_TAKEN]: (payload: CallTakenPayload) => void;
  [SOCKET_EVENTS.CALL_ENDED]: (payload: CallEndedPayload) => void;
  [SOCKET_EVENTS.CALL_LOGGED]: (payload: CallLoggedPayload) => void;
  [SOCKET_EVENTS.CALLBACK_QUEUED]: (payload: CallbackQueuedPayload) => void;
  [SOCKET_EVENTS.CALLBACK_NEW]: (payload: CallbackNewPayload) => void;
  [SOCKET_EVENTS.BOOKING_REVOKED]: (payload: BookingRevokedPayload) => void;
  [SOCKET_EVENTS.ROUTER_STATUS]: (payload: RouterStatusPayload) => void;
  [SOCKET_EVENTS.SOCKET_ERROR]: (payload: SocketErrorPayload) => void;
  [SOCKET_EVENTS.STAY_UPDATED]: (payload: StayUpdatedPayload) => void;
  [SOCKET_EVENTS.BOOKING_UPDATED]: (payload: BookingUpdatedPayload) => void;
  [SOCKET_EVENTS.JOB_UPDATED]: (payload: JobUpdatedPayload) => void;
  [SOCKET_EVENTS.REQUEST_NEW]: (payload: GuestRequestEventPayload) => void;
  [SOCKET_EVENTS.REQUEST_UPDATED]: (payload: GuestRequestEventPayload) => void;
  [SOCKET_EVENTS.WEBRTC_OFFER]: (payload: WebRtcRelayPayload) => void;
  [SOCKET_EVENTS.WEBRTC_ANSWER]: (payload: WebRtcRelayPayload) => void;
  [SOCKET_EVENTS.WEBRTC_ICE]: (payload: WebRtcIcePayload) => void;
}
