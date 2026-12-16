import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { bookings, callbackRequests, calls, rooms } from '../db/schema.js';
import { canGuestAccess } from '../stay-clock/index.js';

export type CallRecord = typeof calls.$inferSelect;
export type CallbackRecord = typeof callbackRequests.$inferSelect;

export interface CallContext {
  call: CallRecord;
  booking: typeof bookings.$inferSelect;
  roomNumber: string;
}

export type CallResult =
  | { ok: true; value: CallContext }
  | { ok: false; reason: 'not_found' | 'call_gone' | 'not_active' | 'busy' | 'not_owner' };

export type CallActor = { kind: 'guest'; bookingId: string } | { kind: 'staff'; staffId: string };

export type CallbackResult =
  | { ok: true; callback: CallbackRecord; roomNumber: string; created: boolean }
  | { ok: false; reason: 'not_active' };

export interface RealtimeRepository {
  listCalls(limit: number): Promise<
    Array<{
      call: CallRecord;
      roomNumber: string;
    }>
  >;
  createCall(bookingId: string, now: Date): Promise<CallResult>;
  acceptCall(callId: string, staffId: string, now: Date): Promise<CallResult>;
  rejectCall(callId: string, now: Date): Promise<CallResult>;
  cancelCall(callId: string, bookingId: string, now: Date): Promise<CallResult>;
  endCall(
    callId: string,
    actor: CallActor,
    now: Date,
    outcome?: 'answered' | 'failed',
  ): Promise<CallResult>;
  markConnected(callId: string, staffId: string, now: Date): Promise<CallResult>;
  expireCall(callId: string, now: Date): Promise<CallResult | null>;
  createCallback(bookingId: string, now: Date): Promise<CallbackResult>;
}

const OPEN_CALL_STATES = ['ringing', 'accepted', 'connected'] as const;
const ACTIVE_STAFF_CALL_STATES = ['accepted', 'connected'] as const;
const CALLBACK_DUPLICATE_WINDOW_MS = 10 * 60_000;

export function createDrizzleRealtimeRepository(db: AppDatabase): RealtimeRepository {
  return {
    async listCalls(limit) {
      return db
        .select({ call: calls, roomNumber: rooms.roomNumber })
        .from(calls)
        .innerJoin(rooms, eq(rooms.id, calls.roomId))
        .orderBy(desc(calls.startedAt))
        .limit(limit);
    },
    async createCall(bookingId, now) {
      return db.transaction(async (tx) => {
        const [bookingRow] = await tx
          .select({ booking: bookings, roomNumber: rooms.roomNumber })
          .from(bookings)
          .innerJoin(rooms, eq(rooms.id, bookings.roomId))
          .where(eq(bookings.id, bookingId))
          .limit(1)
          .for('update', { of: bookings });
        if (!bookingRow || !canGuestAccess(bookingRow.booking, now)) {
          return { ok: false, reason: 'not_active' } as const;
        }

        const [openCall] = await tx
          .select({ id: calls.id })
          .from(calls)
          .where(and(eq(calls.bookingId, bookingId), inArray(calls.state, OPEN_CALL_STATES)))
          .limit(1);
        if (openCall) {
          return { ok: false, reason: 'busy' } as const;
        }

        const [call] = await tx
          .insert(calls)
          .values({
            bookingId,
            roomId: bookingRow.booking.roomId,
            state: 'ringing',
            startedAt: now,
          })
          .returning();
        if (!call) {
          throw new Error('Call insert returned no row');
        }
        return {
          ok: true,
          value: { call, booking: bookingRow.booking, roomNumber: bookingRow.roomNumber },
        } as const;
      });
    },

    async acceptCall(callId, staffId, now) {
      return db.transaction(async (tx) => {
        const [initial] = await tx.select().from(calls).where(eq(calls.id, callId)).limit(1);
        if (!initial) {
          return { ok: false, reason: 'not_found' } as const;
        }
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, initial.bookingId))
          .limit(1)
          .for('update');
        if (!booking || !canGuestAccess(booking, now)) {
          return { ok: false, reason: 'not_active' } as const;
        }
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${staffId}))`);
        const [call] = await tx
          .select()
          .from(calls)
          .where(eq(calls.id, callId))
          .limit(1)
          .for('update');
        if (!call || call.state !== 'ringing') {
          return { ok: false, reason: 'call_gone' } as const;
        }

        const [otherCall] = await tx
          .select({ id: calls.id })
          .from(calls)
          .where(and(eq(calls.acceptedBy, staffId), inArray(calls.state, ACTIVE_STAFF_CALL_STATES)))
          .limit(1);
        if (otherCall) {
          return { ok: false, reason: 'busy' } as const;
        }

        const [accepted] = await tx
          .update(calls)
          .set({ state: 'accepted', acceptedBy: staffId, answeredAt: now })
          .where(eq(calls.id, call.id))
          .returning();
        if (!accepted) {
          throw new Error('Call disappeared during acceptance');
        }
        const [room] = await tx
          .select({ roomNumber: rooms.roomNumber })
          .from(rooms)
          .where(eq(rooms.id, booking.roomId))
          .limit(1);
        if (!room) {
          throw new Error('Call room was not found');
        }
        return {
          ok: true,
          value: { call: accepted, booking, roomNumber: room.roomNumber },
        } as const;
      });
    },

    async rejectCall(callId, now) {
      return finishRingingCall(db, callId, now, 'declined');
    },

    async cancelCall(callId, bookingId, now) {
      return db.transaction(async (tx) => {
        const [initial] = await tx.select().from(calls).where(eq(calls.id, callId)).limit(1);
        if (!initial) {
          return { ok: false, reason: 'not_found' } as const;
        }
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, initial.bookingId))
          .limit(1)
          .for('update');
        if (!booking || booking.id !== bookingId) {
          return { ok: false, reason: 'not_owner' } as const;
        }
        const [call] = await tx
          .select()
          .from(calls)
          .where(eq(calls.id, callId))
          .limit(1)
          .for('update');
        if (!call || call.state !== 'ringing') {
          return { ok: false, reason: 'call_gone' } as const;
        }
        return finishCallInTransaction(tx, call, booking, now, 'cancelled');
      });
    },

    async endCall(callId, actor, now, outcome = 'answered') {
      return db.transaction(async (tx) => {
        const [initial] = await tx.select().from(calls).where(eq(calls.id, callId)).limit(1);
        if (!initial) {
          return { ok: false, reason: 'not_found' } as const;
        }
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, initial.bookingId))
          .limit(1)
          .for('update');
        if (!booking) {
          return { ok: false, reason: 'not_found' } as const;
        }
        const [call] = await tx
          .select()
          .from(calls)
          .where(eq(calls.id, callId))
          .limit(1)
          .for('update');
        if (!call || !ACTIVE_STAFF_CALL_STATES.includes(call.state as 'accepted' | 'connected')) {
          return { ok: false, reason: 'call_gone' } as const;
        }
        const ownsCall =
          actor.kind === 'guest'
            ? actor.bookingId === booking.id
            : actor.staffId === call.acceptedBy;
        if (!ownsCall) {
          return { ok: false, reason: 'not_owner' } as const;
        }
        return finishCallInTransaction(tx, call, booking, now, outcome);
      });
    },

    async markConnected(callId, staffId, now) {
      return db.transaction(async (tx) => {
        const [initial] = await tx.select().from(calls).where(eq(calls.id, callId)).limit(1);
        if (!initial) {
          return { ok: false, reason: 'not_found' } as const;
        }
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, initial.bookingId))
          .limit(1)
          .for('update');
        if (!booking || !canGuestAccess(booking, now)) {
          return { ok: false, reason: 'not_active' } as const;
        }
        const [call] = await tx
          .select()
          .from(calls)
          .where(eq(calls.id, callId))
          .limit(1)
          .for('update');
        if (
          !call ||
          call.acceptedBy !== staffId ||
          (call.state !== 'accepted' && call.state !== 'connected')
        ) {
          return { ok: false, reason: 'call_gone' } as const;
        }
        if (call.state === 'connected') {
          const [room] = await tx
            .select({ roomNumber: rooms.roomNumber })
            .from(rooms)
            .where(eq(rooms.id, booking.roomId))
            .limit(1);
          if (!room) {
            throw new Error('Call room was not found');
          }
          return { ok: true, value: { call, booking, roomNumber: room.roomNumber } } as const;
        }
        const [connected] = await tx
          .update(calls)
          .set({ state: 'connected' })
          .where(eq(calls.id, call.id))
          .returning();
        const [room] = await tx
          .select({ roomNumber: rooms.roomNumber })
          .from(rooms)
          .where(eq(rooms.id, booking.roomId))
          .limit(1);
        if (!connected || !room) {
          throw new Error('Call could not be marked connected');
        }
        return {
          ok: true,
          value: { call: connected, booking, roomNumber: room.roomNumber },
        } as const;
      });
    },

    async expireCall(callId, now) {
      return db.transaction(async (tx) => {
        const [initial] = await tx.select().from(calls).where(eq(calls.id, callId)).limit(1);
        if (!initial) {
          return null;
        }
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, initial.bookingId))
          .limit(1)
          .for('update');
        if (!booking) {
          return null;
        }
        const [call] = await tx
          .select()
          .from(calls)
          .where(eq(calls.id, callId))
          .limit(1)
          .for('update');
        if (!call || call.state !== 'ringing') {
          return null;
        }
        const result = await finishCallInTransaction(tx, call, booking, now, 'missed');
        return result.ok ? result : null;
      });
    },

    async createCallback(bookingId, now) {
      return db.transaction(async (tx) => {
        const [bookingRow] = await tx
          .select({ booking: bookings, roomNumber: rooms.roomNumber })
          .from(bookings)
          .innerJoin(rooms, eq(rooms.id, bookings.roomId))
          .where(eq(bookings.id, bookingId))
          .limit(1)
          .for('update', { of: bookings });
        if (!bookingRow || !canGuestAccess(bookingRow.booking, now)) {
          return { ok: false, reason: 'not_active' } as const;
        }
        const [existing] = await tx
          .select()
          .from(callbackRequests)
          .where(
            and(
              eq(callbackRequests.bookingId, bookingId),
              gte(
                callbackRequests.createdAt,
                new Date(now.getTime() - CALLBACK_DUPLICATE_WINDOW_MS),
              ),
            ),
          )
          .limit(1);
        if (existing) {
          return {
            ok: true,
            callback: existing,
            roomNumber: bookingRow.roomNumber,
            created: false,
          } as const;
        }
        const [created] = await tx
          .insert(callbackRequests)
          .values({ bookingId, status: 'open', createdAt: now })
          .returning();
        if (!created) {
          throw new Error('Callback request insert returned no row');
        }
        return {
          ok: true,
          callback: created,
          roomNumber: bookingRow.roomNumber,
          created: true,
        } as const;
      });
    },
  };
}

async function finishRingingCall(
  db: AppDatabase,
  callId: string,
  now: Date,
  outcome: 'declined',
): Promise<CallResult> {
  return db.transaction(async (tx) => {
    const [initial] = await tx.select().from(calls).where(eq(calls.id, callId)).limit(1);
    if (!initial) {
      return { ok: false, reason: 'not_found' } as const;
    }
    const [booking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, initial.bookingId))
      .limit(1)
      .for('update');
    if (!booking) {
      return { ok: false, reason: 'not_found' } as const;
    }
    const [call] = await tx.select().from(calls).where(eq(calls.id, callId)).limit(1).for('update');
    if (!call || call.state !== 'ringing') {
      return { ok: false, reason: 'call_gone' } as const;
    }
    return finishCallInTransaction(tx, call, booking, now, outcome);
  });
}

async function finishCallInTransaction(
  tx: Parameters<Parameters<AppDatabase['transaction']>[0]>[0],
  call: CallRecord,
  booking: typeof bookings.$inferSelect,
  now: Date,
  outcome: 'declined' | 'cancelled' | 'missed' | 'answered' | 'failed',
): Promise<CallResult> {
  const [ended] = await tx
    .update(calls)
    .set({
      state: 'ended',
      outcome,
      endedAt: now,
      durationSeconds: call.answeredAt
        ? Math.max(0, Math.floor((now.getTime() - call.answeredAt.getTime()) / 1000))
        : null,
    })
    .where(eq(calls.id, call.id))
    .returning();
  const [room] = await tx
    .select({ roomNumber: rooms.roomNumber })
    .from(rooms)
    .where(eq(rooms.id, booking.roomId))
    .limit(1);
  if (!ended || !room) {
    throw new Error('Call could not be ended');
  }
  return { ok: true, value: { call: ended, booking, roomNumber: room.roomNumber } };
}
