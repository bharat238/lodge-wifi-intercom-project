import type { FastifyInstance, FastifyReply } from 'fastify';
import { IsoDateTimeSchema, z } from '@lodgelink/shared';
import { requireStaffRole, type StaffRouteGuards } from '../auth/routes.js';
import type { AuditLogRecord, ExportBookingRow, ReportsRepository } from './repository.js';

const AUDIT_PAGE_SIZE = 25;
const DEFAULT_RANGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
});

const rangeQuerySchema = z.object({
  from: IsoDateTimeSchema.optional(),
  to: IsoDateTimeSchema.optional(),
});

const exportQuerySchema = z.object({
  from: IsoDateTimeSchema.optional(),
  to: IsoDateTimeSchema.optional(),
  maskPii: z.enum(['true', 'false']).optional(),
});

interface ReportsRouteDependencies extends StaffRouteGuards {
  repository: ReportsRepository;
  now?: () => number;
}

export function registerReportsRoutes(
  app: FastifyInstance,
  dependencies: ReportsRouteDependencies,
): void {
  const { repository, authenticate } = dependencies;
  const now = dependencies.now ?? Date.now;
  const adminReader = [authenticate, requireStaffRole('admin')];
  const managerReader = [authenticate, requireStaffRole('manager')];

  app.get('/api/audit', { preHandler: adminReader }, async (request, reply) => {
    const parsed = auditQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid audit pagination query');
      return;
    }
    const page = parsed.data.page;
    const { logs, total } = await repository.listAudit(page, AUDIT_PAGE_SIZE);
    return { logs: logs.map(toAuditView), page, pageSize: AUDIT_PAGE_SIZE, total };
  });

  app.get('/api/reports/occupancy', { preHandler: managerReader }, async (request, reply) => {
    const parsed = rangeQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid report date range');
      return;
    }
    const { from, to } = resolveRange(parsed.data.to, parsed.data.from, now());
    return { rows: await repository.occupancyReport(from, to) };
  });

  app.get('/api/reports/calls', { preHandler: managerReader }, async (request, reply) => {
    const parsed = rangeQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid report date range');
      return;
    }
    const { from, to } = resolveRange(parsed.data.to, parsed.data.from, now());
    return { rows: await repository.callsReport(from, to) };
  });

  app.get('/api/reports/requests', { preHandler: managerReader }, async (request, reply) => {
    const parsed = rangeQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid report date range');
      return;
    }
    const { from, to } = resolveRange(parsed.data.to, parsed.data.from, now());
    return { rows: await repository.requestsReport(from, to) };
  });

  app.get('/api/reports/export.csv', { preHandler: managerReader }, async (request, reply) => {
    const parsed = exportQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 422, 'VALIDATION_ERROR', 'Invalid export query');
      return;
    }
    const { from, to } = resolveRange(parsed.data.to, parsed.data.from, now());
    const rows = await repository.exportBookings(from, to);
    const csv = buildCsv(rows, parsed.data.maskPii === 'true');
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header('content-disposition', 'attachment; filename="lodgelink-bookings.csv"');
    return reply.send(csv);
  });
}

function resolveRange(to: string | undefined, from: string | undefined, nowMs: number): {
  from: Date;
  to: Date;
} {
  const toDate = to ? new Date(to) : new Date(nowMs);
  const fromDate = from ? new Date(from) : new Date(toDate.getTime() - DEFAULT_RANGE_DAYS * DAY_MS);
  return { from: fromDate, to: toDate };
}

function toAuditView(log: AuditLogRecord) {
  return {
    id: log.id,
    actorUserId: log.actorUserId,
    actorName: log.actorName,
    actorRole: log.actorRole,
    action: log.action,
    targetType: log.targetType,
    targetId: log.targetId,
    summary: log.summary,
    createdAt: log.createdAt.toISOString(),
  };
}

const CSV_HEADERS = [
  'Booking ID',
  'Room',
  'Guest',
  'Phone',
  'Check-In',
  'Check-Out',
  'Status',
  'Devices',
];

function buildCsv(rows: ExportBookingRow[], maskPii: boolean): string {
  const lines = [CSV_HEADERS.join(',')];
  for (const row of rows) {
    const guest = maskPii ? maskName(row.guestName) : row.guestName;
    const phone = maskPii ? maskPhone(row.guestPhone) : row.guestPhone;
    lines.push(
      [
        row.bookingId,
        row.roomNumber,
        guest,
        phone,
        row.checkInAt.toISOString(),
        row.checkOutAt.toISOString(),
        row.status,
        String(row.deviceLimit),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function maskName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return 'Guest';
  }
  return `${trimmed.charAt(0).toUpperCase()}***`;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length <= 4 ? '****' : `******${digits.slice(-4)}`;
}

function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
): void {
  reply.code(statusCode).send({ error: { code, message } });
}
