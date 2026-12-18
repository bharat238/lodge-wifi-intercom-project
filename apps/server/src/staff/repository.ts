import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import {
  auditLog,
  bookings,
  rooms,
  routerSessions,
  staffSessions,
  staffUsers,
} from '../db/schema.js';
import type { StaffUser } from '../auth/repository.js';

export type StaffRoleName = StaffUser['role'];

export interface CreateStaffInput {
  username: string;
  displayName: string;
  role: StaffRoleName;
  passwordHash: string;
  actorId: string;
  ip: string | null;
  now: Date;
}

export interface UpdateStaffInput {
  displayName?: string;
  role?: StaffRoleName;
  isActive?: boolean;
  passwordHash?: string;
  unlock: boolean;
  actorId: string;
  ip: string | null;
  now: Date;
}

export interface NetworkSessionRecord {
  id: string;
  bookingId: string;
  mac: string;
  ip: string;
  deviceLabel: string | null;
  bytesIn: bigint;
  bytesOut: bigint;
  isActive: boolean;
  firstSeenAt: Date;
  lastSeenAt: Date;
  guestName: string;
  roomNumber: string;
}

export interface StaffRepository {
  listStaff(): Promise<StaffUser[]>;
  findById(id: string): Promise<StaffUser | null>;
  findByUsername(username: string): Promise<StaffUser | null>;
  createStaff(input: CreateStaffInput): Promise<StaffUser>;
  updateStaff(id: string, input: UpdateStaffInput): Promise<StaffUser | null>;
  countActiveAdmins(): Promise<number>;
  revokeSessionsForStaff(staffId: string, now: Date): Promise<void>;
  listSessions(limit: number, offset: number): Promise<NetworkSessionRecord[]>;
}

export function createDrizzleStaffRepository(db: AppDatabase): StaffRepository {
  return {
    async listStaff() {
      return db.select().from(staffUsers).orderBy(staffUsers.username);
    },

    async findById(id) {
      const [staff] = await db.select().from(staffUsers).where(eq(staffUsers.id, id)).limit(1);
      return staff ?? null;
    },

    async findByUsername(username) {
      const [staff] = await db
        .select()
        .from(staffUsers)
        .where(eq(staffUsers.username, username))
        .limit(1);
      return staff ?? null;
    },

    async createStaff(input) {
      return db.transaction(async (tx) => {
        const [created] = await tx
          .insert(staffUsers)
          .values({
            username: input.username,
            displayName: input.displayName,
            role: input.role,
            passwordHash: input.passwordHash,
            isActive: true,
            mustChangePassword: true,
            createdAt: input.now,
            updatedAt: input.now,
          })
          .returning();
        if (!created) {
          throw new Error('Staff account was not created');
        }
        await tx.insert(auditLog).values({
          actorType: 'staff',
          actorId: input.actorId,
          action: 'staff.create',
          entityType: 'staff',
          entityId: created.id,
          ip: input.ip,
          detail: { username: created.username, role: created.role },
          at: input.now,
        });
        return created;
      });
    },

    async updateStaff(id, input) {
      const updates: Partial<StaffUser> = { updatedAt: input.now };
      if (input.displayName !== undefined) updates.displayName = input.displayName;
      if (input.role !== undefined) updates.role = input.role;
      if (input.isActive !== undefined) updates.isActive = input.isActive;
      if (input.passwordHash !== undefined) {
        updates.passwordHash = input.passwordHash;
        updates.mustChangePassword = true;
      }
      if (input.unlock) {
        updates.failedLoginCount = 0;
        updates.lockedUntil = null;
      }

      return db.transaction(async (tx) => {
        const [updated] = await tx
          .update(staffUsers)
          .set(updates)
          .where(eq(staffUsers.id, id))
          .returning();
        if (!updated) {
          return null;
        }
        await tx.insert(auditLog).values({
          actorType: 'staff',
          actorId: input.actorId,
          action: 'staff.update',
          entityType: 'staff',
          entityId: updated.id,
          ip: input.ip,
          detail: {
            username: updated.username,
            role: updated.role,
            isActive: updated.isActive,
            passwordReset: input.passwordHash !== undefined,
            unlocked: input.unlock,
          },
          at: input.now,
        });
        return updated;
      });
    },

    async countActiveAdmins() {
      const [row] = await db
        .select({ value: count() })
        .from(staffUsers)
        .where(and(eq(staffUsers.role, 'admin'), eq(staffUsers.isActive, true)));
      return Number(row?.value ?? 0);
    },

    async revokeSessionsForStaff(staffId, now) {
      await db
        .update(staffSessions)
        .set({ revokedAt: now })
        .where(and(eq(staffSessions.staffId, staffId), isNull(staffSessions.revokedAt)));
    },

    async listSessions(limit, offset) {
      return db
        .select({
          id: routerSessions.id,
          bookingId: routerSessions.bookingId,
          mac: routerSessions.mac,
          ip: routerSessions.ip,
          deviceLabel: routerSessions.deviceLabel,
          bytesIn: routerSessions.bytesIn,
          bytesOut: routerSessions.bytesOut,
          isActive: routerSessions.isActive,
          firstSeenAt: routerSessions.firstSeenAt,
          lastSeenAt: routerSessions.lastSeenAt,
          guestName: bookings.guestName,
          roomNumber: rooms.roomNumber,
        })
        .from(routerSessions)
        .innerJoin(bookings, eq(bookings.id, routerSessions.bookingId))
        .innerJoin(rooms, eq(rooms.id, bookings.roomId))
        .orderBy(desc(routerSessions.firstSeenAt))
        .limit(limit)
        .offset(offset);
    },
  };
}
