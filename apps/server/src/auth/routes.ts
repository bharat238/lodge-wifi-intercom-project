import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { ChangePasswordRequestSchema, LoginRequestSchema, z } from '@lodgelink/shared';
import type { ServerConfig } from '../config.js';
import {
  hashPassword,
  randomToken,
  safeEqual,
  sha256,
  verifyPassword,
} from '../security/crypto.js';
import { isAcceptableStaffPassword } from './password-policy.js';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  verifyTotp,
  generateTotpSecret,
  totpProvisioningUri,
} from './totp.js';
import type { AuthRepository, StaffUser } from './repository.js';
import type { RealtimeHub } from '../realtime/service.js';

const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;
const SESSION_IDLE_MS = 30 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const COOKIE_NAME = 'll_sid';

function sessionCookieAttributes(config: ServerConfig): string {
  // Secure cookies are only stored by browsers over HTTPS. Production requires an
  // HTTPS APP_ORIGIN, so derive the flag from it to keep local http:// development working.
  const secure = config.appOrigin.startsWith('https:') ? '; Secure' : '';
  return `Path=/; HttpOnly${secure}; SameSite=Strict`;
}
const loginBodySchema = LoginRequestSchema;
const changePasswordBodySchema = ChangePasswordRequestSchema;
const totpCodeBodySchema = z.strictObject({
  code: z.string().regex(/^\d{6}$/),
});
const emptyBodySchema = z.strictObject({});

export type StaffRole = 'receptionist' | 'manager' | 'admin';

interface StaffAuthContext {
  sessionId: string;
  token: string;
  staff: StaffUser;
}

declare module 'fastify' {
  interface FastifyRequest {
    staffAuth: StaffAuthContext | null;
  }
}

interface AuthDependencies {
  repository: AuthRepository;
  config: ServerConfig;
  realtime?: Pick<RealtimeHub, 'revokeStaffSession'>;
  now?: () => number;
  hashPassword?: typeof hashPassword;
  verifyPassword?: typeof verifyPassword;
}

export interface StaffRouteGuards {
  authenticate: preHandlerHookHandler;
  requireCsrf: preHandlerHookHandler;
}

interface LoginLimitEntry {
  count: number;
  resetsAt: number;
}

class LoginRateLimiter {
  private readonly entries = new Map<string, LoginLimitEntry>();

  consume(ip: string, now: number): number | null {
    let entry = this.entries.get(ip);
    if (!entry && this.entries.size >= 10_000) {
      for (const [address, value] of this.entries) {
        if (value.resetsAt <= now) {
          this.entries.delete(address);
        }
      }
      if (this.entries.size >= 10_000) {
        return Math.ceil(LOGIN_WINDOW_MS / 1000);
      }
    }
    if (!entry || entry.resetsAt <= now) {
      entry = { count: 0, resetsAt: now + LOGIN_WINDOW_MS };
      this.entries.set(ip, entry);
    }

    if (entry.count >= LOGIN_MAX_ATTEMPTS) {
      return Math.max(1, Math.ceil((entry.resetsAt - now) / 1000));
    }

    entry.count += 1;
    return null;
  }
}

export function requireStaffRole(minimumRole: StaffRole): preHandlerHookHandler {
  return async (request, reply) => {
    const context = request.staffAuth;
    if (!context) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }

    if (!roleAllowsMinimum(context.staff.role, minimumRole)) {
      sendError(reply, 403, 'FORBIDDEN', 'Insufficient staff role');
    }
  };
}

export function roleAllowsMinimum(currentRole: StaffRole, minimumRole: StaffRole): boolean {
  const roleWeight: Record<StaffRole, number> = {
    receptionist: 0,
    manager: 1,
    admin: 2,
  };
  return roleWeight[currentRole] >= roleWeight[minimumRole];
}

export function registerAuthRoutes(
  app: FastifyInstance,
  dependencies: AuthDependencies,
): StaffRouteGuards {
  const { config, repository } = dependencies;
  const now = dependencies.now ?? Date.now;
  const hash = dependencies.hashPassword ?? hashPassword;
  const verify = dependencies.verifyPassword ?? verifyPassword;
  const loginLimiter = new LoginRateLimiter();
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api/auth/')) {
      reply.header('cache-control', 'no-store');
    }
    return payload;
  });

  const authenticate: preHandlerHookHandler = async (request, reply) => {
    const token = readCookie(request.headers.cookie, COOKIE_NAME);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }

    const session = await repository.findSession(sha256(token));
    if (!session) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session is invalid');
      return;
    }

    const timestamp = now();
    if (
      session.expiresAt.getTime() <= timestamp ||
      timestamp - session.lastSeenAt.getTime() >= SESSION_IDLE_MS
    ) {
      await repository.revokeSession(session.id, new Date(timestamp));
      dependencies.realtime?.revokeStaffSession(session.id);
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session has expired');
      return;
    }

    await repository.touchSession(session.id, new Date(timestamp));
    request.staffAuth = { sessionId: session.id, token, staff: session.staff };
  };

  const requireCsrf: preHandlerHookHandler = async (request, reply) => {
    const context = request.staffAuth;
    if (!context) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }

    if (!hasTrustedOrigin(request, config.appOrigin)) {
      sendError(reply, 403, 'CSRF_REJECTED', 'Request origin is not allowed');
      return;
    }

    const supplied = request.headers['x-csrf-token'];
    const expected = csrfToken(config.sessionPepper, context.token);
    if (
      typeof supplied !== 'string' ||
      !safeEqual(Buffer.from(supplied, 'utf8'), Buffer.from(expected, 'utf8'))
    ) {
      sendError(reply, 403, 'CSRF_REJECTED', 'CSRF token is missing or invalid');
    }
  };

  app.decorateRequest('staffAuth', null);

  app.post('/api/auth/login', async (request, reply) => {
    const retryAfter = loginLimiter.consume(request.ip, now());
    if (retryAfter !== null) {
      reply.header('retry-after', String(retryAfter));
      sendError(reply, 429, 'RATE_LIMITED', 'Too many login attempts', {
        retryAfterSeconds: retryAfter,
      });
      return;
    }
    if (!hasTrustedOrigin(request, config.appOrigin)) {
      sendError(reply, 403, 'CSRF_REJECTED', 'Request origin is not allowed');
      return;
    }

    const parsedBody = loginBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'Invalid login request',
        parsedBody.error.issues.map((issue) => ({
          path: issue.path,
          message: issue.message,
        })),
      );
      return;
    }

    const timestamp = now();
    const staff = await repository.findStaffByUsername(parsedBody.data.username);
    if (!staff) {
      await hash(parsedBody.data.password);
      sendError(reply, 401, 'INVALID_CREDENTIALS', 'Username or password is incorrect');
      return;
    }

    if (staff.lockedUntil && staff.lockedUntil.getTime() > timestamp) {
      sendError(reply, 423, 'LOCKED', 'Account is temporarily locked');
      return;
    }
    if (!staff.isActive) {
      await verify(parsedBody.data.password, staff.passwordHash);
      sendError(reply, 401, 'INVALID_CREDENTIALS', 'Username or password is incorrect');
      return;
    }
    if (!(await verify(parsedBody.data.password, staff.passwordHash))) {
      await rejectLogin(repository, staff.id, timestamp, reply);
      return;
    }

    // Administrators must have TOTP in production. Local development may run an
    // administrator without an authenticator so the dashboard can be exercised offline.
    if (
      config.nodeEnv === 'production' &&
      staff.role === 'admin' &&
      !staff.totpEnabled &&
      !staff.mustChangePassword
    ) {
      sendError(reply, 401, 'TOTP_REQUIRED', 'Administrator TOTP must be enabled');
      return;
    }
    if (staff.totpEnabled) {
      if (!parsedBody.data.totp) {
        sendError(reply, 401, 'TOTP_REQUIRED', 'TOTP code is required');
        return;
      }
      if (!staff.totpSecretEnc) {
        throw new Error('TOTP is enabled but no encrypted secret is stored');
      }
      const secret = decryptTotpSecret(staff.totpSecretEnc, config.tokenEncryptionKeys);
      if (!verifyTotp(secret, parsedBody.data.totp, timestamp)) {
        await rejectLogin(repository, staff.id, timestamp, reply);
        return;
      }
    }

    await repository.clearFailedLogins(staff.id, new Date(timestamp));
    const token = randomToken();
    await repository.createSession({
      staffId: staff.id,
      tokenHash: sha256(token),
      expiresAt: new Date(timestamp + SESSION_ABSOLUTE_MS),
      lastSeenAt: new Date(timestamp),
      ip: request.ip,
      userAgent: singleHeader(request.headers['user-agent']),
    });

    reply.header(
      'set-cookie',
      `${COOKIE_NAME}=${token}; Max-Age=${SESSION_ABSOLUTE_MS / 1000}; ${sessionCookieAttributes(config)}`,
    );
    return reply.send({
      staff: publicStaff(staff),
      csrfToken: csrfToken(config.sessionPepper, token),
      mustChangePassword: staff.mustChangePassword,
    });
  });

  app.get('/api/auth/me', { preHandler: authenticate }, async (request) => {
    const context = request.staffAuth;
    if (!context) {
      throw new Error('Authenticated request has no staff context');
    }
    return {
      staff: publicStaff(context.staff),
      csrfToken: csrfToken(config.sessionPepper, context.token),
      mustChangePassword: context.staff.mustChangePassword,
    };
  });

  app.post(
    '/api/auth/logout',
    { preHandler: [authenticate, requireCsrf] },
    async (request, reply) => {
      const context = request.staffAuth;
      if (!context) {
        throw new Error('Authenticated request has no staff context');
      }
      await repository.revokeSession(context.sessionId, new Date(now()));
      dependencies.realtime?.revokeStaffSession(context.sessionId);
      reply.header(
        'set-cookie',
        `${COOKIE_NAME}=; Max-Age=0; ${sessionCookieAttributes(config)}`,
      );
      return reply.code(204).send();
    },
  );

  app.post(
    '/api/auth/change-password',
    { preHandler: [authenticate, requireCsrf] },
    async (request, reply) => {
      const context = request.staffAuth;
      if (!context) {
        throw new Error('Authenticated request has no staff context');
      }
      const parsedBody = changePasswordBodySchema.safeParse(request.body);
      if (!parsedBody.success) {
        sendError(reply, 422, 'WEAK_PASSWORD', 'Password must be at least 12 characters');
        return;
      }
      if (!isAcceptableStaffPassword(parsedBody.data.newPassword)) {
        sendError(reply, 422, 'WEAK_PASSWORD', 'Choose a longer, less common password');
        return;
      }
      if (!(await verify(parsedBody.data.currentPassword, context.staff.passwordHash))) {
        sendError(reply, 401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
        return;
      }

      await repository.updatePassword(
        context.staff.id,
        await hash(parsedBody.data.newPassword),
        new Date(now()),
      );
      return reply.code(204).send();
    },
  );

  app.post(
    '/api/auth/totp/setup',
    { preHandler: [authenticate, requireCsrf] },
    async (request, reply) => {
      const context = request.staffAuth;
      if (!context) {
        throw new Error('Authenticated request has no staff context');
      }
      if (!emptyBodySchema.safeParse(request.body ?? {}).success) {
        sendError(reply, 400, 'VALIDATION_ERROR', 'TOTP setup takes an empty object');
        return;
      }
      if (context.staff.totpEnabled) {
        sendError(reply, 409, 'CONFLICT', 'TOTP is already enabled');
        return;
      }

      const secret = generateTotpSecret();
      await repository.saveTotpSecret(
        context.staff.id,
        encryptTotpSecret(secret, config.tokenEncryptionActiveKeyId, config.tokenEncryptionKeys),
        false,
        new Date(now()),
      );
      return reply.send({
        secret,
        otpauthUrl: totpProvisioningUri(secret, context.staff.username),
      });
    },
  );

  app.post(
    '/api/auth/totp/verify',
    { preHandler: [authenticate, requireCsrf] },
    async (request, reply) => {
      const context = request.staffAuth;
      if (!context) {
        throw new Error('Authenticated request has no staff context');
      }
      const parsedBody = totpCodeBodySchema.safeParse(request.body);
      if (!parsedBody.success || !context.staff.totpSecretEnc) {
        sendError(reply, 422, 'INVALID_CODE', 'TOTP code is invalid');
        return;
      }
      const secret = decryptTotpSecret(context.staff.totpSecretEnc, config.tokenEncryptionKeys);
      if (!verifyTotp(secret, parsedBody.data.code, now())) {
        sendError(reply, 422, 'INVALID_CODE', 'TOTP code is invalid');
        return;
      }
      await repository.setTotpEnabled(context.staff.id, true, new Date(now()));
      return reply.code(204).send();
    },
  );

  app.post(
    '/api/auth/totp/disable',
    { preHandler: [authenticate, requireCsrf] },
    async (request, reply) => {
      const context = request.staffAuth;
      if (!context) {
        throw new Error('Authenticated request has no staff context');
      }
      if (context.staff.role === 'admin') {
        sendError(reply, 403, 'FORBIDDEN', 'Administrator TOTP cannot be disabled');
        return;
      }
      const parsedBody = totpCodeBodySchema.safeParse(request.body);
      if (!parsedBody.success || !context.staff.totpSecretEnc) {
        sendError(reply, 422, 'INVALID_CODE', 'TOTP code is invalid');
        return;
      }
      const secret = decryptTotpSecret(context.staff.totpSecretEnc, config.tokenEncryptionKeys);
      if (!verifyTotp(secret, parsedBody.data.code, now())) {
        sendError(reply, 422, 'INVALID_CODE', 'TOTP code is invalid');
        return;
      }
      await repository.setTotpEnabled(context.staff.id, false, new Date(now()));
      return reply.code(204).send();
    },
  );

  return { authenticate, requireCsrf };
}

function publicStaff(staff: StaffUser): Pick<
  StaffUser,
  'id' | 'username' | 'displayName' | 'role'
> & {
  active: boolean;
  createdAt: string;
  updatedAt: string;
} {
  return {
    id: staff.id,
    username: staff.username,
    displayName: staff.displayName,
    role: staff.role,
    active: staff.isActive,
    createdAt: staff.createdAt.toISOString(),
    updatedAt: staff.updatedAt.toISOString(),
  };
}

function csrfToken(pepper: Buffer, sessionToken: string): string {
  return createHmac('sha256', pepper).update(sessionToken).digest('base64url');
}

function hasTrustedOrigin(request: FastifyRequest, appOrigin: string): boolean {
  return request.headers.origin === appOrigin;
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) {
    return null;
  }

  for (const segment of header.split(';')) {
    const separator = segment.indexOf('=');
    if (separator <= 0 || segment.slice(0, separator).trim() !== name) {
      continue;
    }
    return segment.slice(separator + 1).trim();
  }
  return null;
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

async function rejectLogin(
  repository: AuthRepository,
  staffId: string,
  timestamp: number,
  reply: FastifyReply,
): Promise<void> {
  const failures = await repository.recordFailedLogin(
    staffId,
    new Date(timestamp),
    new Date(timestamp + LOGIN_LOCK_MS),
  );
  if (failures >= LOGIN_MAX_ATTEMPTS) {
    sendError(reply, 423, 'LOCKED', 'Account is temporarily locked');
    return;
  }
  sendError(reply, 401, 'INVALID_CREDENTIALS', 'Username or password is incorrect');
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
