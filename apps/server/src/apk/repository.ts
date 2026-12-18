import { desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { apkReleases, auditLog } from '../db/schema.js';

export interface ApkReleaseRecord {
  id: string;
  versionName: string;
  versionCode: number;
  filePath: string;
  sha256: string;
  sizeBytes: number;
  isCurrent: boolean;
  uploadedBy: string;
  createdAt: Date;
}

export interface CreateApkReleaseInput {
  versionName: string;
  versionCode: number;
  filePath: string;
  sha256: string;
  sizeBytes: number;
  uploadedBy: string;
  now: Date;
}

export type CreateApkReleaseResult =
  { status: 'created'; release: ApkReleaseRecord } | { status: 'duplicate' };

export interface ApkRepository {
  listReleases(limit: number): Promise<ApkReleaseRecord[]>;
  getRelease(id: string): Promise<ApkReleaseRecord | null>;
  getCurrentRelease(): Promise<ApkReleaseRecord | null>;
  createRelease(input: CreateApkReleaseInput): Promise<CreateApkReleaseResult>;
  makeCurrent(id: string, actorId: string, now: Date): Promise<ApkReleaseRecord | null>;
}

interface ApkReleaseRow {
  id: string;
  versionName: string;
  versionCode: number;
  filePath: string;
  sha256: string;
  sizeBytes: bigint;
  isCurrent: boolean;
  uploadedBy: string;
  createdAt: Date;
}

function toRecord(row: ApkReleaseRow): ApkReleaseRecord {
  return {
    id: row.id,
    versionName: row.versionName,
    versionCode: row.versionCode,
    filePath: row.filePath,
    sha256: row.sha256,
    sizeBytes: Number(row.sizeBytes),
    isCurrent: row.isCurrent,
    uploadedBy: row.uploadedBy,
    createdAt: row.createdAt,
  };
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  return record.code === '23505' || record.cause?.code === '23505';
}

export function createDrizzleApkRepository(db: AppDatabase): ApkRepository {
  return {
    async listReleases(limit) {
      const rows = await db
        .select()
        .from(apkReleases)
        .orderBy(desc(apkReleases.versionCode))
        .limit(limit);
      return rows.map(toRecord);
    },

    async getRelease(id) {
      const [row] = await db.select().from(apkReleases).where(eq(apkReleases.id, id)).limit(1);
      return row ? toRecord(row) : null;
    },

    async getCurrentRelease() {
      const [row] = await db
        .select()
        .from(apkReleases)
        .where(eq(apkReleases.isCurrent, true))
        .limit(1);
      return row ? toRecord(row) : null;
    },

    async createRelease(input) {
      const existing = await db
        .select({ id: apkReleases.id })
        .from(apkReleases)
        .where(eq(apkReleases.versionCode, input.versionCode))
        .limit(1);
      if (existing.length > 0) {
        return { status: 'duplicate' };
      }

      try {
        const [row] = await db
          .insert(apkReleases)
          .values({
            versionName: input.versionName,
            versionCode: input.versionCode,
            filePath: input.filePath,
            sha256: input.sha256,
            sizeBytes: BigInt(input.sizeBytes),
            isCurrent: false,
            uploadedBy: input.uploadedBy,
            createdAt: input.now,
          })
          .returning();
        if (!row) {
          throw new Error('APK release insert returned no row');
        }
        await db.insert(auditLog).values({
          actorType: 'staff',
          actorId: input.uploadedBy,
          action: 'apk.upload',
          entityType: 'apk_release',
          entityId: row.id,
          detail: {
            versionName: input.versionName,
            versionCode: input.versionCode,
            sha256: input.sha256,
            sizeBytes: input.sizeBytes,
          },
          at: input.now,
        });
        return { status: 'created', release: toRecord(row) };
      } catch (error) {
        if (isUniqueViolation(error)) {
          return { status: 'duplicate' };
        }
        throw error;
      }
    },

    async makeCurrent(id, actorId, now) {
      return db.transaction(async (tx) => {
        const [target] = await tx.select().from(apkReleases).where(eq(apkReleases.id, id)).limit(1);
        if (!target) {
          return null;
        }

        await tx
          .update(apkReleases)
          .set({ isCurrent: false })
          .where(eq(apkReleases.isCurrent, true));
        const [updated] = await tx
          .update(apkReleases)
          .set({ isCurrent: true })
          .where(eq(apkReleases.id, id))
          .returning();
        if (!updated) {
          throw new Error('APK release disappeared while marking it current');
        }

        await tx.insert(auditLog).values({
          actorType: 'staff',
          actorId,
          action: 'apk.make_current',
          entityType: 'apk_release',
          entityId: id,
          detail: { versionName: updated.versionName, versionCode: updated.versionCode },
          at: now,
        });
        return toRecord(updated);
      });
    },
  };
}
