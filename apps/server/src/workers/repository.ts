import {
  RevocationJobStepSchema,
  type BookingStatus,
  type RevocationJobStep,
  type RevocationStep,
} from '@lodgelink/shared';
import { and, asc, eq, gt, inArray, isNull, lte, lt, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import {
  auditLog,
  bookings,
  calls,
  guestSessions,
  provisionJobs,
  revocationJobs,
} from '../db/schema.js';

const CLAIMABLE_PROVISION_STATUSES = ['queued', 'failed_retrying'] as const;
const CLAIMABLE_REVOCATION_STATUSES = ['queued', 'failed_retrying'] as const;

export interface WorkerBooking {
  id: string;
  status: BookingStatus;
  checkInAt: Date;
  checkOutAt: Date;
  deviceLimit: number;
  routerUsername: string;
  wifiTokenEnc: Buffer;
  wifiTokenKeyId: number;
  routerProvisionedAt: Date | null;
}

export interface ClaimedProvisionJob {
  id: string;
  attempts: number;
  booking: WorkerBooking;
}

export interface ClaimedRevocationJob {
  id: string;
  attempts: number;
  steps: RevocationJobStep[];
  booking: WorkerBooking;
}

export interface ExpiredBooking {
  bookingId: string;
  status: 'revoking' | 'closed';
}

export interface WorkerRepository {
  claimProvisionJob(now: Date, staleBefore: Date): Promise<ClaimedProvisionJob | null>;
  expireNextBooking(now: Date): Promise<ExpiredBooking | null>;
  completeProvisionJob(
    jobId: string,
    bookingId: string,
    expectedCheckOutAt: Date,
    now: Date,
  ): Promise<BookingStatus>;
  retryProvisionJob(jobId: string, nextAttemptAt: Date, errorCode: string): Promise<void>;
  claimRevocationJob(now: Date, staleBefore: Date): Promise<ClaimedRevocationJob | null>;
  revokeGuestSessions(bookingId: string, now: Date): Promise<void>;
  endActiveCalls(bookingId: string, now: Date): Promise<void>;
  recordRevocationStep(
    jobId: string,
    step: RevocationStep,
    now: Date,
  ): Promise<RevocationJobStep[]>;
  markRevocationVerifying(jobId: string, now: Date): Promise<void>;
  completeRevocationJob(jobId: string, bookingId: string, now: Date): Promise<void>;
  retryRevocationJob(
    jobId: string,
    nextAttemptAt: Date,
    errorCode: string,
    resetSteps?: boolean,
  ): Promise<void>;
}

export function createWorkerRepository(db: AppDatabase): WorkerRepository {
  return {
    async claimProvisionJob(now, staleBefore) {
      return db.transaction(async (tx) => {
        const [candidate] = await tx
          .select({ bookingId: bookings.id })
          .from(bookings)
          .innerJoin(provisionJobs, eq(provisionJobs.bookingId, bookings.id))
          .where(
            and(
              lte(provisionJobs.nextAttemptAt, now),
              or(
                inArray(provisionJobs.status, CLAIMABLE_PROVISION_STATUSES),
                and(
                  eq(provisionJobs.status, 'running'),
                  or(isNull(provisionJobs.lockedAt), lt(provisionJobs.lockedAt, staleBefore)),
                ),
              ),
              inArray(bookings.status, ['scheduled', 'provisioning', 'active']),
              lte(bookings.checkInAt, now),
              gt(bookings.checkOutAt, now),
            ),
          )
          .orderBy(asc(provisionJobs.nextAttemptAt))
          .limit(1)
          .for('update', { of: bookings, skipLocked: true });

        if (!candidate) {
          return null;
        }

        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, candidate.bookingId))
          .limit(1)
          .for('update');
        if (
          !booking ||
          !['scheduled', 'provisioning', 'active'].includes(booking.status) ||
          booking.checkInAt.getTime() > now.getTime() ||
          booking.checkOutAt.getTime() <= now.getTime()
        ) {
          return null;
        }

        const [candidateJob] = await tx
          .select()
          .from(provisionJobs)
          .where(eq(provisionJobs.bookingId, booking.id))
          .limit(1)
          .for('update');
        if (!candidateJob) {
          throw new Error('Provision job disappeared while being claimed');
        }
        const provisionJobAvailable =
          candidateJob.status === 'queued' ||
          candidateJob.status === 'failed_retrying' ||
          (candidateJob.status === 'running' &&
            (candidateJob.lockedAt === null || candidateJob.lockedAt < staleBefore));
        if (!provisionJobAvailable || candidateJob.nextAttemptAt > now) {
          return null;
        }
        const [job] = await tx
          .update(provisionJobs)
          .set({
            status: 'running',
            attempts: sql`${provisionJobs.attempts} + 1`,
            lockedAt: now,
            lastError: null,
          })
          .where(eq(provisionJobs.id, candidateJob.id))
          .returning();
        if (!job) {
          throw new Error('Provision job disappeared while being claimed');
        }

        let claimedBooking = booking;
        if (booking.status === 'scheduled') {
          const [updated] = await tx
            .update(bookings)
            .set({ status: 'provisioning', updatedAt: now })
            .where(eq(bookings.id, booking.id))
            .returning();
          if (!updated) {
            throw new Error('Booking disappeared while entering provisioning');
          }
          claimedBooking = updated;
        }

        return {
          id: job.id,
          attempts: job.attempts,
          booking: toWorkerBooking(claimedBooking),
        };
      });
    },

    async expireNextBooking(now) {
      return db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(
            and(
              inArray(bookings.status, ['scheduled', 'provisioning', 'active']),
              lte(bookings.checkOutAt, now),
            ),
          )
          .orderBy(asc(bookings.checkOutAt))
          .limit(1)
          .for('update', { skipLocked: true });
        if (!booking) {
          return null;
        }

        if (booking.status === 'scheduled') {
          const [closed] = await tx
            .update(bookings)
            .set({
              status: 'closed',
              closedAt: now,
              wifiTokenEnc: Buffer.alloc(0),
              updatedAt: now,
            })
            .where(eq(bookings.id, booking.id))
            .returning({ id: bookings.id });
          if (!closed) {
            throw new Error('Expired scheduled booking disappeared');
          }
          await tx
            .update(provisionJobs)
            .set({ status: 'done', lockedAt: null, lastError: null })
            .where(eq(provisionJobs.bookingId, booking.id));
          await tx.insert(auditLog).values({
            actorType: 'system',
            action: 'booking.expired_without_activation',
            entityType: 'booking',
            entityId: booking.id,
            detail: { expiredAt: now.toISOString() },
            at: now,
          });
          return { bookingId: booking.id, status: 'closed' };
        }

        await tx
          .update(guestSessions)
          .set({ revokedAt: now })
          .where(and(eq(guestSessions.bookingId, booking.id), isNull(guestSessions.revokedAt)));
        await tx
          .update(calls)
          .set({ state: 'ended', outcome: 'ended_at_checkout', endedAt: now })
          .where(
            and(
              eq(calls.bookingId, booking.id),
              inArray(calls.state, ['ringing', 'accepted', 'connected']),
            ),
          );
        const [revoking] = await tx
          .update(bookings)
          .set({
            status: 'revoking',
            guestSessionsRevokedAt: booking.guestSessionsRevokedAt ?? now,
            updatedAt: now,
          })
          .where(eq(bookings.id, booking.id))
          .returning({ id: bookings.id });
        if (!revoking) {
          throw new Error('Expired booking disappeared while entering revocation');
        }
        await tx
          .update(provisionJobs)
          .set({ status: 'done', lockedAt: null, lastError: null })
          .where(eq(provisionJobs.bookingId, booking.id));
        await tx
          .insert(revocationJobs)
          .values({ bookingId: booking.id, status: 'queued', nextAttemptAt: now })
          .onConflictDoNothing({ target: revocationJobs.bookingId });
        await tx.insert(auditLog).values({
          actorType: 'system',
          action: 'booking.expiry_revocation_started',
          entityType: 'booking',
          entityId: booking.id,
          detail: { expiredAt: now.toISOString() },
          at: now,
        });
        return { bookingId: booking.id, status: 'revoking' };
      });
    },

    async completeProvisionJob(jobId, bookingId, expectedCheckOutAt, now) {
      return db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, bookingId))
          .limit(1)
          .for('update');
        if (!booking) {
          throw new Error('Booking disappeared before provisioning completed');
        }
        const [job] = await tx
          .select()
          .from(provisionJobs)
          .where(eq(provisionJobs.id, jobId))
          .limit(1)
          .for('update');
        if (!job) {
          throw new Error('Provision job disappeared before completion');
        }

        let status = booking.status;
        if (
          (booking.status === 'provisioning' || booking.status === 'active') &&
          booking.checkOutAt.getTime() <= now.getTime()
        ) {
          await tx
            .update(guestSessions)
            .set({ revokedAt: now })
            .where(and(eq(guestSessions.bookingId, booking.id), isNull(guestSessions.revokedAt)));
          await tx
            .update(calls)
            .set({ state: 'ended', outcome: 'ended_at_checkout', endedAt: now })
            .where(
              and(
                eq(calls.bookingId, booking.id),
                inArray(calls.state, ['ringing', 'accepted', 'connected']),
              ),
            );
          await tx
            .update(bookings)
            .set({
              status: 'revoking',
              guestSessionsRevokedAt: booking.guestSessionsRevokedAt ?? now,
              updatedAt: now,
            })
            .where(eq(bookings.id, booking.id));
          await tx
            .insert(revocationJobs)
            .values({ bookingId: booking.id, status: 'queued', nextAttemptAt: now })
            .onConflictDoNothing({ target: revocationJobs.bookingId });
          status = 'revoking';
        } else if (booking.status === 'provisioning') {
          await tx
            .update(bookings)
            .set({
              status: 'active',
              routerProvisionedAt: booking.routerProvisionedAt ?? now,
              updatedAt: now,
            })
            .where(eq(bookings.id, booking.id));
          status = 'active';
        } else if (
          booking.status === 'active' &&
          booking.checkOutAt.getTime() !== expectedCheckOutAt.getTime()
        ) {
          await tx
            .update(provisionJobs)
            .set({ status: 'queued', nextAttemptAt: now, lockedAt: null, lastError: null })
            .where(eq(provisionJobs.id, job.id));
          return status;
        }

        await tx
          .update(provisionJobs)
          .set({ status: 'done', lockedAt: null, lastError: null })
          .where(eq(provisionJobs.id, job.id));
        return status;
      });
    },

    async retryProvisionJob(jobId, nextAttemptAt, errorCode) {
      const [updated] = await db
        .update(provisionJobs)
        .set({
          status: 'failed_retrying',
          nextAttemptAt,
          lockedAt: null,
          lastError: errorCode,
        })
        .where(eq(provisionJobs.id, jobId))
        .returning({ id: provisionJobs.id });
      if (!updated) {
        throw new Error('Provision job disappeared while recording retry');
      }
    },

    async claimRevocationJob(now, staleBefore) {
      return db.transaction(async (tx) => {
        const [candidate] = await tx
          .select({ bookingId: bookings.id })
          .from(bookings)
          .innerJoin(revocationJobs, eq(revocationJobs.bookingId, bookings.id))
          .where(
            and(
              lte(revocationJobs.nextAttemptAt, now),
              or(
                inArray(revocationJobs.status, CLAIMABLE_REVOCATION_STATUSES),
                and(
                  inArray(revocationJobs.status, ['running', 'verifying']),
                  or(isNull(revocationJobs.lockedAt), lt(revocationJobs.lockedAt, staleBefore)),
                ),
              ),
              eq(bookings.status, 'revoking'),
            ),
          )
          .orderBy(asc(revocationJobs.nextAttemptAt))
          .limit(1)
          .for('update', { of: bookings, skipLocked: true });
        if (!candidate) {
          return null;
        }

        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, candidate.bookingId))
          .limit(1)
          .for('update');
        if (!booking || booking.status !== 'revoking') {
          return null;
        }
        const [candidateJob] = await tx
          .select()
          .from(revocationJobs)
          .where(eq(revocationJobs.bookingId, booking.id))
          .limit(1)
          .for('update');
        if (!candidateJob) {
          throw new Error('Revocation job disappeared while being claimed');
        }
        const revocationJobAvailable =
          candidateJob.status === 'queued' ||
          candidateJob.status === 'failed_retrying' ||
          ((candidateJob.status === 'running' || candidateJob.status === 'verifying') &&
            (candidateJob.lockedAt === null || candidateJob.lockedAt < staleBefore));
        if (!revocationJobAvailable || candidateJob.nextAttemptAt > now) {
          return null;
        }
        const [job] = await tx
          .update(revocationJobs)
          .set({
            status: 'running',
            attempts: sql`${revocationJobs.attempts} + 1`,
            lockedAt: now,
            lastError: null,
          })
          .where(eq(revocationJobs.id, candidateJob.id))
          .returning();
        if (!job) {
          throw new Error('Revocation job disappeared while being claimed');
        }

        return {
          id: job.id,
          attempts: job.attempts,
          steps: parseSteps(job.steps),
          booking: toWorkerBooking(booking),
        };
      });
    },

    async revokeGuestSessions(bookingId, now) {
      await db
        .update(guestSessions)
        .set({ revokedAt: now })
        .where(and(eq(guestSessions.bookingId, bookingId), isNull(guestSessions.revokedAt)));
    },

    async endActiveCalls(bookingId, now) {
      await db
        .update(calls)
        .set({ state: 'ended', outcome: 'ended_at_checkout', endedAt: now })
        .where(
          and(
            eq(calls.bookingId, bookingId),
            inArray(calls.state, ['ringing', 'accepted', 'connected']),
          ),
        );
    },

    async recordRevocationStep(jobId, step, now) {
      return db.transaction(async (tx) => {
        const [job] = await tx
          .select()
          .from(revocationJobs)
          .where(eq(revocationJobs.id, jobId))
          .limit(1)
          .for('update');
        if (!job) {
          throw new Error('Revocation job disappeared while recording a step');
        }
        const steps = parseSteps(job.steps);
        if (!steps.some((entry) => entry.step === step)) {
          steps.push({ step, completedAt: now.toISOString() });
          await tx.update(revocationJobs).set({ steps }).where(eq(revocationJobs.id, jobId));
        }
        return steps;
      });
    },

    async markRevocationVerifying(jobId, now) {
      const [updated] = await db
        .update(revocationJobs)
        .set({ status: 'verifying', lockedAt: now })
        .where(eq(revocationJobs.id, jobId))
        .returning({ id: revocationJobs.id });
      if (!updated) {
        throw new Error('Revocation job disappeared before read-back verification');
      }
    },

    async completeRevocationJob(jobId, bookingId, now) {
      await db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, bookingId))
          .limit(1)
          .for('update');
        if (!booking || booking.status !== 'revoking') {
          throw new Error('Booking must remain revoking until router cleanup is verified');
        }
        const [job] = await tx
          .select()
          .from(revocationJobs)
          .where(eq(revocationJobs.id, jobId))
          .limit(1)
          .for('update');
        if (!job) {
          throw new Error('Revocation job disappeared before completion');
        }
        if (
          job.status !== 'verifying' ||
          !parseSteps(job.steps).some((entry) => entry.step === 'verify_clean')
        ) {
          throw new Error('Router cleanup read-back must be recorded before closing the booking');
        }

        await tx
          .update(bookings)
          .set({
            status: 'closed',
            closedAt: now,
            wifiTokenEnc: Buffer.alloc(0),
            updatedAt: now,
          })
          .where(eq(bookings.id, bookingId));
        await tx
          .update(revocationJobs)
          .set({ status: 'done', doneAt: now, lockedAt: null, lastError: null })
          .where(eq(revocationJobs.id, jobId));
        await tx.insert(auditLog).values({
          actorType: 'system',
          action: 'booking.revocation_confirmed',
          entityType: 'booking',
          entityId: bookingId,
          detail: { jobId, verifiedAt: now.toISOString() },
          at: now,
        });
      });
    },

    async retryRevocationJob(jobId, nextAttemptAt, errorCode, resetSteps = false) {
      const [updated] = await db
        .update(revocationJobs)
        .set({
          status: 'failed_retrying',
          nextAttemptAt,
          lockedAt: null,
          lastError: errorCode,
          ...(resetSteps ? { steps: [] } : {}),
        })
        .where(eq(revocationJobs.id, jobId))
        .returning({ id: revocationJobs.id });
      if (!updated) {
        throw new Error('Revocation job disappeared while recording retry');
      }
    },
  };
}

function toWorkerBooking(booking: typeof bookings.$inferSelect): WorkerBooking {
  return {
    id: booking.id,
    status: booking.status,
    checkInAt: booking.checkInAt,
    checkOutAt: booking.checkOutAt,
    deviceLimit: booking.deviceLimit,
    routerUsername: booking.routerUsername,
    wifiTokenEnc: booking.wifiTokenEnc,
    wifiTokenKeyId: booking.wifiTokenKeyId,
    routerProvisionedAt: booking.routerProvisionedAt,
  };
}

function parseSteps(value: unknown): RevocationJobStep[] {
  if (!Array.isArray(value)) {
    throw new Error('Revocation job steps must be an array');
  }
  return value.map((entry) => RevocationJobStepSchema.parse(entry));
}
