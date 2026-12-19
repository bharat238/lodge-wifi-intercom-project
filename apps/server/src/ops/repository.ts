import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import {
  auditLog,
  bookings,
  callbackRequests,
  provisionJobs,
  revocationJobs,
  rooms,
} from '../db/schema.js';

export type JobKind = 'provision' | 'revocation';

export interface JobRecord {
  id: string;
  bookingId: string;
  kind: JobKind;
  status: string;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: Date;
  doneAt: Date | null;
  roomNumber: string;
  guestName: string;
}

export interface CallbackRecord {
  id: string;
  bookingId: string;
  callId: string | null;
  status: 'open' | 'done';
  createdAt: Date;
  doneById: string | null;
  roomNumber: string;
  guestName: string;
}

export interface OpsRepository {
  listJobs(status: string | undefined, limit: number): Promise<JobRecord[]>;
  retryJob(bookingId: string, actorId: string, now: Date): Promise<JobRecord | null>;
  listCallbacks(limit: number): Promise<CallbackRecord[]>;
  markCallbackDone(id: string, staffId: string, now: Date): Promise<CallbackRecord | null>;
}

export function createDrizzleOpsRepository(db: AppDatabase): OpsRepository {
  const provisionWithJoins = () =>
    db
      .select({
        id: provisionJobs.id,
        bookingId: provisionJobs.bookingId,
        status: provisionJobs.status,
        attempts: provisionJobs.attempts,
        lastError: provisionJobs.lastError,
        nextAttemptAt: provisionJobs.nextAttemptAt,
        roomNumber: rooms.roomNumber,
        guestName: bookings.guestName,
      })
      .from(provisionJobs)
      .innerJoin(bookings, eq(bookings.id, provisionJobs.bookingId))
      .innerJoin(rooms, eq(rooms.id, bookings.roomId));

  const revocationWithJoins = () =>
    db
      .select({
        id: revocationJobs.id,
        bookingId: revocationJobs.bookingId,
        status: revocationJobs.status,
        attempts: revocationJobs.attempts,
        lastError: revocationJobs.lastError,
        nextAttemptAt: revocationJobs.nextAttemptAt,
        doneAt: revocationJobs.doneAt,
        roomNumber: rooms.roomNumber,
        guestName: bookings.guestName,
      })
      .from(revocationJobs)
      .innerJoin(bookings, eq(bookings.id, revocationJobs.bookingId))
      .innerJoin(rooms, eq(rooms.id, bookings.roomId));

  const callbackWithJoins = () =>
    db
      .select({
        id: callbackRequests.id,
        bookingId: callbackRequests.bookingId,
        callId: callbackRequests.callId,
        status: callbackRequests.status,
        createdAt: callbackRequests.createdAt,
        doneById: callbackRequests.doneBy,
        roomNumber: rooms.roomNumber,
        guestName: bookings.guestName,
      })
      .from(callbackRequests)
      .innerJoin(bookings, eq(bookings.id, callbackRequests.bookingId))
      .innerJoin(rooms, eq(rooms.id, bookings.roomId));

  return {
    async listJobs(status, limit) {
      const [provisionRows, revocationRows] = await Promise.all([
        provisionWithJoins().orderBy(desc(provisionJobs.nextAttemptAt)).limit(limit),
        revocationWithJoins().orderBy(desc(revocationJobs.nextAttemptAt)).limit(limit),
      ]);

      const jobs: JobRecord[] = [
        ...provisionRows.map((row) => toJobRecord(row, 'provision')),
        ...revocationRows.map((row) => toJobRecord(row, 'revocation')),
      ];

      return jobs
        .filter((job) => status === undefined || job.status === status)
        .sort((a, b) => b.nextAttemptAt.getTime() - a.nextAttemptAt.getTime())
        .slice(0, limit);
    },

    async retryJob(bookingId, actorId, now) {
      return db.transaction(async (tx) => {
        const [booking] = await tx
          .select({ roomNumber: rooms.roomNumber, guestName: bookings.guestName })
          .from(bookings)
          .innerJoin(rooms, eq(rooms.id, bookings.roomId))
          .where(eq(bookings.id, bookingId))
          .limit(1);
        if (!booking) {
          return null;
        }

        const [provision] = await tx
          .select()
          .from(provisionJobs)
          .where(eq(provisionJobs.bookingId, bookingId))
          .limit(1);
        if (provision && provision.status !== 'done') {
          const [updated] = await tx
            .update(provisionJobs)
            .set({ status: 'queued', nextAttemptAt: now, lockedAt: null, lastError: null })
            .where(eq(provisionJobs.id, provision.id))
            .returning();
          if (!updated) {
            throw new Error('Provision job disappeared after retry');
          }
          await tx.insert(auditLog).values({
            actorType: 'staff',
            actorId,
            action: 'job.retry',
            entityType: 'provision_job',
            entityId: updated.id,
            detail: { bookingId, kind: 'provision' },
            at: now,
          });
          return toJobRecord(
            {
              id: updated.id,
              bookingId,
              status: updated.status,
              attempts: updated.attempts,
              lastError: updated.lastError,
              nextAttemptAt: updated.nextAttemptAt,
              ...booking,
            },
            'provision',
          );
        }

        const [revocation] = await tx
          .select()
          .from(revocationJobs)
          .where(eq(revocationJobs.bookingId, bookingId))
          .limit(1);
        if (revocation && revocation.status !== 'done') {
          const [updated] = await tx
            .update(revocationJobs)
            .set({ status: 'queued', nextAttemptAt: now, lockedAt: null, lastError: null })
            .where(eq(revocationJobs.id, revocation.id))
            .returning();
          if (!updated) {
            throw new Error('Revocation job disappeared after retry');
          }
          await tx.insert(auditLog).values({
            actorType: 'staff',
            actorId,
            action: 'job.retry',
            entityType: 'revocation_job',
            entityId: updated.id,
            detail: { bookingId, kind: 'revocation' },
            at: now,
          });
          return toJobRecord(
            {
              id: updated.id,
              bookingId,
              status: updated.status,
              attempts: updated.attempts,
              lastError: updated.lastError,
              nextAttemptAt: updated.nextAttemptAt,
              doneAt: updated.doneAt,
              ...booking,
            },
            'revocation',
          );
        }

        return null;
      });
    },

    async listCallbacks(limit) {
      return callbackWithJoins().orderBy(desc(callbackRequests.createdAt)).limit(limit);
    },

    async markCallbackDone(id, staffId, now) {
      return db.transaction(async (tx) => {
        const [updated] = await tx
          .update(callbackRequests)
          .set({ status: 'done', doneBy: staffId })
          .where(and(eq(callbackRequests.id, id), eq(callbackRequests.status, 'open')))
          .returning();
        if (!updated) {
          return null;
        }
        const [booking] = await tx
          .select({ roomNumber: rooms.roomNumber, guestName: bookings.guestName })
          .from(bookings)
          .innerJoin(rooms, eq(rooms.id, bookings.roomId))
          .where(eq(bookings.id, updated.bookingId))
          .limit(1);
        await tx.insert(auditLog).values({
          actorType: 'staff',
          actorId: staffId,
          action: 'callback.marked_done',
          entityType: 'callback_request',
          entityId: id,
          detail: { bookingId: updated.bookingId },
          at: now,
        });
        return {
          id: updated.id,
          bookingId: updated.bookingId,
          callId: updated.callId,
          status: updated.status,
          createdAt: updated.createdAt,
          doneById: updated.doneBy,
          roomNumber: booking?.roomNumber ?? '',
          guestName: booking?.guestName ?? '',
        };
      });
    },
  };
}

function toJobRecord(
  row: {
    id: bigint | string;
    bookingId: string;
    status: string;
    attempts: number;
    lastError: string | null;
    nextAttemptAt: Date;
    doneAt?: Date | null;
    roomNumber: string;
    guestName: string;
  },
  kind: JobKind,
): JobRecord {
  return {
    id: String(row.id),
    bookingId: row.bookingId,
    kind,
    status: row.status,
    attempts: row.attempts,
    lastError: row.lastError,
    nextAttemptAt: row.nextAttemptAt,
    doneAt: row.doneAt ?? null,
    roomNumber: row.roomNumber,
    guestName: row.guestName,
  };
}
