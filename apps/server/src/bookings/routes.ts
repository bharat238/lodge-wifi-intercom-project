import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import {
  CancelBookingRequestSchema,
  CheckInNowRequestSchema,
  CheckoutBookingRequestSchema,
  BookingDetailResponseSchema,
  CreateBookingRequestSchema,
  ExtendBookingRequestSchema,
  IdParamSchema,
  ListRoomsQuerySchema,
  ListRoomsResponseSchema,
} from '@lodgelink/shared';
import type { ServerConfig } from '../config.js';
import { randomCode, sha256, encryptToken } from '../security/crypto.js';
import { requireStaffRole, type StaffRouteGuards } from '../auth/routes.js';
import type {
  BookingDetailRecord,
  BookingFailure,
  BookingRecord,
  BookingRepository,
  RevocationJobRecord,
} from './repository.js';
import type { RealtimeHub } from '../realtime/service.js';

const MAX_STAY_MS = 60 * 24 * 60 * 60 * 1000;
const BOOKING_RATE_WINDOW_MS = 60_000;
const BOOKING_RATE_MAX = 60;
const BOOKING_RATE_MAP_LIMIT = 20_000;

interface RateLimitEntry {
  count: number;
  resetsAt: number;
}

class BookingRateLimiter {
  private readonly entries = new Map<string, RateLimitEntry>();

  consume(key: string, now: number): number | null {
    let entry = this.entries.get(key);
    if (!entry && this.entries.size >= BOOKING_RATE_MAP_LIMIT) {
      for (const [existingKey, value] of this.entries) {
        if (value.resetsAt <= now) {
          this.entries.delete(existingKey);
        }
      }
      if (this.entries.size >= BOOKING_RATE_MAP_LIMIT) {
        return Math.ceil(BOOKING_RATE_WINDOW_MS / 1000);
      }
    }
    if (!entry || entry.resetsAt <= now) {
      entry = { count: 0, resetsAt: now + BOOKING_RATE_WINDOW_MS };
      this.entries.set(key, entry);
    }
    if (entry.count >= BOOKING_RATE_MAX) {
      return Math.max(1, Math.ceil((entry.resetsAt - now) / 1000));
    }
    entry.count += 1;
    return null;
  }
}

interface BookingRouteDependencies extends StaffRouteGuards {
  repository: BookingRepository;
  config: ServerConfig;
  realtime?: Pick<RealtimeHub, 'revokeBooking' | 'extendBooking' | 'notifyBookingUpdated'>;
  now?: () => number;
}

export function registerBookingRoutes(
  app: FastifyInstance,
  dependencies: BookingRouteDependencies,
): void {
  const { config, repository, authenticate, requireCsrf } = dependencies;
  const now = dependencies.now ?? Date.now;
  const limiter = new BookingRateLimiter();
  const rateLimit: preHandlerHookHandler = async (request, reply) => {
    const context = request.staffAuth;
    if (!context) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }
    const timestamp = now();
    const retryAfter =
      limiter.consume(`ip:${request.ip}`, timestamp) ??
      limiter.consume(`session:${context.sessionId}`, timestamp);
    if (retryAfter !== null) {
      reply.header('retry-after', String(retryAfter));
      sendError(reply, 429, 'RATE_LIMITED', 'Too many booking requests', {
        retryAfterSeconds: retryAfter,
      });
    }
  };
  const mutationGuards = [authenticate, requireCsrf, requireStaffRole('receptionist'), rateLimit];

  app.get('/api/rooms', { preHandler: authenticate }, async (request, reply) => {
    const parsedQuery = ListRoomsQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      sendValidationError(reply, parsedQuery.error.issues);
      return;
    }

    const rooms = await repository.listRooms({
      active:
        parsedQuery.data.active === undefined ? undefined : parsedQuery.data.active === 'true',
      now: new Date(now()),
    });
    return ListRoomsResponseSchema.parse({
      rooms: rooms.map(({ room, booking, activeDevices }) => ({
        id: room.id,
        number: room.roomNumber,
        active: room.isActive,
        floor: room.floor,
        roomType: room.roomType,
        currentBooking: booking
          ? {
              id: booking.id,
              roomId: booking.roomId,
              roomNumber: room.roomNumber,
              guestName: booking.guestName,
              guestPhone: booking.guestPhoneE164,
              deviceLimit: booking.deviceLimit,
              checkInAt: booking.checkInAt.toISOString(),
              checkOutAt: booking.checkOutAt.toISOString(),
              status: booking.status,
              closedAt: booking.closedAt?.toISOString() ?? null,
              createdAt: booking.createdAt.toISOString(),
              updatedAt: booking.updatedAt.toISOString(),
              activeDevices,
            }
          : null,
      })),
    });
  });

  app.get('/api/bookings/:id', { preHandler: authenticate }, async (request, reply) => {
    const id = parseBookingId(request, reply);
    if (!id) {
      return;
    }

    const detail = await repository.getBookingDetail(id);
    if (!detail) {
      sendError(reply, 404, 'NOT_FOUND', 'Booking was not found');
      return;
    }

    return BookingDetailResponseSchema.parse({
      booking: toBookingResponse(detail.booking),
      room: {
        id: detail.room.id,
        number: detail.room.roomNumber,
        active: detail.room.isActive,
        floor: detail.room.floor,
        roomType: detail.room.roomType,
      },
      voucherStatus: toVoucherStatus(detail.booking.status),
      guestDevices: detail.guestDevices.map((device) => ({
        id: device.id,
        deviceName: device.deviceLabel,
        activatedAt: device.createdAt.toISOString(),
        expiresAt: detail.booking.checkOutAt.toISOString(),
        revokedAt: device.revokedAt?.toISOString() ?? null,
      })),
      calls: detail.calls.map((call) => ({
        id: call.id,
        bookingId: detail.booking.id,
        roomNumber: detail.room.roomNumber,
        staffId: call.acceptedBy,
        status: toCallStatus(call),
        startedAt: call.startedAt.toISOString(),
        answeredAt: call.answeredAt?.toISOString() ?? null,
        endedAt: call.endedAt?.toISOString() ?? null,
        endReason: toCallEndReason(call),
      })),
      revocationJob: detail.revocationJob ? toRevocationJobResponse(detail.revocationJob) : null,
    });
  });

  app.post('/api/bookings', { preHandler: mutationGuards }, async (request, reply) => {
    const parsedBody = CreateBookingRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      if (parsedBody.error.issues.some((issue) => issue.path[0] === 'guestPhone')) {
        sendError(reply, 422, 'INVALID_PHONE', 'Enter a valid Indian mobile number');
        return;
      }
      sendValidationError(reply, parsedBody.error.issues);
      return;
    }
    const staff = getStaff(request, reply);
    if (!staff) {
      return;
    }

    const timestamp = now();
    const nowDate = new Date(timestamp);
    const checkInAt = parsedBody.data.checkInAt ? new Date(parsedBody.data.checkInAt) : nowDate;
    const checkOutAt = new Date(parsedBody.data.checkOutAt);
    if (
      checkOutAt.getTime() <= timestamp ||
      checkOutAt.getTime() <= checkInAt.getTime() ||
      checkOutAt.getTime() - checkInAt.getTime() > MAX_STAY_MS
    ) {
      sendError(
        reply,
        422,
        'INVALID_WINDOW',
        'Check-out must be after check-in and within 60 days',
      );
      return;
    }

    const context = await repository.getCreationContext(parsedBody.data.roomId);
    if (!context.ok) {
      sendBookingFailure(reply, context.reason);
      return;
    }

    const deviceLimit = parsedBody.data.deviceLimit ?? context.value.settings.deviceLimitDefault;
    const wifiToken = randomCode(10);
    const activationCode = randomCode(8);
    const activeKey = getActiveEncryptionKey(config);
    const apkUrl = new URL('/download/latest.apk', config.portalBaseUrl).toString();
    const whatsappText = buildWhatsAppText({
      guestName: parsedBody.data.guestName,
      lodgeName: context.value.settings.lodgeName,
      roomNumber: context.value.room.roomNumber,
      wifiSsid: context.value.settings.wifiSsid,
      wifiToken,
      activationCode,
      checkInAt,
      checkOutAt,
      apkUrl,
    });
    if (whatsappText.length > 700) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Guest message exceeds 700 characters');
      return;
    }

    const created = await repository.createBooking({
      roomId: context.value.room.id,
      guestName: parsedBody.data.guestName,
      guestPhone: parsedBody.data.guestPhone,
      checkInAt,
      checkOutAt,
      deviceLimit,
      routerUsername: routerUsernameForRoom(context.value.room.roomNumber),
      wifiTokenEnc: encryptToken(wifiToken, activeKey.key),
      wifiTokenKeyId: activeKey.id,
      activationCodeHash: sha256(activationCode),
      createdBy: staff.id,
      ip: request.ip,
      now: nowDate,
    });
    if (!created.ok) {
      sendBookingFailure(reply, created.reason);
      return;
    }

    const whatsappLink = new URL(`https://wa.me/${parsedBody.data.guestPhone.replace(/\D/g, '')}`);
    whatsappLink.searchParams.set('text', whatsappText);
    dependencies.realtime?.notifyBookingUpdated(created.value.id, created.value.status);
    return reply.code(201).send({
      booking: toBookingResponse(created.value),
      wifiToken,
      activationCode,
      activationExpiresAt: checkOutAt.toISOString(),
      whatsapp: {
        mode: 'link',
        link: whatsappLink.toString(),
        text: whatsappText,
      },
      apkUrl,
    });
  });

  app.post('/api/bookings/:id/extend', { preHandler: mutationGuards }, async (request, reply) => {
    const id = parseBookingId(request, reply);
    if (!id) {
      return;
    }
    const parsedBody = ExtendBookingRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      sendValidationError(reply, parsedBody.error.issues);
      return;
    }
    const staff = getStaff(request, reply);
    if (!staff) {
      return;
    }

    const result = await repository.extendBooking({
      bookingId: id,
      newCheckOutAt: new Date(parsedBody.data.newCheckOutAt),
      reason: parsedBody.data.reason,
      staffId: staff.id,
      staffRole: staff.role,
      ip: request.ip,
      now: new Date(now()),
    });
    if (!result.ok) {
      sendBookingFailure(reply, result.reason);
      return;
    }
    dependencies.realtime?.extendBooking(id, result.value.checkOutAt);
    dependencies.realtime?.notifyBookingUpdated(id, result.value.status);
    return reply.send({ booking: toBookingResponse(result.value) });
  });

  app.post(
    '/api/bookings/:id/checkin-now',
    { preHandler: mutationGuards },
    async (request, reply) => {
      const id = parseBookingId(request, reply);
      if (!id) {
        return;
      }
      const parsedBody = CheckInNowRequestSchema.safeParse(
        request.body === undefined ? {} : request.body,
      );
      if (!parsedBody.success) {
        sendValidationError(reply, parsedBody.error.issues);
        return;
      }
      const staff = getStaff(request, reply);
      if (!staff) {
        return;
      }

      const result = await repository.checkInNow({
        bookingId: id,
        staffId: staff.id,
        ip: request.ip,
        now: new Date(now()),
      });
      if (!result.ok) {
        sendBookingFailure(reply, result.reason);
        return;
      }
      dependencies.realtime?.notifyBookingUpdated(id, result.value.status);
      return reply.send({ booking: toBookingResponse(result.value) });
    },
  );

  app.post('/api/bookings/:id/cancel', { preHandler: mutationGuards }, async (request, reply) => {
    const id = parseBookingId(request, reply);
    if (!id) {
      return;
    }
    const parsedBody = CancelBookingRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      sendValidationError(reply, parsedBody.error.issues);
      return;
    }
    const staff = getStaff(request, reply);
    if (!staff) {
      return;
    }

    const result = await repository.cancelBooking({
      bookingId: id,
      staffId: staff.id,
      ip: request.ip,
      now: new Date(now()),
      reason: parsedBody.data.reason,
    });
    if (!result.ok) {
      sendBookingFailure(reply, result.reason);
      return;
    }
    dependencies.realtime?.revokeBooking(id, 'checkout');
    dependencies.realtime?.notifyBookingUpdated(id, result.value.status);
    return reply.send({ booking: toBookingResponse(result.value) });
  });

  app.post('/api/bookings/:id/checkout', { preHandler: mutationGuards }, async (request, reply) => {
    const id = parseBookingId(request, reply);
    if (!id) {
      return;
    }
    const parsedBody = CheckoutBookingRequestSchema.safeParse(
      request.body === undefined ? {} : request.body,
    );
    if (!parsedBody.success) {
      sendValidationError(reply, parsedBody.error.issues);
      return;
    }
    const staff = getStaff(request, reply);
    if (!staff) {
      return;
    }

    const result = await repository.checkoutBooking({
      bookingId: id,
      staffId: staff.id,
      ip: request.ip,
      now: new Date(now()),
      ...(parsedBody.data.reason === undefined ? {} : { reason: parsedBody.data.reason }),
    });
    if (!result.ok) {
      sendBookingFailure(reply, result.reason);
      return;
    }
    dependencies.realtime?.revokeBooking(id, 'checkout');
    dependencies.realtime?.notifyBookingUpdated(id, result.value.booking.status);
    return reply.send({
      booking: toBookingResponse(result.value.booking),
      revocationJob: toRevocationJobResponse(result.value.revocationJob),
    });
  });
}

function getActiveEncryptionKey(config: ServerConfig): { id: number; key: Buffer } {
  const id = config.tokenEncryptionActiveKeyId;
  const key = id === 1 ? config.tokenEncryptionKeys[1] : config.tokenEncryptionKeys[2];
  if (!key) {
    throw new Error(`Token encryption key ${id} is missing`);
  }
  return { id, key };
}

function routerUsernameForRoom(roomNumber: string): string {
  const slug = roomNumber.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!slug) {
    throw new Error('Room number cannot be converted to a router username');
  }
  return `r${slug}`;
}

function buildWhatsAppText(input: {
  guestName: string;
  lodgeName: string;
  roomNumber: string;
  wifiSsid: string;
  wifiToken: string;
  activationCode: string;
  checkInAt: Date;
  checkOutAt: Date;
  apkUrl: string;
}): string {
  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `Hello ${input.guestName}, welcome to ${input.lodgeName}. Room ${input.roomNumber}. WiFi: join "${input.wifiSsid}", open the login page and enter Room ${input.roomNumber} and token ${input.wifiToken}. Install the guest app: ${input.apkUrl}. In the app enter code ${input.activationCode}. Valid ${formatter.format(input.checkInAt)} to ${formatter.format(input.checkOutAt)}. Reception: press Call in the app.`;
}

function toBookingResponse(booking: BookingRecord) {
  return {
    id: booking.id,
    roomId: booking.roomId,
    guestName: booking.guestName,
    guestPhone: booking.guestPhoneE164,
    deviceLimit: booking.deviceLimit,
    checkInAt: booking.checkInAt.toISOString(),
    checkOutAt: booking.checkOutAt.toISOString(),
    status: booking.status,
    closedAt: booking.closedAt?.toISOString() ?? null,
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}

function toRevocationJobResponse(job: RevocationJobRecord) {
  return {
    id: job.id,
    bookingId: job.bookingId,
    status: job.status,
    attempts: job.attempts,
    nextAttemptAt: job.nextAttemptAt.toISOString(),
    steps: job.steps,
    lastError: job.lastError,
    createdAt: job.createdAt.toISOString(),
    doneAt: job.doneAt?.toISOString() ?? null,
  };
}

function toVoucherStatus(status: BookingRecord['status']) {
  switch (status) {
    case 'active':
      return 'active';
    case 'closed':
      return 'revoked';
    case 'scheduled':
    case 'cancelled':
      return 'disabled';
    case 'provisioning':
    case 'revoking':
      return null;
  }
}

function toCallStatus(call: BookingDetailRecord['calls'][number]) {
  if (call.state === 'ringing') {
    return 'ringing';
  }
  if (call.state === 'accepted' || call.state === 'connected') {
    return 'accepted';
  }
  switch (call.outcome) {
    case 'missed':
      return 'missed';
    case 'declined':
      return 'declined';
    case 'busy':
      return 'busy';
    default:
      return 'ended';
  }
}

function toCallEndReason(call: BookingDetailRecord['calls'][number]) {
  if (call.state !== 'ended') {
    return null;
  }
  switch (call.outcome) {
    case 'ended_at_checkout':
      return 'revoked';
    case 'missed':
      return 'timeout';
    case 'declined':
      return 'declined';
    case 'busy':
      return 'busy';
    case 'failed':
      return 'disconnect';
    case 'answered':
    case 'cancelled':
      return 'hangup';
    default:
      return null;
  }
}

function parseBookingId(request: FastifyRequest, reply: FastifyReply): string | null {
  const parsed = IdParamSchema.safeParse(request.params);
  if (!parsed.success) {
    sendValidationError(reply, parsed.error.issues);
    return null;
  }
  return parsed.data.id;
}

function getStaff(request: FastifyRequest, reply: FastifyReply) {
  const staff = request.staffAuth?.staff;
  if (!staff) {
    sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
    return null;
  }
  return staff;
}

function sendBookingFailure(reply: FastifyReply, reason: BookingFailure): void {
  switch (reason) {
    case 'room_not_available':
    case 'room_conflict':
      sendError(reply, 409, 'ROOM_NOT_AVAILABLE', 'Room is not available for these stay dates');
      return;
    case 'settings_missing':
      sendError(reply, 503, 'SERVICE_UNAVAILABLE', 'Lodge settings have not been configured');
      return;
    case 'not_found':
      sendError(reply, 404, 'NOT_FOUND', 'Booking was not found');
      return;
    case 'not_scheduled':
      sendError(reply, 409, 'NOT_SCHEDULED', 'Booking is not scheduled for a future check-in');
      return;
    case 'not_active':
      sendError(reply, 409, 'STAY_NOT_ACTIVE', 'Booking is not active');
      return;
    case 'invalid_window':
      sendError(reply, 422, 'INVALID_WINDOW', 'Requested stay window is invalid');
      return;
    case 'forbidden':
      sendError(reply, 403, 'FORBIDDEN', 'Receptionists may extend a stay by up to three hours');
      return;
  }
}

function sendValidationError(
  reply: FastifyReply,
  issues: Array<{ path: PropertyKey[]; message: string }>,
): void {
  sendError(
    reply,
    422,
    'VALIDATION_ERROR',
    'Request validation failed',
    issues.map((issue) => ({ path: issue.path, message: issue.message })),
  );
}

function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
): void {
  reply.code(statusCode).send({
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
    },
  });
}
