import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { bookings, guestRequests, guestSessions, lodgeSettings, rooms } from '../db/schema.js';
import { safeEqual } from '../security/crypto.js';
import { canGuestAccess, guestDenial } from '../stay-clock/index.js';

export type GuestBooking = typeof bookings.$inferSelect;
export type GuestLodgeSettings = typeof lodgeSettings.$inferSelect;
export type GuestRequestRecord = typeof guestRequests.$inferSelect;

export interface GuestSessionContext {
  id: string;
  bookingId: string;
  tokenHash: Buffer;
  deviceIdHash: Buffer;
  deviceLabel: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
  booking: GuestBooking;
  roomNumber: string;
}

export interface GuestActivationCommand {
  activationCodeHash: Buffer;
  deviceIdHash: Buffer;
  tokenHash: Buffer;
  deviceLabel: string | null;
  now: Date;
}

export type GuestActivationResult =
  | { ok: true; booking: GuestBooking; roomNumber: string }
  | {
      ok: false;
      reason: 'invalid_code' | 'not_yet_checked_in' | 'stay_ended' | 'code_already_used';
      checkInAt?: Date;
    };

export interface GuestRequestCommand {
  bookingId: string;
  type: 'water_bottle' | 'fresh_towels' | 'room_cleaning' | 'late_checkout';
  note?: string;
  now: Date;
}

export type GuestRequestResult =
  | { ok: true; request: GuestRequestRecord }
  | { ok: false; reason: 'not_yet_checked_in' | 'stay_ended' | 'too_many' };

export interface GuestRepository {
  getLodgeSettings(): Promise<GuestLodgeSettings | null>;
  activate(command: GuestActivationCommand): Promise<GuestActivationResult>;
  findSession(tokenHash: Buffer): Promise<GuestSessionContext | null>;
  touchSession(sessionId: string, now: Date): Promise<void>;
  revokeSession(sessionId: string, now: Date): Promise<void>;
  listRequests(bookingId: string): Promise<GuestRequestRecord[]>;
  createRequest(command: GuestRequestCommand): Promise<GuestRequestResult>;
}

export function createDrizzleGuestRepository(db: AppDatabase): GuestRepository {
  return {
    async getLodgeSettings() {
      const [settings] = await db
        .select()
        .from(lodgeSettings)
        .where(eq(lodgeSettings.id, 1))
        .limit(1);
      return settings ?? null;
    },

    async activate(command) {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select({ booking: bookings, roomNumber: rooms.roomNumber })
          .from(bookings)
          .innerJoin(rooms, eq(rooms.id, bookings.roomId))
          .where(eq(bookings.activationCodeHash, command.activationCodeHash))
          .limit(1)
          .for('update', { of: bookings });

        if (!row || !safeHashEquals(row.booking.activationCodeHash, command.activationCodeHash)) {
          return { ok: false, reason: 'invalid_code' } as const;
        }

        if (!canGuestAccess(row.booking, command.now)) {
          const denial = guestDenial(row.booking, command.now);
          if (denial === 'NOT_YET_CHECKED_IN') {
            return {
              ok: false,
              reason: 'not_yet_checked_in',
              checkInAt: row.booking.checkInAt,
            } as const;
          }
          return { ok: false, reason: 'stay_ended' } as const;
        }

        const existingDeviceSessions = await tx
          .select({ id: guestSessions.id })
          .from(guestSessions)
          .where(
            and(
              eq(guestSessions.bookingId, row.booking.id),
              eq(guestSessions.deviceIdHash, command.deviceIdHash),
              isNull(guestSessions.revokedAt),
            ),
          );
        const existingDeviceIds = existingDeviceSessions.map((session) => session.id);
        const activeSessions = await tx
          .select({ id: guestSessions.id })
          .from(guestSessions)
          .where(and(eq(guestSessions.bookingId, row.booking.id), isNull(guestSessions.revokedAt)));
        if (activeSessions.length - existingDeviceIds.length >= row.booking.deviceLimit) {
          return { ok: false, reason: 'code_already_used' } as const;
        }

        if (existingDeviceIds.length > 0) {
          await tx
            .update(guestSessions)
            .set({ revokedAt: command.now })
            .where(inArray(guestSessions.id, existingDeviceIds));
        }

        await tx.insert(guestSessions).values({
          bookingId: row.booking.id,
          tokenHash: command.tokenHash,
          deviceIdHash: command.deviceIdHash,
          deviceLabel: command.deviceLabel,
          createdAt: command.now,
          lastSeenAt: command.now,
        });
        await tx
          .update(bookings)
          .set({
            activationCodeUsedCount: sql`${bookings.activationCodeUsedCount} + 1`,
            updatedAt: command.now,
          })
          .where(eq(bookings.id, row.booking.id));

        return { ok: true, booking: row.booking, roomNumber: row.roomNumber } as const;
      });
    },

    async findSession(tokenHash) {
      const [row] = await db
        .select({ session: guestSessions, booking: bookings, roomNumber: rooms.roomNumber })
        .from(guestSessions)
        .innerJoin(bookings, eq(bookings.id, guestSessions.bookingId))
        .innerJoin(rooms, eq(rooms.id, bookings.roomId))
        .where(eq(guestSessions.tokenHash, tokenHash))
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        id: row.session.id,
        bookingId: row.session.bookingId,
        tokenHash: row.session.tokenHash,
        deviceIdHash: row.session.deviceIdHash,
        deviceLabel: row.session.deviceLabel,
        createdAt: row.session.createdAt,
        lastSeenAt: row.session.lastSeenAt,
        revokedAt: row.session.revokedAt,
        booking: row.booking,
        roomNumber: row.roomNumber,
      };
    },

    async touchSession(sessionId, now) {
      await db
        .update(guestSessions)
        .set({ lastSeenAt: now })
        .where(and(eq(guestSessions.id, sessionId), isNull(guestSessions.revokedAt)));
    },

    async revokeSession(sessionId, now) {
      await db
        .update(guestSessions)
        .set({ revokedAt: now })
        .where(and(eq(guestSessions.id, sessionId), isNull(guestSessions.revokedAt)));
    },

    async listRequests(bookingId) {
      return db
        .select()
        .from(guestRequests)
        .where(eq(guestRequests.bookingId, bookingId))
        .orderBy(sql`${guestRequests.createdAt} desc`);
    },

    async createRequest(command) {
      return db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, command.bookingId))
          .limit(1)
          .for('update');

        if (!booking || !canGuestAccess(booking, command.now)) {
          const denial = booking ? guestDenial(booking, command.now) : 'STAY_ENDED';
          if (denial === 'NOT_YET_CHECKED_IN') {
            return { ok: false, reason: 'not_yet_checked_in' } as const;
          }
          return { ok: false, reason: 'stay_ended' } as const;
        }

        const openRequests = await tx
          .select({ id: guestRequests.id })
          .from(guestRequests)
          .where(
            and(
              eq(guestRequests.bookingId, booking.id),
              eq(guestRequests.type, command.type),
              inArray(guestRequests.status, ['requested', 'confirmed']),
            ),
          );
        if (openRequests.length >= 3) {
          return { ok: false, reason: 'too_many' } as const;
        }

        const [created] = await tx
          .insert(guestRequests)
          .values({
            bookingId: booking.id,
            roomId: booking.roomId,
            type: command.type,
            note: command.note ?? null,
            status: 'requested',
            createdAt: command.now,
            updatedAt: command.now,
          })
          .returning();
        if (!created) {
          throw new Error('Guest request insert returned no row');
        }
        return { ok: true, request: created } as const;
      });
    },
  };
}

function safeHashEquals(stored: Buffer, supplied: Buffer): boolean {
  return safeEqual(stored, supplied);
}
