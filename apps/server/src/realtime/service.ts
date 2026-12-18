import type { Server as HttpServer } from 'node:http';
import { Server, type Namespace, type Socket } from 'socket.io';
import {
  BookingRevokedPayloadSchema,
  BookingUpdatedPayloadSchema,
  CallAcceptedPayloadSchema,
  CallBusyPayloadSchema,
  CallDeclinedPayloadSchema,
  CallEndedPayloadSchema,
  CallIdPayloadSchema,
  CallIncomingPayloadSchema,
  CallLoggedPayloadSchema,
  CallRejectPayloadSchema,
  CallRequestPayloadSchema,
  CallRingingPayloadSchema,
  CallTakenPayloadSchema,
  CallbackNewPayloadSchema,
  CallbackQueuedPayloadSchema,
  EmptySocketPayloadSchema,
  GuestRequestEventPayloadSchema,
  GuestWebRtcIcePayloadSchema,
  GuestWebRtcOfferPayloadSchema,
  JobUpdatedPayloadSchema,
  RouterStatusPayloadSchema,
  SOCKET_EVENTS,
  SocketErrorPayloadSchema,
  StayUpdatedPayloadSchema,
  StaffWebRtcAnswerPayloadSchema,
  WebRtcIcePayloadSchema,
  WebRtcRelayPayloadSchema,
  z,
  type ClientToServerEvents,
  type BookingStatus,
  type JobUpdatedPayload,
  type GuestRequestEventPayload,
  type RouterStatusPayload,
  type RevocationJobStep,
  type ServerToClientEvents,
  type TurnCredentials,
} from '@lodgelink/shared';
import type { AuthRepository, AuthSession } from '../auth/repository.js';
import type { ServerConfig } from '../config.js';
import type { GuestRepository, GuestSessionContext } from '../guest/repository.js';
import { safeEqual, sha256, turnCredentials } from '../security/crypto.js';
import { canGuestAccess, guestDenial } from '../stay-clock/index.js';
import type { CallContext, RealtimeRepository } from './repository.js';

const STAFF_COOKIE = 'll_sid';
const STAFF_ABSOLUTE_MS = 12 * 60 * 60_000;
const STAFF_IDLE_MS = 30 * 60_000;
const RING_TIMEOUT_MS = 30_000;
const ICE_BUFFER_MS = 10_000;
const ICE_BUFFER_LIMIT = 64;

interface GuestSocketAuth {
  session: GuestSessionContext;
  tokenHash: Buffer;
}

interface StaffSocketAuth {
  session: AuthSession;
  token: string;
}

interface RealtimeSocketData {
  guest?: GuestSocketAuth;
  staff?: StaffSocketAuth;
}

type InterServerEvents = Record<never, never>;

type RealtimeIo = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  RealtimeSocketData
>;
type GuestNamespace = Namespace<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  RealtimeSocketData
>;
type StaffNamespace = Namespace<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  RealtimeSocketData
>;
type RealtimeSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  RealtimeSocketData
>;

interface BufferedIce {
  candidate: z.infer<typeof GuestWebRtcIcePayloadSchema>['candidate'];
  queuedAt: number;
}

interface LiveCall {
  context: CallContext;
  guestSocketId: string;
  staffSocketId: string | null;
  state: 'ringing' | 'accepted' | 'connected';
  ringTimer: NodeJS.Timeout | null;
  guestOfferSent: boolean;
  guestIceBuffer: BufferedIce[];
}

interface GuestSocketTimer {
  socket: RealtimeSocket;
  bookingId: string;
  timer: NodeJS.Timeout;
}

export interface RealtimeDependencies {
  config: ServerConfig;
  authRepository: AuthRepository;
  guestRepository: GuestRepository;
  repository: RealtimeRepository;
  now?: () => number;
  reportError: (error: unknown) => void;
}

export interface RealtimeHub {
  revokeBooking(bookingId: string, reason?: 'checkout' | 'expired'): void;
  revokeGuestSession(sessionId: string): void;
  revokeStaffSession(sessionId: string): void;
  extendBooking(bookingId: string, checkOutAt: Date): void;
  notifyBookingUpdated(bookingId: string, status: BookingStatus): void;
  notifyJobUpdated(payload: JobUpdatedPayload): void;
  notifyRevocationProgress(payload: {
    bookingId: string;
    jobId: string;
    status: 'running' | 'verifying' | 'failed_retrying' | 'done';
    steps: RevocationJobStep[];
    errorCode?: string;
  }): void;
  notifyRequestCreated(payload: GuestRequestEventPayload): void;
  notifyRequestUpdated(payload: GuestRequestEventPayload): void;
  notifyRouterStatus(payload: RouterStatusPayload): void;
  close(): Promise<void>;
  readonly unknownEventCount: number;
}

const guestClientEvents = new Set<string>([
  SOCKET_EVENTS.CALL_REQUEST,
  SOCKET_EVENTS.CALL_CANCEL,
  SOCKET_EVENTS.CALL_END,
  SOCKET_EVENTS.CALL_CALLBACK,
  SOCKET_EVENTS.WEBRTC_OFFER,
  SOCKET_EVENTS.WEBRTC_ICE,
]);

const staffClientEvents = new Set<string>([
  SOCKET_EVENTS.CALL_ACCEPT,
  SOCKET_EVENTS.CALL_REJECT,
  SOCKET_EVENTS.CALL_END,
  SOCKET_EVENTS.CALL_CONNECTED,
  SOCKET_EVENTS.WEBRTC_ANSWER,
  SOCKET_EVENTS.WEBRTC_ICE,
]);

export function registerRealtimeServer(
  httpServer: HttpServer,
  dependencies: RealtimeDependencies,
): RealtimeHub {
  const { config, authRepository, guestRepository, repository } = dependencies;
  const now = dependencies.now ?? Date.now;
  const io: RealtimeIo = new Server(httpServer, {
    path: '/socket.io',
    cors: { origin: config.appOrigin, credentials: true, methods: ['GET', 'POST'] },
    maxHttpBufferSize: 100_000,
  });
  const guestNamespace = io.of('/guest') as GuestNamespace;
  const staffNamespace = io.of('/staff') as StaffNamespace;
  io.of('/').use((_socket, next) => {
    next(handshakeError('FORBIDDEN', 'Use the guest or staff namespace'));
  });
  const liveCalls = new Map<string, LiveCall>();
  const callsByBooking = new Map<string, string>();
  const guestTimers = new Map<string, GuestSocketTimer>();
  const rateCounts = new Map<string, { count: number; resetsAt: number }>();
  const disconnectTasks = new Set<Promise<void>>();
  let unknownEventCount = 0;
  let lastRouterStatus: RouterStatusPayload | null = null;

  guestNamespace.use((socket, next) => {
    void authenticateGuest(socket, guestRepository, config.appOrigin, now())
      .then((auth) => {
        socket.data.guest = auth;
        next();
      })
      .catch((error: unknown) => {
        if (isHandshakeError(error)) {
          next(error);
          return;
        }
        dependencies.reportError(error);
        next(handshakeError('INTERNAL_ERROR', 'Guest socket authentication failed'));
      });
  });

  staffNamespace.use((socket, next) => {
    void authenticateStaff(socket, authRepository, config.appOrigin, now())
      .then((auth) => {
        socket.data.staff = auth;
        next();
      })
      .catch((error: unknown) => {
        if (isHandshakeError(error)) {
          next(error);
          return;
        }
        dependencies.reportError(error);
        next(handshakeError('INTERNAL_ERROR', 'Staff socket authentication failed'));
      });
  });

  guestNamespace.on('connection', (socket) => {
    const auth = socket.data.guest;
    if (!auth) {
      socket.disconnect(true);
      return;
    }
    const bookingId = auth.session.bookingId;
    void socket.join(`booking:${bookingId}`);
    scheduleGuestCheckout(socket, auth.session);
    trackUnknownEvents(socket, guestClientEvents, () => {
      unknownEventCount += 1;
    });

    socket.on(SOCKET_EVENTS.CALL_REQUEST, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        if (!consumeRate(rateCounts, socket.id, 'call:request', 3, 60_000, now())) {
          return emitSocketError(socket, 'RATE_LIMITED', 'Call request limit reached');
        }
        const parsed = CallRequestPayloadSchema.safeParse(payload ?? {});
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid call request');
        }
        const current = await requireCurrentGuest(socket, guestRepository, now);
        if (!current) {
          return;
        }
        const result = await repository.createCall(current.bookingId, new Date(now()));
        if (!result.ok) {
          if (result.reason === 'not_active') {
            return revokeBooking(current.bookingId, 'checkout');
          }
          socket.emit(SOCKET_EVENTS.CALL_BUSY, {
            message: 'A call is already active for this stay',
          });
          return;
        }
        if (!socket.connected) {
          await repository.cancelCall(result.value.call.id, current.bookingId, new Date(now()));
          return;
        }

        const call: LiveCall = {
          context: result.value,
          guestSocketId: socket.id,
          staffSocketId: null,
          state: 'ringing',
          ringTimer: null,
          guestOfferSent: false,
          guestIceBuffer: [],
        };
        liveCalls.set(result.value.call.id, call);
        callsByBooking.set(current.bookingId, result.value.call.id);
        await socket.join(`call:${result.value.call.id}`);
        socket.emit(
          SOCKET_EVENTS.CALL_RINGING,
          CallRingingPayloadSchema.parse({ callId: result.value.call.id }),
        );
        staffNamespace.to('staff:all').emit(
          SOCKET_EVENTS.CALL_INCOMING,
          CallIncomingPayloadSchema.parse({
            callId: result.value.call.id,
            bookingId: current.bookingId,
            roomNumber: result.value.roomNumber,
            roomLabel: `Room ${result.value.roomNumber}`,
            guestName: current.booking.guestName,
            startedAt: result.value.call.startedAt.toISOString(),
            ringSeconds: RING_TIMEOUT_MS / 1000,
          }),
        );
        call.ringTimer = setTimeout(() => {
          void withSocketErrorHandling(dependencies, socket, async () => {
            const expired = await repository.expireCall(call.context.call.id, new Date(now()));
            if (expired?.ok) {
              finishCall(
                call,
                expired.value,
                'missed',
                guestNamespace,
                staffNamespace,
                liveCalls,
                callsByBooking,
              );
            }
          });
        }, RING_TIMEOUT_MS);
      });
    });

    socket.on(SOCKET_EVENTS.CALL_CANCEL, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const current = await requireCurrentGuest(socket, guestRepository, now);
        if (!current) {
          return;
        }
        const parsed = parseEmptyOrCallId(payload);
        if (!parsed.ok) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid call cancellation');
        }
        const callId = parsed.callId ?? callsByBooking.get(current.bookingId);
        if (!callId || callsByBooking.get(current.bookingId) !== callId) {
          return emitSocketError(socket, 'CALL_GONE', 'There is no ringing call to cancel');
        }
        const call = liveCalls.get(callId);
        if (!call || call.guestSocketId !== socket.id) {
          return emitSocketError(
            socket,
            'FORBIDDEN',
            'Only the calling guest can cancel this call',
          );
        }
        const result = await repository.cancelCall(callId, current.bookingId, new Date(now()));
        if (!result.ok) {
          return emitSocketError(socket, 'CALL_GONE', 'The call can no longer be cancelled');
        }
        finishCall(
          call,
          result.value,
          'cancelled',
          guestNamespace,
          staffNamespace,
          liveCalls,
          callsByBooking,
        );
      });
    });

    socket.on(SOCKET_EVENTS.CALL_END, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const current = await requireCurrentGuest(socket, guestRepository, now);
        if (!current) {
          return;
        }
        const parsed = parseEmptyOrCallId(payload);
        if (!parsed.ok) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid call end request');
        }
        const callId = parsed.callId ?? callsByBooking.get(current.bookingId);
        const call = callId ? liveCalls.get(callId) : undefined;
        if (!call || call.guestSocketId !== socket.id) {
          return emitSocketError(socket, 'CALL_GONE', 'The call is no longer active');
        }
        await endCallAsParticipant(call, { kind: 'guest', bookingId: current.bookingId }, 'hangup');
      });
    });

    socket.on(SOCKET_EVENTS.CALL_CALLBACK, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        if (!EmptySocketPayloadSchema.safeParse(payload ?? {}).success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid callback request');
        }
        const current = await requireCurrentGuest(socket, guestRepository, now);
        if (!current) {
          return;
        }
        const result = await repository.createCallback(current.bookingId, new Date(now()));
        if (!result.ok) {
          return revokeBooking(current.bookingId, 'checkout');
        }
        socket.emit(SOCKET_EVENTS.CALLBACK_QUEUED, CallbackQueuedPayloadSchema.parse({}));
        if (result.created) {
          staffNamespace.to('staff:all').emit(
            SOCKET_EVENTS.CALLBACK_NEW,
            CallbackNewPayloadSchema.parse({
              id: result.callback.id,
              roomLabel: `Room ${result.roomNumber}`,
              at: result.callback.createdAt.toISOString(),
            }),
          );
        }
      });
    });

    socket.on(SOCKET_EVENTS.WEBRTC_OFFER, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const current = await requireCurrentGuest(socket, guestRepository, now);
        if (!current) {
          return;
        }
        if (!consumeRate(rateCounts, socket.id, 'webrtc', 200, 60_000, now())) {
          return emitSocketError(socket, 'RATE_LIMITED', 'Signaling rate limit reached');
        }
        const parsed = GuestWebRtcOfferPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid WebRTC offer');
        }
        const callId = callsByBooking.get(current.bookingId);
        const call = callId ? liveCalls.get(callId) : undefined;
        if (!call || call.guestSocketId !== socket.id || !call.staffSocketId) {
          return emitSocketError(socket, 'CALL_GONE', 'No accepted call is available');
        }
        call.state = 'accepted';
        call.guestOfferSent = true;
        staffNamespace.to(call.staffSocketId).emit(
          SOCKET_EVENTS.WEBRTC_OFFER,
          WebRtcRelayPayloadSchema.parse({
            callId: call.context.call.id,
            sdp: parsed.data.sdp,
            type: 'offer',
          }),
        );
        for (const buffered of call.guestIceBuffer.splice(0)) {
          if (now() - buffered.queuedAt <= ICE_BUFFER_MS) {
            staffNamespace.to(call.staffSocketId).emit(
              SOCKET_EVENTS.WEBRTC_ICE,
              WebRtcIcePayloadSchema.parse({
                callId: call.context.call.id,
                candidate: buffered.candidate,
              }),
            );
          }
        }
      });
    });

    socket.on(SOCKET_EVENTS.WEBRTC_ICE, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const current = await requireCurrentGuest(socket, guestRepository, now);
        if (!current) {
          return;
        }
        if (!consumeRate(rateCounts, socket.id, 'webrtc', 200, 60_000, now())) {
          return emitSocketError(socket, 'RATE_LIMITED', 'Signaling rate limit reached');
        }
        const parsed = GuestWebRtcIcePayloadSchema.safeParse(payload);
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid ICE candidate');
        }
        const callId = callsByBooking.get(current.bookingId);
        const call = callId ? liveCalls.get(callId) : undefined;
        if (!call || call.guestSocketId !== socket.id || !call.staffSocketId) {
          return emitSocketError(socket, 'CALL_GONE', 'No accepted call is available');
        }
        if (!call.guestOfferSent) {
          if (call.guestIceBuffer.length >= ICE_BUFFER_LIMIT) {
            call.guestIceBuffer.shift();
          }
          call.guestIceBuffer.push({ candidate: parsed.data.candidate, queuedAt: now() });
          return;
        }
        staffNamespace.to(call.staffSocketId).emit(
          SOCKET_EVENTS.WEBRTC_ICE,
          WebRtcIcePayloadSchema.parse({
            callId: call.context.call.id,
            candidate: parsed.data.candidate,
          }),
        );
      });
    });

    socket.on('disconnect', () => {
      clearRateEntries(rateCounts, socket.id);
      const timer = guestTimers.get(socket.id);
      if (timer) {
        clearTimeout(timer.timer);
        guestTimers.delete(socket.id);
      }
      const callId = callsByBooking.get(bookingId);
      const call = callId ? liveCalls.get(callId) : undefined;
      if (call?.guestSocketId === socket.id) {
        trackDisconnect(endDisconnectedCall(call, { kind: 'guest', bookingId }));
      }
    });

    async function endCallAsParticipant(
      call: LiveCall,
      actor: { kind: 'guest'; bookingId: string } | { kind: 'staff'; staffId: string },
      reason: 'hangup' | 'disconnect',
    ): Promise<void> {
      const result = await repository.endCall(
        call.context.call.id,
        actor,
        new Date(now()),
        reason === 'disconnect' ? 'failed' : 'answered',
      );
      if (result.ok) {
        finishCall(
          call,
          result.value,
          reason,
          guestNamespace,
          staffNamespace,
          liveCalls,
          callsByBooking,
        );
      }
    }

    async function endDisconnectedCall(
      call: LiveCall,
      actor: { kind: 'guest'; bookingId: string } | { kind: 'staff'; staffId: string },
    ): Promise<void> {
      if (call.state === 'ringing') {
        const cancelled = await repository.cancelCall(
          call.context.call.id,
          call.context.booking.id,
          new Date(now()),
        );
        if (cancelled.ok) {
          finishCall(
            call,
            cancelled.value,
            'disconnect',
            guestNamespace,
            staffNamespace,
            liveCalls,
            callsByBooking,
          );
        }
      } else {
        await endCallAsParticipant(call, actor, 'disconnect');
      }
    }
  });

  staffNamespace.on('connection', (socket) => {
    socket.join('staff:all');
    if (lastRouterStatus) {
      socket.emit(SOCKET_EVENTS.ROUTER_STATUS, lastRouterStatus);
    }
    trackUnknownEvents(socket, staffClientEvents, () => {
      unknownEventCount += 1;
    });

    socket.on(SOCKET_EVENTS.CALL_ACCEPT, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const staff = await requireCurrentStaff(socket, authRepository, now);
        if (!staff) {
          return;
        }
        const parsed = CallIdPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid call acceptance');
        }
        const call = liveCalls.get(parsed.data.callId);
        if (!call || call.state !== 'ringing') {
          return socket.emit(SOCKET_EVENTS.CALL_GONE, { callId: parsed.data.callId });
        }
        const result = await repository.acceptCall(
          parsed.data.callId,
          staff.session.staffId,
          new Date(now()),
        );
        if (!result.ok) {
          if (result.reason === 'not_active') {
            revokeBooking(call.context.booking.id, 'checkout');
          }
          if (result.reason === 'busy') {
            socket.emit(
              SOCKET_EVENTS.CALL_BUSY,
              CallBusyPayloadSchema.parse({
                callId: parsed.data.callId,
                message: 'You are already handling another call',
              }),
            );
          } else {
            socket.emit(SOCKET_EVENTS.CALL_GONE, { callId: parsed.data.callId });
          }
          return;
        }
        if (call.context.booking.id !== result.value.booking.id) {
          socket.emit(SOCKET_EVENTS.CALL_GONE, { callId: parsed.data.callId });
          return;
        }
        if (!socket.connected) {
          const ended = await repository.endCall(
            parsed.data.callId,
            { kind: 'staff', staffId: staff.session.staffId },
            new Date(now()),
            'failed',
          );
          if (ended.ok) {
            finishCall(
              call,
              ended.value,
              'disconnect',
              guestNamespace,
              staffNamespace,
              liveCalls,
              callsByBooking,
            );
          }
          return;
        }
        if (call.ringTimer) {
          clearTimeout(call.ringTimer);
          call.ringTimer = null;
        }
        call.state = 'accepted';
        call.staffSocketId = socket.id;
        await socket.join(`call:${parsed.data.callId}`);
        const guestTurn = makeTurnCredentials(config, result.value, 'guest', now());
        const staffTurn = makeTurnCredentials(config, result.value, 'staff', now());
        guestNamespace.to(call.guestSocketId).emit(
          SOCKET_EVENTS.CALL_ACCEPTED,
          CallAcceptedPayloadSchema.parse({
            callId: parsed.data.callId,
            turnUrl: guestTurn.urls[0],
            turnUrls: guestTurn.urls,
            turnUsername: guestTurn.username,
            turnPassword: guestTurn.credential,
            ttl: guestTurn.ttlSeconds,
          }),
        );
        socket.emit(
          SOCKET_EVENTS.CALL_ACCEPTED,
          CallAcceptedPayloadSchema.parse({
            callId: parsed.data.callId,
            turnUrl: staffTurn.urls[0],
            turnUrls: staffTurn.urls,
            turnUsername: staffTurn.username,
            turnPassword: staffTurn.credential,
            ttl: staffTurn.ttlSeconds,
          }),
        );
        staffNamespace
          .to('staff:all')
          .except(socket.id)
          .emit(
            SOCKET_EVENTS.CALL_TAKEN,
            CallTakenPayloadSchema.parse({
              callId: parsed.data.callId,
              by: staff.session.staff.displayName,
            }),
          );
      });
    });

    socket.on(SOCKET_EVENTS.CALL_REJECT, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const staff = await requireCurrentStaff(socket, authRepository, now);
        if (!staff) {
          return;
        }
        const parsed = CallRejectPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid call rejection');
        }
        const call = liveCalls.get(parsed.data.callId);
        if (!call || call.state !== 'ringing') {
          return socket.emit(SOCKET_EVENTS.CALL_GONE, { callId: parsed.data.callId });
        }
        const result = await repository.rejectCall(parsed.data.callId, new Date(now()));
        if (!result.ok) {
          return socket.emit(SOCKET_EVENTS.CALL_GONE, { callId: parsed.data.callId });
        }
        guestNamespace.to(call.guestSocketId).emit(
          SOCKET_EVENTS.CALL_DECLINED,
          CallDeclinedPayloadSchema.parse({
            callId: parsed.data.callId,
            reason: parsed.data.reason ?? 'Reception declined',
          }),
        );
        finishCall(
          call,
          result.value,
          'declined',
          guestNamespace,
          staffNamespace,
          liveCalls,
          callsByBooking,
        );
      });
    });

    socket.on(SOCKET_EVENTS.CALL_END, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const staff = await requireCurrentStaff(socket, authRepository, now);
        if (!staff) {
          return;
        }
        const parsed = CallIdPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid call end request');
        }
        const call = liveCalls.get(parsed.data.callId);
        if (!call || call.staffSocketId !== socket.id) {
          return emitSocketError(
            socket,
            'FORBIDDEN',
            'Only the accepting staff socket can end this call',
          );
        }
        const result = await repository.endCall(
          parsed.data.callId,
          { kind: 'staff', staffId: staff.session.staffId },
          new Date(now()),
        );
        if (result.ok) {
          finishCall(
            call,
            result.value,
            'hangup',
            guestNamespace,
            staffNamespace,
            liveCalls,
            callsByBooking,
          );
        }
      });
    });

    socket.on(SOCKET_EVENTS.CALL_CONNECTED, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const staff = await requireCurrentStaff(socket, authRepository, now);
        if (!staff) {
          return;
        }
        const parsed = CallIdPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid call connected event');
        }
        const call = liveCalls.get(parsed.data.callId);
        if (!call || call.staffSocketId !== socket.id) {
          return emitSocketError(socket, 'FORBIDDEN', 'Only the call peer can mark it connected');
        }
        const result = await repository.markConnected(
          parsed.data.callId,
          staff.session.staffId,
          new Date(now()),
        );
        if (!result.ok) {
          if (result.reason === 'not_active') {
            revokeBooking(call.context.booking.id, 'checkout');
          }
          return emitSocketError(socket, 'CALL_GONE', 'The call is no longer active');
        }
        call.state = 'connected';
      });
    });

    socket.on(SOCKET_EVENTS.WEBRTC_ANSWER, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const staff = await requireCurrentStaff(socket, authRepository, now);
        if (!staff) {
          return;
        }
        if (!consumeRate(rateCounts, socket.id, 'webrtc', 200, 60_000, now())) {
          return emitSocketError(socket, 'RATE_LIMITED', 'Signaling rate limit reached');
        }
        const parsed = StaffWebRtcAnswerPayloadSchema.safeParse(payload);
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid WebRTC answer');
        }
        const call = liveCalls.get(parsed.data.callId);
        if (!call || call.staffSocketId !== socket.id) {
          return emitSocketError(socket, 'FORBIDDEN', 'Only the accepting staff socket can signal');
        }
        guestNamespace.to(call.guestSocketId).emit(
          SOCKET_EVENTS.WEBRTC_ANSWER,
          WebRtcRelayPayloadSchema.parse({
            callId: parsed.data.callId,
            sdp: parsed.data.sdp,
            type: 'answer',
          }),
        );
      });
    });

    socket.on(SOCKET_EVENTS.WEBRTC_ICE, (payload) => {
      void withSocketErrorHandling(dependencies, socket, async () => {
        const staff = await requireCurrentStaff(socket, authRepository, now);
        if (!staff) {
          return;
        }
        if (!consumeRate(rateCounts, socket.id, 'webrtc', 200, 60_000, now())) {
          return emitSocketError(socket, 'RATE_LIMITED', 'Signaling rate limit reached');
        }
        const parsed = WebRtcIcePayloadSchema.safeParse(payload);
        if (!parsed.success) {
          return emitSocketError(socket, 'VALIDATION_ERROR', 'Invalid ICE candidate');
        }
        const call = liveCalls.get(parsed.data.callId);
        if (!call || call.staffSocketId !== socket.id) {
          return emitSocketError(socket, 'FORBIDDEN', 'Only the accepting staff socket can signal');
        }
        guestNamespace
          .to(call.guestSocketId)
          .emit(SOCKET_EVENTS.WEBRTC_ICE, WebRtcIcePayloadSchema.parse(parsed.data));
      });
    });

    socket.on('disconnect', () => {
      clearRateEntries(rateCounts, socket.id);
      const call = [...liveCalls.values()].find(
        (candidate) => candidate.staffSocketId === socket.id,
      );
      if (call) {
        trackDisconnect(endDisconnectedStaffCall(socket, call));
      }
    });

    async function endDisconnectedStaffCall(disconnectedSocket: RealtimeSocket, call: LiveCall) {
      const staff = disconnectedSocket.data.staff;
      if (!staff) {
        return;
      }
      const result = await repository.endCall(
        call.context.call.id,
        { kind: 'staff', staffId: staff.session.staffId },
        new Date(now()),
        'failed',
      );
      if (result.ok) {
        finishCall(
          call,
          result.value,
          'disconnect',
          guestNamespace,
          staffNamespace,
          liveCalls,
          callsByBooking,
        );
      }
    }
  });

  function scheduleGuestCheckout(socket: RealtimeSocket, session: GuestSessionContext): void {
    const existing = guestTimers.get(socket.id);
    if (existing) {
      clearTimeout(existing.timer);
    }
    const bookingId = session.bookingId;
    const delay = Math.max(0, session.booking.checkOutAt.getTime() - now());
    const timer = setTimeout(() => {
      revokeBooking(bookingId, 'checkout');
    }, delay);
    guestTimers.set(socket.id, { socket, bookingId, timer });
  }

  function revokeBooking(bookingId: string, reason: 'checkout' | 'expired' = 'checkout'): void {
    guestNamespace
      .to(`booking:${bookingId}`)
      .emit(SOCKET_EVENTS.BOOKING_REVOKED, BookingRevokedPayloadSchema.parse({ reason }));
    guestNamespace.in(`booking:${bookingId}`).disconnectSockets(true);
    for (const [socketId, entry] of guestTimers) {
      if (entry.bookingId === bookingId) {
        clearTimeout(entry.timer);
        guestTimers.delete(socketId);
      }
    }
    const callId = callsByBooking.get(bookingId);
    const call = callId ? liveCalls.get(callId) : undefined;
    if (call) {
      clearLiveCall(call, liveCalls, callsByBooking);
      guestNamespace
        .in(`call:${call.context.call.id}`)
        .socketsLeave(`call:${call.context.call.id}`);
      staffNamespace
        .in(`call:${call.context.call.id}`)
        .socketsLeave(`call:${call.context.call.id}`);
      guestNamespace.to(call.guestSocketId).emit(
        SOCKET_EVENTS.CALL_ENDED,
        CallEndedPayloadSchema.parse({
          callId: call.context.call.id,
          reason: 'revoked',
          outcome: 'ended_at_checkout',
        }),
      );
      if (call.staffSocketId) {
        staffNamespace.to(call.staffSocketId).emit(
          SOCKET_EVENTS.CALL_ENDED,
          CallEndedPayloadSchema.parse({
            callId: call.context.call.id,
            reason: 'revoked',
            outcome: 'ended_at_checkout',
          }),
        );
      }
      staffNamespace.to('staff:all').emit(
        SOCKET_EVENTS.CALL_ENDED,
        CallEndedPayloadSchema.parse({
          callId: call.context.call.id,
          reason: 'revoked',
          outcome: 'ended_at_checkout',
        }),
      );
    }
  }

  function extendBooking(bookingId: string, checkOutAt: Date): void {
    const serverTime = now();
    for (const [socketId, entry] of guestTimers) {
      if (entry.bookingId !== bookingId) {
        continue;
      }
      clearTimeout(entry.timer);
      entry.socket.emit(
        SOCKET_EVENTS.STAY_UPDATED,
        StayUpdatedPayloadSchema.parse({
          checkOutAt: checkOutAt.toISOString(),
          validTillMillis: checkOutAt.getTime(),
          serverTime,
        }),
      );
      const timer = setTimeout(
        () => revokeBooking(bookingId, 'checkout'),
        Math.max(0, checkOutAt.getTime() - serverTime),
      );
      guestTimers.set(socketId, { ...entry, timer });
    }
  }

  function notifyBookingUpdated(bookingId: string, status: BookingStatus): void {
    staffNamespace
      .to('staff:all')
      .emit(
        SOCKET_EVENTS.BOOKING_UPDATED,
        BookingUpdatedPayloadSchema.parse({ bookingId, status }),
      );
  }

  function notifyJobUpdated(payload: JobUpdatedPayload): void {
    staffNamespace
      .to('staff:all')
      .emit(SOCKET_EVENTS.JOB_UPDATED, JobUpdatedPayloadSchema.parse(payload));
  }

  function notifyRevocationProgress(payload: {
    bookingId: string;
    jobId: string;
    status: 'running' | 'verifying' | 'failed_retrying' | 'done';
    steps: RevocationJobStep[];
    errorCode?: string;
  }): void {
    staffNamespace
      .to('staff:all')
      .emit(SOCKET_EVENTS.BOOKING_REVOKED, BookingRevokedPayloadSchema.parse(payload));
  }

  function notifyRequestCreated(payload: GuestRequestEventPayload): void {
    staffNamespace
      .to('staff:all')
      .emit(SOCKET_EVENTS.REQUEST_NEW, GuestRequestEventPayloadSchema.parse(payload));
  }

  function notifyRequestUpdated(payload: GuestRequestEventPayload): void {
    const parsed = GuestRequestEventPayloadSchema.parse(payload);
    guestNamespace.to(`booking:${parsed.bookingId}`).emit(SOCKET_EVENTS.REQUEST_UPDATED, parsed);
    staffNamespace.to('staff:all').emit(SOCKET_EVENTS.REQUEST_UPDATED, parsed);
  }

  function notifyRouterStatus(payload: RouterStatusPayload): void {
    lastRouterStatus = RouterStatusPayloadSchema.parse(payload);
    staffNamespace.to('staff:all').emit(SOCKET_EVENTS.ROUTER_STATUS, lastRouterStatus);
  }

  function trackDisconnect(task: Promise<void>): void {
    const tracked = task.catch(dependencies.reportError);
    disconnectTasks.add(tracked);
    void tracked.finally(() => disconnectTasks.delete(tracked));
  }

  function revokeGuestSession(sessionId: string): void {
    for (const socket of guestNamespace.sockets.values()) {
      if (socket.data.guest?.session.id === sessionId) {
        emitSocketError(socket, 'UNAUTHORIZED', 'Guest session was logged out');
        socket.disconnect(true);
      }
    }
  }

  function revokeStaffSession(sessionId: string): void {
    for (const socket of staffNamespace.sockets.values()) {
      if (socket.data.staff?.session.id === sessionId) {
        emitSocketError(socket, 'UNAUTHORIZED', 'Staff session was logged out');
        socket.disconnect(true);
      }
    }
  }

  return {
    revokeBooking,
    revokeGuestSession,
    revokeStaffSession,
    extendBooking,
    notifyBookingUpdated,
    notifyJobUpdated,
    notifyRevocationProgress,
    notifyRequestCreated,
    notifyRequestUpdated,
    notifyRouterStatus,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        io.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
      await Promise.all(disconnectTasks);
    },
    get unknownEventCount() {
      return unknownEventCount;
    },
  };
}

async function authenticateGuest(
  socket: RealtimeSocket,
  repository: GuestRepository,
  appOrigin: string,
  timestamp: number,
): Promise<GuestSocketAuth> {
  // Native Android clients send no Origin header; browsers always do. When a browser sends an
  // Origin it must match exactly, so the web origin check is not weakened.
  if (
    socket.handshake.headers.origin !== undefined &&
    socket.handshake.headers.origin !== appOrigin
  ) {
    throw handshakeError('UNAUTHORIZED', 'Guest socket origin is not allowed');
  }
  const parsedAuth = z
    .strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
    .safeParse(socket.handshake.auth);
  if (!parsedAuth.success) {
    throw handshakeError('UNAUTHORIZED', 'Guest socket token is invalid');
  }
  const tokenHash = sha256(parsedAuth.data.token);
  const session = await repository.findSession(tokenHash);
  if (!session || !safeEqual(session.tokenHash, tokenHash)) {
    throw handshakeError('UNAUTHORIZED', 'Guest socket session is invalid');
  }
  const denial = guestDenial(session.booking, new Date(timestamp));
  if (denial === 'STAY_ENDED' || session.booking.guestSessionsRevokedAt !== null) {
    throw handshakeError('STAY_ENDED', 'Stay ended; unauthorized guest socket');
  }
  if (session.revokedAt !== null) {
    throw handshakeError('UNAUTHORIZED', 'Guest socket session is revoked');
  }
  if (denial === 'NOT_YET_CHECKED_IN' || !canGuestAccess(session.booking, new Date(timestamp))) {
    throw handshakeError('NOT_YET_CHECKED_IN', 'Guest stay has not started');
  }
  return { session, tokenHash };
}

async function authenticateStaff(
  socket: RealtimeSocket,
  repository: AuthRepository,
  appOrigin: string,
  timestamp: number,
): Promise<StaffSocketAuth> {
  // Native clients send no Origin header; browsers always do. When present it must match
  // exactly, so the web origin check is not weakened.
  if (
    socket.handshake.headers.origin !== undefined &&
    socket.handshake.headers.origin !== appOrigin
  ) {
    throw handshakeError('UNAUTHORIZED', 'Staff socket origin is not allowed');
  }
  const token = readCookie(socket.handshake.headers.cookie, STAFF_COOKIE);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw handshakeError('UNAUTHORIZED', 'Staff socket session is required');
  }
  const session = await repository.findSession(sha256(token));
  if (
    !session ||
    session.revokedAt ||
    !session.staff.isActive ||
    session.expiresAt.getTime() <= timestamp ||
    timestamp - session.lastSeenAt.getTime() >= STAFF_IDLE_MS ||
    timestamp - session.createdAt.getTime() >= STAFF_ABSOLUTE_MS
  ) {
    throw handshakeError('UNAUTHORIZED', 'Staff socket session is invalid or expired');
  }
  await repository.touchSession(session.id, new Date(timestamp));
  return { session, token };
}

async function requireCurrentStaff(
  socket: RealtimeSocket,
  repository: AuthRepository,
  now: () => number,
): Promise<StaffSocketAuth | null> {
  const auth = socket.data.staff;
  if (!auth) {
    emitSocketError(socket, 'UNAUTHORIZED', 'Staff session is unavailable');
    socket.disconnect(true);
    return null;
  }
  const timestamp = now();
  const session = await repository.findSession(sha256(auth.token));
  if (
    !session ||
    session.id !== auth.session.id ||
    session.revokedAt !== null ||
    !session.staff.isActive ||
    session.expiresAt.getTime() <= timestamp ||
    timestamp - session.lastSeenAt.getTime() >= STAFF_IDLE_MS ||
    timestamp - session.createdAt.getTime() >= STAFF_ABSOLUTE_MS
  ) {
    emitSocketError(socket, 'UNAUTHORIZED', 'Staff session is invalid or expired');
    socket.disconnect(true);
    return null;
  }
  await repository.touchSession(session.id, new Date(timestamp));
  return { session, token: auth.token };
}

async function requireCurrentGuest(
  socket: RealtimeSocket,
  repository: GuestRepository,
  now: () => number,
): Promise<GuestSessionContext | null> {
  const auth = socket.data.guest;
  if (!auth) {
    emitSocketError(socket, 'NOT_YET_CHECKED_IN', 'Guest session is unavailable');
    return null;
  }
  const session = await repository.findSession(auth.tokenHash);
  if (!session || !safeEqual(session.tokenHash, auth.tokenHash)) {
    socket.emit(SOCKET_EVENTS.BOOKING_REVOKED, { reason: 'checkout' });
    socket.disconnect(true);
    return null;
  }
  const timestamp = now();
  const denial = guestDenial(session.booking, new Date(timestamp));
  if (
    session.revokedAt !== null ||
    session.booking.guestSessionsRevokedAt !== null ||
    denial === 'STAY_ENDED'
  ) {
    socket.emit(SOCKET_EVENTS.BOOKING_REVOKED, { reason: 'checkout' });
    socket.disconnect(true);
    return null;
  }
  if (denial === 'NOT_YET_CHECKED_IN' || !canGuestAccess(session.booking, new Date(timestamp))) {
    emitSocketError(socket, 'NOT_YET_CHECKED_IN', 'Guest stay has not started');
    socket.disconnect(true);
    return null;
  }
  return session;
}

function makeTurnCredentials(
  config: ServerConfig,
  context: CallContext,
  role: 'guest' | 'staff',
  timestamp: number,
): TurnCredentials {
  const result = turnCredentials(
    config.turnSecret,
    context.call.id,
    role,
    600,
    timestamp,
    context.booking.checkOutAt,
  );
  return {
    urls: [
      `turn:${config.turnHost}:3478?transport=udp`,
      `turn:${config.turnHost}:3478?transport=tcp`,
    ],
    username: result.username,
    credential: result.credential,
    ttlSeconds: result.ttlSec,
  };
}

function finishCall(
  liveCall: LiveCall,
  result: CallContext,
  reason:
    | 'hangup'
    | 'timeout'
    | 'revoked'
    | 'disconnect'
    | 'declined'
    | 'missed'
    | 'cancelled'
    | 'failed',
  guestNamespace: GuestNamespace,
  staffNamespace: StaffNamespace,
  liveCalls: Map<string, LiveCall>,
  callsByBooking: Map<string, string>,
): void {
  if (liveCall.ringTimer) {
    clearTimeout(liveCall.ringTimer);
    liveCall.ringTimer = null;
  }
  liveCall.guestIceBuffer.length = 0;
  clearLiveCall(liveCall, liveCalls, callsByBooking);
  guestNamespace.in(`call:${result.call.id}`).socketsLeave(`call:${result.call.id}`);
  staffNamespace.in(`call:${result.call.id}`).socketsLeave(`call:${result.call.id}`);
  const payload = CallEndedPayloadSchema.parse({
    callId: result.call.id,
    reason: reason === 'timeout' ? 'missed' : reason,
    ...(result.call.outcome === null ? {} : { outcome: result.call.outcome }),
    ...(result.call.durationSeconds === null
      ? {}
      : { durationSeconds: result.call.durationSeconds }),
  });
  guestNamespace.to(liveCall.guestSocketId).emit(SOCKET_EVENTS.CALL_ENDED, payload);
  if (liveCall.staffSocketId) {
    staffNamespace.to(liveCall.staffSocketId).emit(SOCKET_EVENTS.CALL_ENDED, payload);
  }
  staffNamespace.to('staff:all').emit(SOCKET_EVENTS.CALL_ENDED, payload);
  if (result.call.endedAt && result.call.outcome) {
    staffNamespace.to('staff:all').emit(
      SOCKET_EVENTS.CALL_LOGGED,
      CallLoggedPayloadSchema.parse({
        call: {
          id: result.call.id,
          bookingId: result.call.bookingId,
          roomNumber: result.roomNumber,
          state: result.call.state,
          outcome: result.call.outcome,
          startedAt: result.call.startedAt.toISOString(),
          answeredAt: result.call.answeredAt?.toISOString() ?? null,
          endedAt: result.call.endedAt.toISOString(),
          durationSeconds: result.call.durationSeconds,
        },
      }),
    );
  }
}

function clearLiveCall(
  call: LiveCall,
  liveCalls: Map<string, LiveCall>,
  callsByBooking: Map<string, string>,
): void {
  if (call.ringTimer) {
    clearTimeout(call.ringTimer);
  }
  liveCalls.delete(call.context.call.id);
  callsByBooking.delete(call.context.booking.id);
  call.guestIceBuffer.length = 0;
}

function parseEmptyOrCallId(payload: unknown): { ok: true; callId?: string } | { ok: false } {
  if (EmptySocketPayloadSchema.safeParse(payload ?? {}).success) {
    return { ok: true };
  }
  const parsed = CallIdPayloadSchema.safeParse(payload);
  return parsed.success ? { ok: true, callId: parsed.data.callId } : { ok: false };
}

function consumeRate(
  entries: Map<string, { count: number; resetsAt: number }>,
  socketId: string,
  event: string,
  limit: number,
  windowMs: number,
  timestamp: number,
): boolean {
  const key = `${socketId}:${event}`;
  let entry = entries.get(key);
  if (!entry && entries.size >= 10_000) {
    for (const [existingKey, value] of entries) {
      if (value.resetsAt <= timestamp) {
        entries.delete(existingKey);
      }
    }
    if (entries.size >= 10_000) {
      return false;
    }
  }
  if (!entry || entry.resetsAt <= timestamp) {
    entry = { count: 0, resetsAt: timestamp + windowMs };
    entries.set(key, entry);
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}

function clearRateEntries(
  entries: Map<string, { count: number; resetsAt: number }>,
  socketId: string,
): void {
  const prefix = `${socketId}:`;
  for (const key of entries.keys()) {
    if (key.startsWith(prefix)) {
      entries.delete(key);
    }
  }
}

function trackUnknownEvents(
  socket: RealtimeSocket,
  allowed: Set<string>,
  onUnknown: () => void,
): void {
  socket.onAny((event) => {
    if (!allowed.has(event)) {
      onUnknown();
    }
  });
}

async function withSocketErrorHandling(
  dependencies: RealtimeDependencies,
  socket: RealtimeSocket,
  operation: () => Promise<unknown>,
): Promise<void> {
  try {
    await operation();
  } catch (error) {
    dependencies.reportError(error);
    emitSocketError(socket, 'INTERNAL_ERROR', 'Realtime operation failed');
  }
}

function emitSocketError(
  socket: RealtimeSocket,
  code: z.infer<typeof SocketErrorPayloadSchema>['code'],
  message: string,
): void {
  socket.emit(SOCKET_EVENTS.SOCKET_ERROR, SocketErrorPayloadSchema.parse({ code, message }));
}

function handshakeError(
  code: z.infer<typeof SocketErrorPayloadSchema>['code'],
  message: string,
): Error & { data: { code: string } } {
  const error = new Error(`${code}: ${message}`) as Error & { data: { code: string } };
  error.data = { code };
  return error;
}

function isHandshakeError(error: unknown): error is Error & { data: { code: string } } {
  return (
    error instanceof Error &&
    'data' in error &&
    typeof error.data === 'object' &&
    error.data !== null &&
    'code' in error.data &&
    typeof error.data.code === 'string'
  );
}

function readCookie(header: string | string[] | undefined, name: string): string | null {
  if (typeof header !== 'string') {
    return null;
  }
  for (const item of header.split(';')) {
    const separator = item.indexOf('=');
    if (separator > 0 && item.slice(0, separator).trim() === name) {
      return item.slice(separator + 1).trim();
    }
  }
  return null;
}
