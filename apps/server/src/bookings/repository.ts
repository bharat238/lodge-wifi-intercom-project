import { and, asc, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import {
  auditLog,
  bookings,
  calls,
  guestSessions,
  lodgeSettings,
  provisionJobs,
  revocationJobs,
  routerSessions,
  rooms,
} from '../db/schema.js';
import type { StaffRole } from '../auth/routes.js';

export type BookingRecord = typeof bookings.$inferSelect;
export type RoomRecord = typeof rooms.$inferSelect;
export type LodgeSettingsRecord = typeof lodgeSettings.$inferSelect;
export type RevocationJobRecord = typeof revocationJobs.$inferSelect;
export type BookingCallRecord = typeof calls.$inferSelect;
export type BookingGuestSessionRecord = typeof guestSessions.$inferSelect;

export type BookingFailure =
  | 'room_not_available'
  | 'settings_missing'
  | 'room_conflict'
  | 'not_found'
  | 'not_scheduled'
  | 'not_active'
  | 'invalid_window'
  | 'forbidden';

export type BookingResult<T> = { ok: true; value: T } | { ok: false; reason: BookingFailure };

export interface BookingCreationContext {
  room: RoomRecord;
  settings: LodgeSettingsRecord;
}

export interface RoomBoardRecord {
  room: RoomRecord;
  booking: BookingRecord | null;
  activeDevices: number;
}

export interface BookingDetailRecord {
  booking: BookingRecord;
  room: RoomRecord;
  guestDevices: Array<
    Pick<BookingGuestSessionRecord, 'id' | 'deviceLabel' | 'createdAt' | 'revokedAt'>
  >;
  calls: Array<
    Pick<
      BookingCallRecord,
      'id' | 'state' | 'outcome' | 'acceptedBy' | 'startedAt' | 'answeredAt' | 'endedAt'
    >
  >;
  revocationJob: RevocationJobRecord | null;
}

export interface ListRoomsOptions {
  active?: boolean;
  now: Date;
}

export interface CreateBookingCommand {
  roomId: string;
  guestName: string;
  guestPhone: string;
  checkInAt: Date;
  checkOutAt: Date;
  deviceLimit: number;
  routerUsername: string;
  wifiTokenEnc: Buffer;
  wifiTokenKeyId: number;
  activationCodeHash: Buffer;
  createdBy: string;
  ip: string;
  now: Date;
}

export interface ExtendBookingCommand {
  bookingId: string;
  newCheckOutAt: Date;
  reason: string;
  staffId: string;
  staffRole: StaffRole;
  ip: string;
  now: Date;
}

export interface BookingActionCommand {
  bookingId: string;
  staffId: string;
  ip: string;
  now: Date;
  reason?: string;
}

export interface BookingCheckoutResult {
  booking: BookingRecord;
  revocationJob: RevocationJobRecord;
}

export interface BookingRepository {
  listRooms(options: ListRoomsOptions): Promise<RoomBoardRecord[]>;
  getBookingDetail(bookingId: string): Promise<BookingDetailRecord | null>;
  getCreationContext(roomId: string): Promise<BookingResult<BookingCreationContext>>;
  createBooking(command: CreateBookingCommand): Promise<BookingResult<BookingRecord>>;
  extendBooking(command: ExtendBookingCommand): Promise<BookingResult<BookingRecord>>;
  checkInNow(command: BookingActionCommand): Promise<BookingResult<BookingRecord>>;
  cancelBooking(command: BookingActionCommand): Promise<BookingResult<BookingRecord>>;
  checkoutBooking(command: BookingActionCommand): Promise<BookingResult<BookingCheckoutResult>>;
}

const MAX_STAY_MS = 60 * 24 * 60 * 60 * 1000;
const RECEPTIONIST_EXTENSION_LIMIT_MS = 3 * 60 * 60 * 1000;

export function createDrizzleBookingRepository(db: AppDatabase): BookingRepository {
  return {
    async listRooms(options) {
      const roomRecords = await db
        .select()
        .from(rooms)
        .where(options.active === undefined ? undefined : eq(rooms.isActive, options.active))
        .orderBy(asc(rooms.floor), asc(rooms.roomNumber));
      const roomIds = roomRecords.map((room) => room.id);
      if (roomIds.length === 0) {
        return [];
      }

      const bookingRecords = await db
        .select({ booking: bookings, roomNumber: rooms.roomNumber })
        .from(bookings)
        .innerJoin(rooms, eq(rooms.id, bookings.roomId))
        .where(
          and(
            inArray(bookings.roomId, roomIds),
            inArray(bookings.status, ['scheduled', 'provisioning', 'active', 'revoking']),
            gt(bookings.checkOutAt, options.now),
          ),
        )
        .orderBy(asc(bookings.checkInAt));
      const bookingIds = bookingRecords.map(({ booking }) => booking.id);
      const deviceCounts =
        bookingIds.length === 0
          ? []
          : await db
              .select({
                bookingId: routerSessions.bookingId,
                activeDevices: sql<number>`count(*)::int`,
              })
              .from(routerSessions)
              .where(
                and(
                  inArray(routerSessions.bookingId, bookingIds),
                  eq(routerSessions.isActive, true),
                ),
              )
              .groupBy(routerSessions.bookingId);
      const activeDevicesByBooking = new Map(
        deviceCounts.map(({ bookingId, activeDevices }) => [bookingId, activeDevices]),
      );
      const bookingByRoom = new Map<string, { booking: BookingRecord; roomNumber: string }>();
      for (const record of bookingRecords) {
        if (!bookingByRoom.has(record.booking.roomId)) {
          bookingByRoom.set(record.booking.roomId, record);
        }
      }

      return roomRecords.map((room) => {
        const record = bookingByRoom.get(room.id);
        return {
          room,
          booking: record?.booking ?? null,
          activeDevices: record ? (activeDevicesByBooking.get(record.booking.id) ?? 0) : 0,
        };
      });
    },

    async getBookingDetail(bookingId) {
      const [row] = await db
        .select({ booking: bookings, room: rooms })
        .from(bookings)
        .innerJoin(rooms, eq(rooms.id, bookings.roomId))
        .where(eq(bookings.id, bookingId))
        .limit(1);
      if (!row) {
        return null;
      }

      const [guestDevices, callRecords, [revocationJob]] = await Promise.all([
        db
          .select({
            id: guestSessions.id,
            deviceLabel: guestSessions.deviceLabel,
            createdAt: guestSessions.createdAt,
            revokedAt: guestSessions.revokedAt,
          })
          .from(guestSessions)
          .where(eq(guestSessions.bookingId, bookingId))
          .orderBy(desc(guestSessions.createdAt)),
        db
          .select({
            id: calls.id,
            state: calls.state,
            outcome: calls.outcome,
            acceptedBy: calls.acceptedBy,
            startedAt: calls.startedAt,
            answeredAt: calls.answeredAt,
            endedAt: calls.endedAt,
          })
          .from(calls)
          .where(eq(calls.bookingId, bookingId))
          .orderBy(desc(calls.startedAt)),
        db
          .select({
            id: revocationJobs.id,
            bookingId: revocationJobs.bookingId,
            status: revocationJobs.status,
            attempts: revocationJobs.attempts,
            nextAttemptAt: revocationJobs.nextAttemptAt,
            lockedAt: revocationJobs.lockedAt,
            steps: revocationJobs.steps,
            lastError: revocationJobs.lastError,
            createdAt: revocationJobs.createdAt,
            doneAt: revocationJobs.doneAt,
          })
          .from(revocationJobs)
          .where(eq(revocationJobs.bookingId, bookingId))
          .limit(1),
      ]);

      return {
        booking: row.booking,
        room: row.room,
        guestDevices,
        calls: callRecords,
        revocationJob: revocationJob ?? null,
      };
    },

    async getCreationContext(roomId) {
      const [room] = await db
        .select()
        .from(rooms)
        .where(and(eq(rooms.id, roomId), eq(rooms.isActive, true)))
        .limit(1);
      if (!room) {
        return { ok: false, reason: 'room_not_available' };
      }

      const [settings] = await db
        .select()
        .from(lodgeSettings)
        .where(eq(lodgeSettings.id, 1))
        .limit(1);
      if (!settings) {
        return { ok: false, reason: 'settings_missing' };
      }
      return { ok: true, value: { room, settings } };
    },

    async createBooking(command) {
      try {
        return await db.transaction(async (tx) => {
          const [room] = await tx
            .select()
            .from(rooms)
            .where(and(eq(rooms.id, command.roomId), eq(rooms.isActive, true)))
            .limit(1);
          if (!room) {
            return { ok: false, reason: 'room_not_available' } as const;
          }

          const [booking] = await tx
            .insert(bookings)
            .values({
              roomId: room.id,
              guestName: command.guestName,
              guestPhoneE164: command.guestPhone,
              checkInAt: command.checkInAt,
              checkOutAt: command.checkOutAt,
              status: 'scheduled',
              deviceLimit: command.deviceLimit,
              routerUsername: command.routerUsername,
              wifiTokenEnc: command.wifiTokenEnc,
              wifiTokenKeyId: command.wifiTokenKeyId,
              activationCodeHash: command.activationCodeHash,
              activationExpiresAt: command.checkOutAt,
              createdBy: command.createdBy,
              updatedAt: command.now,
            })
            .returning();
          if (!booking) {
            throw new Error('Booking insert returned no row');
          }

          await tx.insert(provisionJobs).values({
            bookingId: booking.id,
            status: 'queued',
            nextAttemptAt:
              command.checkInAt.getTime() <= command.now.getTime()
                ? command.now
                : command.checkInAt,
          });
          await tx.insert(auditLog).values({
            actorType: 'staff',
            actorId: command.createdBy,
            action: 'booking.create',
            entityType: 'booking',
            entityId: booking.id,
            ip: command.ip,
            detail: {
              roomNumber: room.roomNumber,
              checkInAt: command.checkInAt.toISOString(),
              checkOutAt: command.checkOutAt.toISOString(),
              deviceLimit: command.deviceLimit,
            },
            at: command.now,
          });
          return { ok: true, value: booking } as const;
        });
      } catch (error) {
        if (isRoomConflict(error)) {
          return { ok: false, reason: 'room_conflict' };
        }
        throw error;
      }
    },

    async extendBooking(command) {
      try {
        return await db.transaction(async (tx) => {
          const [current] = await tx
            .select()
            .from(bookings)
            .where(eq(bookings.id, command.bookingId))
            .limit(1)
            .for('update');
          if (!current) {
            return { ok: false, reason: 'not_found' } as const;
          }
          if (
            current.status !== 'active' ||
            current.guestSessionsRevokedAt !== null ||
            current.checkOutAt.getTime() <= command.now.getTime()
          ) {
            return { ok: false, reason: 'not_active' } as const;
          }
          if (
            command.newCheckOutAt.getTime() <= command.now.getTime() ||
            command.newCheckOutAt.getTime() <= current.checkOutAt.getTime() ||
            command.newCheckOutAt.getTime() - current.checkInAt.getTime() > MAX_STAY_MS
          ) {
            return { ok: false, reason: 'invalid_window' } as const;
          }
          if (
            command.staffRole === 'receptionist' &&
            command.newCheckOutAt.getTime() - current.checkOutAt.getTime() >
              RECEPTIONIST_EXTENSION_LIMIT_MS
          ) {
            return { ok: false, reason: 'forbidden' } as const;
          }

          const [booking] = await tx
            .update(bookings)
            .set({
              checkOutAt: command.newCheckOutAt,
              activationExpiresAt: command.newCheckOutAt,
              updatedAt: command.now,
            })
            .where(eq(bookings.id, current.id))
            .returning();
          if (!booking) {
            throw new Error('Booking disappeared during extension');
          }
          await tx.insert(auditLog).values({
            actorType: 'staff',
            actorId: command.staffId,
            action: 'booking.extend',
            entityType: 'booking',
            entityId: booking.id,
            ip: command.ip,
            detail: {
              oldCheckOutAt: current.checkOutAt.toISOString(),
              newCheckOutAt: command.newCheckOutAt.toISOString(),
              reason: command.reason,
            },
            at: command.now,
          });
          const [provisionJob] = await tx
            .select()
            .from(provisionJobs)
            .where(eq(provisionJobs.bookingId, booking.id))
            .limit(1)
            .for('update');
          if (provisionJob?.status === 'running') {
            await tx
              .update(provisionJobs)
              .set({ nextAttemptAt: command.now, lastError: 'expiry_update_pending' })
              .where(eq(provisionJobs.id, provisionJob.id));
          } else if (provisionJob) {
            await tx
              .update(provisionJobs)
              .set({
                status: 'queued',
                attempts: 0,
                nextAttemptAt: command.now,
                lastError: null,
                lockedAt: null,
              })
              .where(eq(provisionJobs.id, provisionJob.id));
          } else {
            await tx.insert(provisionJobs).values({
              bookingId: booking.id,
              status: 'queued',
              attempts: 0,
              nextAttemptAt: command.now,
              lastError: null,
              lockedAt: null,
            });
          }
          return { ok: true, value: booking } as const;
        });
      } catch (error) {
        if (isRoomConflict(error)) {
          return { ok: false, reason: 'room_conflict' };
        }
        throw error;
      }
    },

    async checkInNow(command) {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, command.bookingId))
          .limit(1)
          .for('update');
        if (!current) {
          return { ok: false, reason: 'not_found' } as const;
        }
        if (current.status !== 'scheduled') {
          return { ok: false, reason: 'not_scheduled' } as const;
        }
        if (current.checkOutAt.getTime() <= command.now.getTime()) {
          return { ok: false, reason: 'invalid_window' } as const;
        }

        const [booking] = await tx
          .update(bookings)
          .set({ checkInAt: command.now, updatedAt: command.now })
          .where(eq(bookings.id, current.id))
          .returning();
        if (!booking) {
          throw new Error('Booking disappeared during check-in');
        }
        await tx
          .insert(provisionJobs)
          .values({
            bookingId: booking.id,
            status: 'queued',
            attempts: 0,
            nextAttemptAt: command.now,
            lastError: null,
            lockedAt: null,
          })
          .onConflictDoUpdate({
            target: provisionJobs.bookingId,
            set: {
              status: 'queued',
              attempts: 0,
              nextAttemptAt: command.now,
              lastError: null,
              lockedAt: null,
            },
          });
        await tx.insert(auditLog).values({
          actorType: 'staff',
          actorId: command.staffId,
          action: 'booking.checkin_now',
          entityType: 'booking',
          entityId: booking.id,
          ip: command.ip,
          detail: { checkInAt: command.now.toISOString() },
          at: command.now,
        });
        return { ok: true, value: booking } as const;
      });
    },

    async cancelBooking(command) {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, command.bookingId))
          .limit(1)
          .for('update');
        if (!current) {
          return { ok: false, reason: 'not_found' } as const;
        }
        if (
          current.status !== 'scheduled' ||
          current.checkInAt.getTime() <= command.now.getTime()
        ) {
          return { ok: false, reason: 'not_scheduled' } as const;
        }

        const [booking] = await tx
          .update(bookings)
          .set({ status: 'cancelled', cancelledAt: command.now, updatedAt: command.now })
          .where(eq(bookings.id, current.id))
          .returning();
        if (!booking) {
          throw new Error('Booking disappeared during cancellation');
        }
        await tx.delete(provisionJobs).where(eq(provisionJobs.bookingId, booking.id));
        await tx.insert(auditLog).values({
          actorType: 'staff',
          actorId: command.staffId,
          action: 'booking.cancel',
          entityType: 'booking',
          entityId: booking.id,
          ip: command.ip,
          detail: { reason: command.reason },
          at: command.now,
        });
        return { ok: true, value: booking } as const;
      });
    },

    async checkoutBooking(command) {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, command.bookingId))
          .limit(1)
          .for('update');
        if (!current) {
          return { ok: false, reason: 'not_found' } as const;
        }

        if (current.status === 'revoking' || current.status === 'closed') {
          const [existingJob] = await tx
            .select()
            .from(revocationJobs)
            .where(eq(revocationJobs.bookingId, current.id))
            .limit(1);
          if (!existingJob) {
            throw new Error('Revocation job is missing for a checked-out booking');
          }
          return { ok: true, value: { booking: current, revocationJob: existingJob } } as const;
        }
        if (current.status !== 'active' && current.status !== 'provisioning') {
          return { ok: false, reason: 'not_active' } as const;
        }

        await tx
          .update(guestSessions)
          .set({ revokedAt: command.now })
          .where(and(eq(guestSessions.bookingId, current.id), isNull(guestSessions.revokedAt)));
        await tx
          .update(calls)
          .set({
            state: 'ended',
            outcome: 'ended_at_checkout',
            endedAt: command.now,
          })
          .where(
            and(
              eq(calls.bookingId, current.id),
              inArray(calls.state, ['ringing', 'accepted', 'connected']),
            ),
          );
        await tx
          .update(provisionJobs)
          .set({ status: 'done', lockedAt: null, lastError: null })
          .where(eq(provisionJobs.bookingId, current.id));
        const [booking] = await tx
          .update(bookings)
          .set({
            status: 'revoking',
            guestSessionsRevokedAt: command.now,
            updatedAt: command.now,
          })
          .where(eq(bookings.id, current.id))
          .returning();
        if (!booking) {
          throw new Error('Booking disappeared during checkout');
        }

        await tx
          .insert(revocationJobs)
          .values({ bookingId: booking.id, status: 'queued', nextAttemptAt: command.now })
          .onConflictDoNothing({ target: revocationJobs.bookingId });
        const [revocationJob] = await tx
          .select()
          .from(revocationJobs)
          .where(eq(revocationJobs.bookingId, booking.id))
          .limit(1);
        if (!revocationJob) {
          throw new Error('Revocation job was not created');
        }
        await tx.insert(auditLog).values({
          actorType: 'staff',
          actorId: command.staffId,
          action: 'booking.checkout',
          entityType: 'booking',
          entityId: booking.id,
          ip: command.ip,
          detail: command.reason ? { reason: command.reason } : {},
          at: command.now,
        });
        return { ok: true, value: { booking, revocationJob } } as const;
      });
    },
  };
}

function isRoomConflict(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth += 1) {
    const record = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (
      record.code === '23P01' ||
      (record.code === '23505' && record.constraint === 'bookings_router_username_uidx')
    ) {
      return true;
    }
    current = record.cause;
  }
  return false;
}
