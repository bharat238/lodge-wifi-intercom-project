import { and, count, desc, eq, gte, lt, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { auditLog, bookings, rooms, staffUsers } from '../db/schema.js';

export interface AuditLogRecord {
  id: string;
  actorUserId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  createdAt: Date;
}

export interface OccupancyReportRow {
  date: string;
  stays: number;
  occupiedRoomNights: number;
}

export interface CallsReportRow {
  date: string;
  total: number;
  missed: number;
  avgAnswerSeconds: number | null;
}

export interface RequestsReportRow {
  requestType: string;
  total: number;
  avgCompletionMinutes: number | null;
}

export interface ExportBookingRow {
  bookingId: string;
  roomNumber: string;
  guestName: string;
  guestPhone: string;
  checkInAt: Date;
  checkOutAt: Date;
  status: string;
  deviceLimit: number;
}

export interface ReportsRepository {
  listAudit(page: number, pageSize: number): Promise<{ logs: AuditLogRecord[]; total: number }>;
  occupancyReport(from: Date, to: Date): Promise<OccupancyReportRow[]>;
  callsReport(from: Date, to: Date): Promise<CallsReportRow[]>;
  requestsReport(from: Date, to: Date): Promise<RequestsReportRow[]>;
  exportBookings(from: Date, to: Date): Promise<ExportBookingRow[]>;
}

const FALLBACK_ACTOR_NAMES: Record<string, string> = {
  staff: 'Staff',
  guest: 'Guest',
  system: 'System',
};

function summariseAudit(
  action: string,
  entityType: string,
  detail: Record<string, unknown>,
): string {
  const parts = Object.entries(detail)
    .filter(([, value]) => value !== null && value !== undefined && typeof value !== 'object')
    .map(([key, value]) => `${key}: ${String(value)}`);
  return parts.length > 0 ? `${action} (${parts.join(', ')})` : `${action} on ${entityType}`;
}

export function createDrizzleReportsRepository(db: AppDatabase): ReportsRepository {
  return {
    async listAudit(page, pageSize) {
      const offset = (Math.max(1, page) - 1) * pageSize;
      const rows = await db
        .select({
          id: auditLog.id,
          actorType: auditLog.actorType,
          actorId: auditLog.actorId,
          action: auditLog.action,
          entityType: auditLog.entityType,
          entityId: auditLog.entityId,
          detail: auditLog.detail,
          createdAt: auditLog.at,
          actorName: staffUsers.displayName,
          actorRole: staffUsers.role,
        })
        .from(auditLog)
        .leftJoin(staffUsers, eq(staffUsers.id, auditLog.actorId))
        .orderBy(desc(auditLog.at))
        .limit(pageSize)
        .offset(offset);

      const [totalRow] = await db.select({ value: count() }).from(auditLog);

      return {
        logs: rows.map((row) => ({
          id: String(row.id),
          actorUserId: row.actorId ?? null,
          actorName:
            row.actorName ?? FALLBACK_ACTOR_NAMES[row.actorType] ?? row.actorType,
          actorRole: row.actorRole ?? row.actorType,
          action: row.action,
          targetType: row.entityType,
          targetId: row.entityId ?? null,
          summary: summariseAudit(row.action, row.entityType, row.detail),
          createdAt: row.createdAt,
        })),
        total: Number(totalRow?.value ?? 0),
      };
    },

    async occupancyReport(from, to) {
      const result = await db.execute(sql`
        select to_char(day, 'YYYY-MM-DD') as "date",
          count(b.id)::int as "occupiedRoomNights",
          count(b.id) filter (where date_trunc('day', b.check_in_at) = day)::int as "stays"
        from generate_series(
          ${from}::timestamptz,
          ${to}::timestamptz - interval '1 day',
          interval '1 day'
        ) as day
        left join bookings b
          on b.check_in_at < day + interval '1 day'
         and b.check_out_at > day
         and b.status <> 'cancelled'
        group by day
        order by day
      `);
      return (result.rows as Array<Record<string, unknown>>).map((row) => ({
        date: String(row['date']),
        stays: Number(row['stays'] ?? 0),
        occupiedRoomNights: Number(row['occupiedRoomNights'] ?? 0),
      }));
    },

    async callsReport(from, to) {
      const result = await db.execute(sql`
        select to_char(date_trunc('day', started_at), 'YYYY-MM-DD') as "date",
          count(*)::int as "total",
          count(*) filter (where outcome = 'missed')::int as "missed",
          avg(extract(epoch from (answered_at - started_at))) filter (
            where answered_at is not null
          ) as "avgAnswerSeconds"
        from calls
        where started_at >= ${from}::timestamptz and started_at < ${to}::timestamptz
        group by 1
        order by 1
      `);
      return (result.rows as Array<Record<string, unknown>>).map((row) => ({
        date: String(row['date']),
        total: Number(row['total'] ?? 0),
        missed: Number(row['missed'] ?? 0),
        avgAnswerSeconds:
          row['avgAnswerSeconds'] === null || row['avgAnswerSeconds'] === undefined
            ? null
            : Number(row['avgAnswerSeconds']),
      }));
    },

    async requestsReport(from, to) {
      const result = await db.execute(sql`
        select type::text as "requestType",
          count(*)::int as "total",
          avg(extract(epoch from (updated_at - created_at)) / 60) filter (
            where status = 'completed'
          ) as "avgCompletionMinutes"
        from guest_requests
        where created_at >= ${from}::timestamptz and created_at < ${to}::timestamptz
        group by 1
        order by 1
      `);
      return (result.rows as Array<Record<string, unknown>>).map((row) => ({
        requestType: String(row['requestType']),
        total: Number(row['total'] ?? 0),
        avgCompletionMinutes:
          row['avgCompletionMinutes'] === null || row['avgCompletionMinutes'] === undefined
            ? null
            : Number(row['avgCompletionMinutes']),
      }));
    },

    async exportBookings(from, to) {
      return db
        .select({
          bookingId: bookings.id,
          roomNumber: rooms.roomNumber,
          guestName: bookings.guestName,
          guestPhone: bookings.guestPhoneE164,
          checkInAt: bookings.checkInAt,
          checkOutAt: bookings.checkOutAt,
          status: bookings.status,
          deviceLimit: bookings.deviceLimit,
        })
        .from(bookings)
        .innerJoin(rooms, eq(rooms.id, bookings.roomId))
        .where(and(gte(bookings.checkInAt, from), lt(bookings.checkInAt, to)))
        .orderBy(desc(bookings.checkInAt));
    },
  };
}
