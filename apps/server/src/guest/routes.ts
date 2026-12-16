import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import {
  GuestActivateRequestSchema,
  GuestActivateResponseSchema,
  GuestApiErrorCodeSchema,
  GuestCreateRequestSchema,
  GuestCreateRequestResponseSchema,
  GuestLodgeInfoResponseSchema,
  GuestMeResponseSchema,
  GuestRequestsResponseSchema,
  GuestRequestSchema,
  GuestSessionSchema,
  toGuestRequestApiKey,
  toServerGuestRequestType,
  z,
} from '@lodgelink/shared';
import type { ServerConfig } from '../config.js';
import { decryptToken, randomToken, safeEqual, sha256 } from '../security/crypto.js';
import { canGuestAccess, guestDenial } from '../stay-clock/index.js';
import type { GuestRepository, GuestRequestRecord, GuestSessionContext } from './repository.js';
import { GuestRateLimiter } from './rate-limiter.js';
import type { RealtimeHub } from '../realtime/service.js';

const emptyObjectSchema = z.strictObject({});
const GLOBAL_IP_LIMIT = 300;
const ONE_MINUTE_MS = 60_000;
const CODE_FAILURE_LIMIT = 10;
const CODE_FAILURE_WINDOW_MS = 15 * 60_000;
const REQUEST_SESSION_LIMIT = 10;
const REQUEST_SESSION_WINDOW_MS = 60 * 60_000;

interface GuestAuthContext {
  session: GuestSessionContext;
  tokenHash: Buffer;
}

declare module 'fastify' {
  interface FastifyRequest {
    guestAuth: GuestAuthContext | null;
  }
}

interface GuestRouteDependencies {
  repository: GuestRepository;
  config: ServerConfig;
  realtime?: Pick<RealtimeHub, 'notifyRequestCreated' | 'revokeGuestSession'>;
  now?: () => number;
}

export function registerGuestRoutes(
  app: FastifyInstance,
  dependencies: GuestRouteDependencies,
): void {
  const { repository, config } = dependencies;
  const now = dependencies.now ?? Date.now;
  const globalLimiter = new GuestRateLimiter();
  const activationLimiter = new GuestRateLimiter();
  const codeFailureLimiter = new GuestRateLimiter();
  const requestLimiter = new GuestRateLimiter();
  app.decorateRequest('guestAuth', null);

  const authenticate: preHandlerHookHandler = async (request, reply) => {
    const retryAfter = globalLimiter.consume(
      `ip:${request.ip}`,
      GLOBAL_IP_LIMIT,
      ONE_MINUTE_MS,
      now(),
    );
    if (retryAfter !== null) {
      sendRateLimited(reply, retryAfter);
      return;
    }

    const token = readBearerToken(request.headers.authorization);
    if (!token) {
      sendError(reply, 401, 'UNAUTHORIZED', 'Guest session is required');
      return;
    }

    const tokenHash = sha256(token);
    const session = await repository.findSession(tokenHash);
    if (!session || !safeEqual(session.tokenHash, tokenHash)) {
      sendError(reply, 401, 'UNAUTHORIZED', 'Guest session is invalid');
      return;
    }
    request.guestAuth = { session, tokenHash };
    if (!session.revokedAt) {
      await repository.touchSession(session.id, new Date(now()));
    }
    const sessionRetryAfter = globalLimiter.consume(
      `session:${session.id}`,
      GLOBAL_IP_LIMIT,
      ONE_MINUTE_MS,
      now(),
    );
    if (sessionRetryAfter !== null) {
      sendRateLimited(reply, sessionRetryAfter);
      return;
    }
  };

  app.get('/api/guest/lodge-info', async (request, reply) => {
    if (!parseEmptyQuery(request, reply)) {
      return;
    }
    const retryAfter = globalLimiter.consume(
      `ip:${request.ip}`,
      GLOBAL_IP_LIMIT,
      ONE_MINUTE_MS,
      now(),
    );
    if (retryAfter !== null) {
      return sendRateLimited(reply, retryAfter);
    }
    const settings = await repository.getLodgeSettings();
    if (!settings) {
      return sendError(reply, 503, 'SERVICE_UNAVAILABLE', 'Lodge settings are unavailable');
    }
    return reply.send(
      GuestLodgeInfoResponseSchema.parse({
        lodgeInfo: {
          lodgeName: settings.lodgeName,
          wifiSsid: settings.wifiSsid,
          receptionHours: settings.receptionHours,
          helpText: settings.helpText,
        },
        serverTime: now(),
      }),
    );
  });

  app.post('/api/guest/activate', async (request, reply) => {
    if (!parseEmptyQuery(request, reply)) {
      return;
    }
    const ipRetryAfter = globalLimiter.consume(
      `ip:${request.ip}`,
      GLOBAL_IP_LIMIT,
      ONE_MINUTE_MS,
      now(),
    );
    if (ipRetryAfter !== null) {
      return sendRateLimited(reply, ipRetryAfter);
    }
    const activationRetryAfter = activationLimiter.consume(request.ip, 10, ONE_MINUTE_MS, now());
    if (activationRetryAfter !== null) {
      return sendRateLimited(reply, activationRetryAfter);
    }

    const parsedBody = GuestActivateRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return sendValidationError(reply, parsedBody.error);
    }
    const settings = await repository.getLodgeSettings();
    if (!settings) {
      return sendError(reply, 503, 'SERVICE_UNAVAILABLE', 'Lodge settings are unavailable');
    }
    const activationCodeHash = sha256(parsedBody.data.code);
    const failureKey = activationCodeHash.toString('hex');
    const codeRetryAfter = codeFailureLimiter.retryAfter(failureKey, CODE_FAILURE_LIMIT, now());
    if (codeRetryAfter !== null) {
      return sendRateLimited(reply, codeRetryAfter);
    }

    const token = randomToken();
    const timestamp = now();
    const result = await repository.activate({
      activationCodeHash,
      deviceIdHash: sha256(parsedBody.data.deviceId),
      tokenHash: sha256(token),
      deviceLabel: parsedBody.data.deviceLabel ?? null,
      now: new Date(timestamp),
    });
    if (!result.ok) {
      if (result.reason === 'invalid_code') {
        codeFailureLimiter.consume(
          failureKey,
          CODE_FAILURE_LIMIT,
          CODE_FAILURE_WINDOW_MS,
          timestamp,
        );
        return sendError(reply, 404, 'INVALID_CODE', 'Activation code is invalid');
      }
      if (result.reason === 'not_yet_checked_in') {
        return sendError(reply, 403, 'NOT_YET_CHECKED_IN', 'Your stay has not started yet', {
          checkInAt: result.checkInAt?.getTime(),
        });
      }
      if (result.reason === 'stay_ended') {
        return sendError(reply, 410, 'STAY_ENDED', 'Your stay has ended');
      }
      return sendError(reply, 409, 'CODE_ALREADY_USED', 'The device limit has been reached');
    }

    const wifiTokenKey = getTokenEncryptionKey(config, result.booking.wifiTokenKeyId);
    if (!wifiTokenKey) {
      throw new Error(`WiFi token encryption key ${result.booking.wifiTokenKeyId} is unavailable`);
    }
    return reply.send(
      GuestActivateResponseSchema.parse({
        token,
        session: GuestSessionSchema.parse({
          roomLabel: `Room ${result.roomNumber}`,
          guestName: result.booking.guestName,
          wifiToken: decryptToken(result.booking.wifiTokenEnc, wifiTokenKey),
          wifiSsid: settings.wifiSsid,
          checkInTimeMillis: result.booking.checkInAt.getTime(),
          validTillMillis: result.booking.checkOutAt.getTime(),
          captivePortalUrl: settings.hotspotLoginUrl,
        }),
        serverTime: timestamp,
      }),
    );
  });

  app.get('/api/guest/me', { preHandler: authenticate }, async (request, reply) => {
    if (!parseEmptyQuery(request, reply)) {
      return;
    }
    const session = getGuestSession(request, reply);
    if (!session || !requireStayAccess(session, reply, now())) {
      return;
    }
    const settings = await repository.getLodgeSettings();
    if (!settings) {
      return sendError(reply, 503, 'SERVICE_UNAVAILABLE', 'Lodge settings are unavailable');
    }
    const wifiTokenKey = getTokenEncryptionKey(config, session.booking.wifiTokenKeyId);
    if (!wifiTokenKey) {
      throw new Error(`WiFi token encryption key ${session.booking.wifiTokenKeyId} is unavailable`);
    }
    return reply.send(
      GuestMeResponseSchema.parse({
        session: GuestSessionSchema.parse({
          roomLabel: `Room ${session.roomNumber}`,
          guestName: session.booking.guestName,
          wifiToken: decryptToken(session.booking.wifiTokenEnc, wifiTokenKey),
          wifiSsid: settings.wifiSsid,
          checkInTimeMillis: session.booking.checkInAt.getTime(),
          validTillMillis: session.booking.checkOutAt.getTime(),
          captivePortalUrl: settings.hotspotLoginUrl,
        }),
        requests: (await repository.listRequests(session.bookingId)).map(mapGuestRequest),
        serverTime: now(),
      }),
    );
  });

  app.post('/api/guest/logout', { preHandler: authenticate }, async (request, reply) => {
    if (!parseEmptyQuery(request, reply)) {
      return;
    }
    if (!parseEmptyBody(request, reply)) {
      return;
    }
    const auth = request.guestAuth;
    if (!auth) {
      return sendError(reply, 401, 'UNAUTHORIZED', 'Guest session is required');
    }
    await repository.revokeSession(auth.session.id, new Date(now()));
    dependencies.realtime?.revokeGuestSession(auth.session.id);
    return reply.code(204).send();
  });

  app.get('/api/guest/requests', { preHandler: authenticate }, async (request, reply) => {
    if (!parseEmptyQuery(request, reply)) {
      return;
    }
    const session = getGuestSession(request, reply);
    if (!session || !requireStayAccess(session, reply, now())) {
      return;
    }
    return reply.send(
      GuestRequestsResponseSchema.parse({
        requests: (await repository.listRequests(session.bookingId)).map(mapGuestRequest),
        serverTime: now(),
      }),
    );
  });

  app.post('/api/guest/requests', { preHandler: authenticate }, async (request, reply) => {
    if (!parseEmptyQuery(request, reply)) {
      return;
    }
    const session = getGuestSession(request, reply);
    if (!session || !requireStayAccess(session, reply, now())) {
      return;
    }
    const parsedBody = GuestCreateRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return sendValidationError(reply, parsedBody.error);
    }
    const retryAfter = requestLimiter.consume(
      session.id,
      REQUEST_SESSION_LIMIT,
      REQUEST_SESSION_WINDOW_MS,
      now(),
    );
    if (retryAfter !== null) {
      return sendRateLimited(reply, retryAfter);
    }
    const result = await repository.createRequest({
      bookingId: session.bookingId,
      type: toServerGuestRequestType(parsedBody.data.type),
      ...(parsedBody.data.note === undefined ? {} : { note: parsedBody.data.note }),
      now: new Date(now()),
    });
    if (!result.ok) {
      if (result.reason === 'not_yet_checked_in') {
        return sendError(reply, 403, 'NOT_YET_CHECKED_IN', 'Your stay has not started yet');
      }
      if (result.reason === 'stay_ended') {
        return sendError(reply, 410, 'STAY_ENDED', 'Your stay has ended');
      }
      return sendError(reply, 429, 'TOO_MANY', 'Too many open requests of this type');
    }
    const guestRequest = mapGuestRequest(result.request);
    dependencies.realtime?.notifyRequestCreated({
      bookingId: session.bookingId,
      roomLabel: `Room ${session.roomNumber}`,
      request: guestRequest,
    });
    return reply.send(GuestCreateRequestResponseSchema.parse({ request: guestRequest }));
  });
}

function getGuestSession(request: FastifyRequest, reply: FastifyReply): GuestSessionContext | null {
  const auth = request.guestAuth;
  if (!auth) {
    sendError(reply, 401, 'UNAUTHORIZED', 'Guest session is required');
    return null;
  }
  return auth.session;
}

function requireStayAccess(
  session: GuestSessionContext,
  reply: FastifyReply,
  timestamp: number,
): boolean {
  const now = new Date(timestamp);
  const denial = guestDenial(session.booking, now);
  if (denial === 'STAY_ENDED' || session.booking.guestSessionsRevokedAt !== null) {
    sendError(reply, 410, 'STAY_ENDED', 'Your stay has ended');
    return false;
  }
  if (session.revokedAt !== null) {
    sendError(reply, 401, 'UNAUTHORIZED', 'Guest session is invalid');
    return false;
  }
  if (denial === 'NOT_YET_CHECKED_IN' || !canGuestAccess(session.booking, now)) {
    sendError(reply, 403, 'NOT_YET_CHECKED_IN', 'Your stay has not started yet', {
      checkInAt: session.booking.checkInAt.getTime(),
    });
    return false;
  }
  return true;
}

function mapGuestRequest(request: GuestRequestRecord) {
  const status = {
    requested: 'PENDING',
    confirmed: 'CONFIRMED',
    completed: 'COMPLETED',
    cancelled: 'CANCELLED',
  } as const;
  return GuestRequestSchema.parse({
    id: request.id,
    type: toGuestRequestApiKey(request.type),
    status: status[request.status],
    createdAtMillis: request.createdAt.getTime(),
  });
}

function readBearerToken(header: string | string[] | undefined): string | null {
  if (typeof header !== 'string') {
    return null;
  }
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
  return match?.[1] ?? null;
}

function getTokenEncryptionKey(config: ServerConfig, keyId: number): Buffer | undefined {
  if (keyId === 1) {
    return config.tokenEncryptionKeys[1];
  }
  if (keyId === 2) {
    return config.tokenEncryptionKeys[2];
  }
  return undefined;
}

function parseEmptyQuery(request: FastifyRequest, reply: FastifyReply): boolean {
  const parsed = emptyObjectSchema.safeParse(request.query);
  if (!parsed.success) {
    sendValidationError(reply, parsed.error);
    return false;
  }
  return true;
}

function parseEmptyBody(request: FastifyRequest, reply: FastifyReply): boolean {
  const parsed = emptyObjectSchema.safeParse(request.body ?? {});
  if (!parsed.success) {
    sendValidationError(reply, parsed.error);
    return false;
  }
  return true;
}

function sendValidationError(reply: FastifyReply, error: z.ZodError): void {
  sendError(
    reply,
    400,
    'VALIDATION_ERROR',
    'Request validation failed',
    error.issues.map((issue) => ({ path: issue.path, message: issue.message })),
  );
}

function sendRateLimited(reply: FastifyReply, retryAfterSeconds: number) {
  reply.header('retry-after', String(retryAfterSeconds));
  return sendError(reply, 429, 'RATE_LIMITED', 'Too many requests', { retryAfterSeconds });
}

function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: z.infer<typeof GuestApiErrorCodeSchema>,
  message: string,
  details?: unknown,
): FastifyReply {
  return reply.code(statusCode).send({
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
    },
  });
}
