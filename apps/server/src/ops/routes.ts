import type { FastifyInstance, FastifyReply } from 'fastify';
import { IdParamSchema, UuidSchema, z } from '@lodgelink/shared';
import { requireStaffRole, type StaffRouteGuards } from '../auth/routes.js';
import type { CallbackRecord, JobRecord, OpsRepository } from './repository.js';

const MAX_JOBS = 200;
const DEFAULT_JOBS = 100;
const MAX_CALLBACKS = 200;

const jobsQuerySchema = z.object({
  status: z.string().trim().min(1).max(32).optional(),
});

const retryParamsSchema = z.object({ bookingId: UuidSchema });

const callbackUpdateSchema = z.strictObject({
  status: z.literal('done'),
});

interface OpsRouteDependencies extends StaffRouteGuards {
  repository: OpsRepository;
  now?: () => number;
}

export function registerOpsRoutes(app: FastifyInstance, dependencies: OpsRouteDependencies): void {
  const { repository, authenticate, requireCsrf } = dependencies;
  const now = dependencies.now ?? Date.now;
  const managerReader = [authenticate, requireStaffRole('manager')];
  const managerMutator = [authenticate, requireCsrf, requireStaffRole('manager')];
  const reader = [authenticate, requireStaffRole('receptionist')];
  const mutator = [authenticate, requireCsrf, requireStaffRole('receptionist')];

  app.get('/api/jobs', { preHandler: managerReader }, async (request, reply) => {
    const parsed = jobsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid jobs query');
      return;
    }
    const jobs = await repository.listJobs(parsed.data.status, MAX_JOBS);
    return { jobs: jobs.slice(0, DEFAULT_JOBS).map(toJobView) };
  });

  app.post(
    '/api/health/router/retry/:bookingId',
    { preHandler: managerMutator },
    async (request, reply) => {
      const parsedParams = retryParamsSchema.safeParse(request.params);
      if (!parsedParams.success) {
        sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid booking identifier');
        return;
      }
      const actor = request.staffAuth?.staff;
      if (!actor) {
        sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
        return;
      }
      const job = await repository.retryJob(parsedParams.data.bookingId, actor.id, new Date(now()));
      if (!job) {
        sendError(reply, 404, 'NOT_FOUND', 'No retryable job exists for this booking');
        return;
      }
      return { job: toJobView(job) };
    },
  );

  app.get('/api/callbacks', { preHandler: reader }, async () => {
    const callbacks = await repository.listCallbacks(MAX_CALLBACKS);
    return { callbacks: callbacks.map(toCallbackView) };
  });

  app.patch('/api/callbacks/:id', { preHandler: mutator }, async (request, reply) => {
    const parsedParams = IdParamSchema.safeParse(request.params);
    if (!parsedParams.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid callback identifier');
      return;
    }
    const parsedBody = callbackUpdateSchema.safeParse(request.body);
    if (!parsedBody.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid callback update');
      return;
    }
    const actor = request.staffAuth?.staff;
    if (!actor) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }
    const callback = await repository.markCallbackDone(
      parsedParams.data.id,
      actor.id,
      new Date(now()),
    );
    if (!callback) {
      sendError(reply, 404, 'NOT_FOUND', 'Callback request was not found or already done');
      return;
    }
    return { callback: toCallbackView(callback) };
  });
}

function toJobView(job: JobRecord) {
  return {
    id: job.id,
    bookingId: job.bookingId,
    kind: job.kind,
    status: job.status,
    attempts: job.attempts,
    lastError: job.lastError,
    nextAttemptAt: job.nextAttemptAt.toISOString(),
    doneAt: job.doneAt?.toISOString() ?? null,
    roomNumber: job.roomNumber,
    guestName: job.guestName,
  };
}

function toCallbackView(callback: CallbackRecord) {
  return {
    id: callback.id,
    bookingId: callback.bookingId,
    callId: callback.callId,
    status: callback.status,
    createdAt: callback.createdAt.toISOString(),
    doneById: callback.doneById,
    roomNumber: callback.roomNumber,
    guestName: callback.guestName,
  };
}

function sendError(reply: FastifyReply, statusCode: number, code: string, message: string): void {
  reply.code(statusCode).send({ error: { code, message } });
}
