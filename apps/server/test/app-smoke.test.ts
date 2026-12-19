import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type {
  ApkReleaseRecord,
  ApkRepository,
  CreateApkReleaseInput,
  CreateApkReleaseResult,
} from '../src/apk/repository.js';
import type { AuthRepository } from '../src/auth/repository.js';
import { parseConfig } from '../src/config.js';

const config = parseConfig({
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
});

/** buildApp needs an auth repository before it registers the APK routes; this test never logs in. */
function makeAuthRepository(): AuthRepository {
  return {
    async findStaffByUsername() {
      return null;
    },
    async findStaffById() {
      return null;
    },
    async recordFailedLogin() {
      return 1;
    },
    async clearFailedLogins() {},
    async createSession() {
      return randomUUID();
    },
    async findSession() {
      return null;
    },
    async touchSession() {},
    async revokeSession() {},
    async updatePassword() {},
    async saveTotpSecret() {},
    async setTotpEnabled() {},
    async createFirstAdmin() {},
  };
}

function makeApkRepository(): ApkRepository {
  const releases: ApkReleaseRecord[] = [];
  return {
    async listReleases(limit) {
      return [...releases].sort((a, b) => b.versionCode - a.versionCode).slice(0, limit);
    },
    async getRelease(id) {
      return releases.find((release) => release.id === id) ?? null;
    },
    async getCurrentRelease() {
      return releases.find((release) => release.isCurrent) ?? null;
    },
    async createRelease(input: CreateApkReleaseInput): Promise<CreateApkReleaseResult> {
      if (releases.some((release) => release.versionCode === input.versionCode)) {
        return { status: 'duplicate' };
      }
      const release: ApkReleaseRecord = {
        id: randomUUID(),
        versionName: input.versionName,
        versionCode: input.versionCode,
        filePath: input.filePath,
        sha256: input.sha256,
        sizeBytes: input.sizeBytes,
        isCurrent: false,
        uploadedBy: input.uploadedBy,
        createdAt: input.now,
      };
      releases.push(release);
      return { status: 'created', release };
    },
    async makeCurrent(id) {
      const target = releases.find((release) => release.id === id);
      if (!target) {
        return null;
      }
      for (const release of releases) {
        release.isCurrent = release.id === id;
      }
      return target;
    },
  } satisfies ApkRepository;
}

describe('server smoke test', () => {
  const cleanups: Array<{ close: () => Promise<void>; storageDir: string }> = [];

  afterEach(async () => {
    await Promise.all(
      cleanups.splice(0).map(async ({ close, storageDir }) => {
        await close();
        await rm(storageDir, { recursive: true, force: true });
      }),
    );
  });

  it('registers the APK and download routes on the assembled app', async () => {
    const storageDir = await mkdtemp(join(tmpdir(), 'lodgelink-smoke-'));
    const caPath = join(storageDir, 'lodge-ca.crt');
    await writeFile(caPath, '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n');

    const app = buildApp({
      auth: { config, repository: makeAuthRepository() },
      apk: { repository: makeApkRepository(), storageDir, lodgeCaCertPath: caPath },
    });
    cleanups.push({ close: () => app.close(), storageDir });
    await app.ready();

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);

    expect((await app.inject({ method: 'GET', url: '/api/apk' })).statusCode).toBe(401);

    const guestPage = await app.inject({ method: 'GET', url: '/download/info' });
    expect(guestPage.statusCode).toBe(200);
    expect(guestPage.json()).toMatchObject({
      release: null,
      downloadUrl: '/download/latest.apk',
      caUrl: '/download/lodge-ca.crt',
    });

    const dashboardInfo = await app.inject({ method: 'GET', url: '/api/download/info' });
    expect(dashboardInfo.statusCode).toBe(200);
    expect(dashboardInfo.json().downloadUrl).toBe('/api/download/latest.apk');

    expect((await app.inject({ method: 'GET', url: '/download/latest.apk' })).statusCode).toBe(404);

    const ca = await app.inject({ method: 'GET', url: '/download/lodge-ca.crt' });
    expect(ca.statusCode).toBe(200);
    expect(ca.body).toContain('BEGIN CERTIFICATE');
  });
});
