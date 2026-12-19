import type { FastifyInstance, FastifyReply } from 'fastify';
import { IdParamSchema, PaginationQuerySchema, StaffRoleSchema, z } from '@lodgelink/shared';
import { requireStaffRole, type StaffRouteGuards } from '../auth/routes.js';
import { hashPassword } from '../security/crypto.js';
import type { StaffUser } from '../auth/repository.js';
import type { NetworkSessionRecord, StaffRepository, UpdateStaffInput } from './repository.js';

const MAX_SESSIONS = 100;
const DEFAULT_SESSIONS = 50;

const createStaffBodySchema = z.strictObject({
  username: z.string().trim().min(3).max(64),
  displayName: z.string().trim().min(1).max(120),
  email: z.string().trim().max(254).optional(),
  role: StaffRoleSchema,
  password: z.string().min(8).max(256),
});

const updateStaffBodySchema = z
  .strictObject({
    displayName: z.string().trim().min(1).max(120).optional(),
    role: StaffRoleSchema.optional(),
    isActive: z.boolean().optional(),
    unlockAccount: z.boolean().optional(),
    resetPassword: z.string().min(8).max(256).optional(),
  })
  .refine(
    (value) =>
      value.displayName !== undefined ||
      value.role !== undefined ||
      value.isActive !== undefined ||
      value.unlockAccount !== undefined ||
      value.resetPassword !== undefined,
    { error: 'At least one field must be provided' },
  );

const sessionsQuerySchema = PaginationQuerySchema;

interface StaffRouteDependencies extends StaffRouteGuards {
  repository: StaffRepository;
  hashPassword?: (password: string) => Promise<string>;
  now?: () => number;
}

export function registerStaffRoutes(
  app: FastifyInstance,
  dependencies: StaffRouteDependencies,
): void {
  const { repository, authenticate, requireCsrf } = dependencies;
  const hash = dependencies.hashPassword ?? hashPassword;
  const now = dependencies.now ?? Date.now;
  const adminReader = [authenticate, requireStaffRole('admin')];
  const adminMutator = [authenticate, requireCsrf, requireStaffRole('admin')];
  const sessionReader = [authenticate, requireStaffRole('receptionist')];

  app.get('/api/staff', { preHandler: adminReader }, async () => {
    const rows = await repository.listStaff();
    return { staff: rows.map(toStaffView) };
  });

  app.post('/api/staff', { preHandler: adminMutator }, async (request, reply) => {
    const parsed = createStaffBodySchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(
        reply,
        422,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid staff details',
      );
      return;
    }
    const actor = request.staffAuth?.staff;
    if (!actor) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }
    const username = parsed.data.username.trim();
    const existing = await repository.findByUsername(username);
    if (existing) {
      sendError(reply, 409, 'USERNAME_TAKEN', `Username "${username}" is already taken`);
      return;
    }

    const created = await repository.createStaff({
      username,
      displayName: parsed.data.displayName,
      role: parsed.data.role,
      passwordHash: await hash(parsed.data.password),
      actorId: actor.id,
      ip: request.ip,
      now: new Date(now()),
    });
    return reply.code(201).send({ staff: toStaffView(created) });
  });

  app.patch('/api/staff/:id', { preHandler: adminMutator }, async (request, reply) => {
    const parsedParams = IdParamSchema.safeParse(request.params);
    if (!parsedParams.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid staff identifier');
      return;
    }
    const parsedBody = updateStaffBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      sendError(
        reply,
        422,
        'VALIDATION_ERROR',
        parsedBody.error.issues[0]?.message ?? 'Invalid staff update',
      );
      return;
    }
    const actor = request.staffAuth?.staff;
    if (!actor) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }

    const body = parsedBody.data;
    const target = await repository.findById(parsedParams.data.id);
    if (!target) {
      sendError(reply, 404, 'NOT_FOUND', 'Staff member was not found');
      return;
    }

    const removesAdminAccess =
      target.role === 'admin' &&
      target.isActive &&
      ((body.role !== undefined && body.role !== 'admin') || body.isActive === false);
    if (removesAdminAccess) {
      const activeAdmins = await repository.countActiveAdmins();
      if (activeAdmins <= 1) {
        sendError(reply, 409, 'LAST_ADMIN', 'The last active admin account cannot be disabled');
        return;
      }
    }

    const updates: UpdateStaffInput = {
      unlock: body.unlockAccount === true,
      actorId: actor.id,
      ip: request.ip,
      now: new Date(now()),
    };
    if (body.displayName !== undefined) updates.displayName = body.displayName;
    if (body.role !== undefined) updates.role = body.role;
    if (body.isActive !== undefined) updates.isActive = body.isActive;
    if (body.resetPassword !== undefined) updates.passwordHash = await hash(body.resetPassword);

    const updated = await repository.updateStaff(parsedParams.data.id, updates);
    if (!updated) {
      sendError(reply, 404, 'NOT_FOUND', 'Staff member was not found');
      return;
    }
    if (updates.isActive === false) {
      await repository.revokeSessionsForStaff(updated.id, updates.now);
    }
    return reply.send({ staff: toStaffView(updated) });
  });

  app.get('/api/sessions', { preHandler: sessionReader }, async (request, reply) => {
    const parsedQuery = sessionsQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid pagination query');
      return;
    }
    const limit = Math.min(MAX_SESSIONS, parsedQuery.data.limit ?? DEFAULT_SESSIONS);
    const offset = (Math.max(1, parsedQuery.data.page ?? 1) - 1) * limit;
    const rows = await repository.listSessions(limit, offset);
    return { sessions: rows.map(toSessionView) };
  });
}

function isAccountLocked(staff: StaffUser): boolean {
  return Boolean(staff.lockedUntil && staff.lockedUntil.getTime() > Date.now());
}

function toStaffView(staff: StaffUser) {
  return {
    id: staff.id,
    uid: staff.id,
    email: '',
    username: staff.username,
    displayName: staff.displayName,
    role: staff.role,
    totpEnabled: staff.totpEnabled,
    isActive: staff.isActive,
    isLocked: isAccountLocked(staff),
    lockedUntil: staff.lockedUntil?.toISOString() ?? null,
    lastLoginAt: staff.lastLoginAt?.toISOString() ?? null,
    createdAt: staff.createdAt.toISOString(),
  };
}

function toSessionView(row: NetworkSessionRecord) {
  return {
    id: row.id,
    bookingId: row.bookingId,
    macAddress: row.mac,
    ipAddress: row.ip,
    deviceLabel: row.deviceLabel ?? '',
    bytesIn: Number(row.bytesIn),
    bytesOut: Number(row.bytesOut),
    isActive: row.isActive,
    startedAt: row.firstSeenAt.toISOString(),
    endedAt: row.isActive ? null : row.lastSeenAt.toISOString(),
    guestName: row.guestName,
    roomNumber: row.roomNumber,
  };
}

function sendError(reply: FastifyReply, statusCode: number, code: string, message: string): void {
  reply.code(statusCode).send({ error: { code, message } });
}
