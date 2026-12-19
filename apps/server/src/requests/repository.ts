import { desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { bookings, guestRequests, rooms } from '../db/schema.js';

export type GuestRequestRecord = typeof guestRequests.$inferSelect;

export interface StaffRequestRecord {
  request: GuestRequestRecord;
  roomNumber: string;
  guestName: string;
}

export type RequestStatusUpdate = 'requested' | 'confirmed' | 'completed';

export interface RequestsRepository {
  list(limit: number): Promise<StaffRequestRecord[]>;
  updateStatus(input: {
    id: string;
    status: RequestStatusUpdate;
    staffId: string;
    now: Date;
  }): Promise<StaffRequestRecord | null>;
}

export function createDrizzleRequestsRepository(db: AppDatabase): RequestsRepository {
  const withJoins = () =>
    db
      .select({
        request: guestRequests,
        roomNumber: rooms.roomNumber,
        guestName: bookings.guestName,
      })
      .from(guestRequests)
      .innerJoin(rooms, eq(rooms.id, guestRequests.roomId))
      .innerJoin(bookings, eq(bookings.id, guestRequests.bookingId));

  return {
    async list(limit) {
      return withJoins().orderBy(desc(guestRequests.createdAt)).limit(limit);
    },

    async updateStatus({ id, status, staffId, now }) {
      const [updated] = await db
        .update(guestRequests)
        .set({ status, handledBy: staffId, updatedAt: now })
        .where(eq(guestRequests.id, id))
        .returning();
      if (!updated) {
        return null;
      }
      const [row] = await withJoins().where(eq(guestRequests.id, id)).limit(1);
      if (!row) {
        throw new Error('Guest request disappeared after update');
      }
      return row;
    },
  };
}
