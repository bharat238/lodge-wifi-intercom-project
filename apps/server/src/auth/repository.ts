import { and, eq, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { staffSessions, staffUsers } from '../db/schema.js';

export type StaffUser = typeof staffUsers.$inferSelect;

export interface AuthSession {
  id: string;
  staffId: string;
  createdAt: Date;
  expiresAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
  staff: StaffUser;
}

export interface NewStaffSession {
  staffId: string;
  tokenHash: Buffer;
  expiresAt: Date;
  lastSeenAt: Date;
  ip: string;
  userAgent?: string;
}

export interface FirstAdminInput {
  username: string;
  displayName: string;
  passwordHash: string;
  totpSecretEnc: Buffer;
}

export interface AuthRepository {
  findStaffByUsername(username: string): Promise<StaffUser | null>;
  findStaffById(staffId: string): Promise<StaffUser | null>;
  recordFailedLogin(staffId: string, now: Date, lockUntil: Date): Promise<number>;
  clearFailedLogins(staffId: string, now: Date): Promise<void>;
  createSession(session: NewStaffSession): Promise<string>;
  findSession(tokenHash: Buffer): Promise<AuthSession | null>;
  touchSession(sessionId: string, now: Date): Promise<void>;
  revokeSession(sessionId: string, now: Date): Promise<void>;
  updatePassword(staffId: string, passwordHash: string, now: Date): Promise<void>;
  saveTotpSecret(staffId: string, secretEnc: Buffer, enabled: boolean, now: Date): Promise<void>;
  setTotpEnabled(staffId: string, enabled: boolean, now: Date): Promise<void>;
  createFirstAdmin(admin: FirstAdminInput): Promise<void>;
}

export function createDrizzleAuthRepository(db: AppDatabase): AuthRepository {
  return {
    async findStaffByUsername(username) {
      const [staff] = await db
        .select()
        .from(staffUsers)
        .where(sql`lower(${staffUsers.username}) = lower(${username})`)
        .limit(1);
      return staff ?? null;
    },

    async findStaffById(staffId) {
      const [staff] = await db.select().from(staffUsers).where(eq(staffUsers.id, staffId)).limit(1);
      return staff ?? null;
    },

    async recordFailedLogin(staffId, now, lockUntil) {
      const [result] = await db
        .update(staffUsers)
        .set({
          failedLoginCount: sql`${staffUsers.failedLoginCount} + 1`,
          lockedUntil: sql`case when ${staffUsers.failedLoginCount} + 1 >= 5 then ${lockUntil} else ${staffUsers.lockedUntil} end`,
          updatedAt: now,
        })
        .where(eq(staffUsers.id, staffId))
        .returning({ failedLoginCount: staffUsers.failedLoginCount });

      if (!result) {
        throw new Error('Staff account disappeared during login');
      }
      return result.failedLoginCount;
    },

    async clearFailedLogins(staffId, now) {
      await db
        .update(staffUsers)
        .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: now, updatedAt: now })
        .where(eq(staffUsers.id, staffId));
    },

    async createSession(session) {
      const [created] = await db
        .insert(staffSessions)
        .values({
          staffId: session.staffId,
          tokenHash: session.tokenHash,
          expiresAt: session.expiresAt,
          lastSeenAt: session.lastSeenAt,
          ip: session.ip,
          userAgent: session.userAgent ?? null,
        })
        .returning({ id: staffSessions.id });

      if (!created) {
        throw new Error('Staff session was not created');
      }
      return created.id;
    },

    async findSession(tokenHash) {
      const [row] = await db
        .select({
          session: staffSessions,
          staff: staffUsers,
        })
        .from(staffSessions)
        .innerJoin(staffUsers, eq(staffSessions.staffId, staffUsers.id))
        .where(
          and(
            eq(staffSessions.tokenHash, tokenHash),
            isNull(staffSessions.revokedAt),
            eq(staffUsers.isActive, true),
          ),
        )
        .limit(1);

      if (!row) {
        return null;
      }

      return {
        id: row.session.id,
        staffId: row.session.staffId,
        createdAt: row.session.createdAt,
        expiresAt: row.session.expiresAt,
        lastSeenAt: row.session.lastSeenAt,
        revokedAt: row.session.revokedAt,
        staff: row.staff,
      };
    },

    async touchSession(sessionId, now) {
      await db
        .update(staffSessions)
        .set({ lastSeenAt: now })
        .where(eq(staffSessions.id, sessionId));
    },

    async revokeSession(sessionId, now) {
      await db
        .update(staffSessions)
        .set({ revokedAt: now })
        .where(and(eq(staffSessions.id, sessionId), isNull(staffSessions.revokedAt)));
    },

    async updatePassword(staffId, passwordHash, now) {
      await db
        .update(staffUsers)
        .set({ passwordHash, mustChangePassword: false, updatedAt: now })
        .where(eq(staffUsers.id, staffId));
    },

    async saveTotpSecret(staffId, secretEnc, enabled, now) {
      await db
        .update(staffUsers)
        .set({ totpSecretEnc: secretEnc, totpEnabled: enabled, updatedAt: now })
        .where(eq(staffUsers.id, staffId));
    },

    async setTotpEnabled(staffId, enabled, now) {
      const updates = enabled
        ? { totpEnabled: true, updatedAt: now }
        : { totpEnabled: false, totpSecretEnc: null, updatedAt: now };
      await db.update(staffUsers).set(updates).where(eq(staffUsers.id, staffId));
    },

    async createFirstAdmin(admin) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(1279875145, 1096111176)`);
        const [existing] = await tx.select({ id: staffUsers.id }).from(staffUsers).limit(1);
        if (existing) {
          throw new Error('Staff accounts already exist; the first admin can only be created once');
        }

        await tx.insert(staffUsers).values({
          username: admin.username,
          displayName: admin.displayName,
          role: 'admin',
          passwordHash: admin.passwordHash,
          totpSecretEnc: admin.totpSecretEnc,
          totpEnabled: true,
          mustChangePassword: true,
        });
      });
    },
  };
}
