import type { FastifyInstance, FastifyReply } from 'fastify';
import { IdParamSchema, z, toGuestRequestApiKey, type GuestRequestEventPayload } from '@lodgelink/shared';
import { requireStaffRole, type StaffRouteGuards } from '../auth/routes.js';
import type {
  GuestRequestRecord,
  RequestsRepository,
  RequestStatusUpdate,
  StaffRequestRecord,
} from './repository.js';
import type { RealtimeHub } from '../realtime/service.js';

const MAX_REQUESTS = 200;

const updateStatusBodySchema = z.strictObject({
  status: z.enum(['PENDING', 'CONFIRMED', 'COMPLETED']),
});

const API_STATUS: Record<GuestRequestRecord['status'], 'PENDING' | 'CONFIRMED' | 'COMPLETED'> = {
  requested: 'PENDING',
  confirmed: 'CONFIRMED',
  completed: 'COMPLETED',
  cancelled: 'COMPLETED',
};

const UI_STATUS_TO_SERVER: Record<'PENDING' | 'CONFIRMED' | 'COMPLETED', RequestStatusUpdate> = {
  PENDING: 'requested',
  CONFIRMED: 'confirmed',
  COMPLETED: 'completed',
};

interface RequestRouteDependencies extends StaffRouteGuards {
  repository: RequestsRepository;
  realtime?: Pick<RealtimeHub, 'notifyRequestUpdated'>;
  now?: () => number;
}

export function registerRequestRoutes(
  app: FastifyInstance,
  dependencies: RequestRouteDependencies,
): void {
  const { repository, authenticate, requireCsrf } = dependencies;
  const now = dependencies.now ?? Date.now;
  const reader = [authenticate, requireStaffRole('receptionist')];
  const mutator = [authenticate, requireCsrf, requireStaffRole('receptionist')];

  app.get('/api/requests', { preHandler: reader }, async () => {
    const rows = await repository.list(MAX_REQUESTS);
    return { requests: rows.map(toRequestView) };
  });

  app.patch('/api/requests/:id', { preHandler: mutator }, async (request, reply) => {
    const parsedParams = IdParamSchema.safeParse(request.params);
    if (!parsedParams.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid request identifier');
      return;
    }
    const parsedBody = updateStatusBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid request status update');
      return;
    }
    const staff = request.staffAuth?.staff;
    if (!staff) {
      sendError(reply, 401, 'UNAUTHENTICATED', 'Staff session required');
      return;
    }

    const updated = await repository.updateStatus({
      id: parsedParams.data.id,
      status: UI_STATUS_TO_SERVER[parsedBody.data.status],
      staffId: staff.id,
      now: new Date(now()),
    });
    if (!updated) {
      sendError(reply, 404, 'NOT_FOUND', 'Service request was not found');
      return;
    }
    dependencies.realtime?.notifyRequestUpdated(toRequestEvent(updated));
    return reply.send({ request: toRequestView(updated) });
  });
}

function toRequestView(row: StaffRequestRecord) {
  return {
    id: row.request.id,
    bookingId: row.request.bookingId,
    roomNumber: row.roomNumber,
    guestName: row.guestName,
    requestType: toGuestRequestApiKey(row.request.type),
    note: row.request.note ?? '',
    status: API_STATUS[row.request.status],
    createdAt: row.request.createdAt.toISOString(),
    updatedAt: row.request.updatedAt.toISOString(),
  };
}

function toRequestEvent(row: StaffRequestRecord): GuestRequestEventPayload {
  return {
    bookingId: row.request.bookingId,
    roomLabel: `Room ${row.roomNumber}`,
    request: {
      id: row.request.id,
      type: toGuestRequestApiKey(row.request.type),
      status: API_STATUS[row.request.status],
      createdAtMillis: row.request.createdAt.getTime(),
    },
  };
}

function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
): void {
  reply.code(statusCode).send({ error: { code, message } });
}
