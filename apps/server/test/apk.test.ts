import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';
import { registerAuthRoutes } from '../src/auth/routes.js';
import type {
  AuthRepository,
  AuthSession,
  NewStaffSession,
  StaffUser,
} from '../src/auth/repository.js';
import { registerApkRoutes } from '../src/apk/routes.js';
import type {
  ApkReleaseRecord,
  ApkRepository,
  CreateApkReleaseInput,
  CreateApkReleaseResult,
} from '../src/apk/repository.js';

const nowStart = Date.UTC(2026, 11, 17, 6, 0, 0);
const appOrigin = 'https://lodge.lan';
const config = parseConfig({
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
});

const adminId = '3d7f2a90-11c4-4c1e-8f1e-9a0b1c2d3e4f';
const receptionistId = '5b2a1f3c-9d4e-4a6b-8c1d-2e3f4a5b6c7d';
const sessionId = 'f53eb695-054a-42dc-aee6-e37a7d4306c8';
const apkBytes = Buffer.from('PK\u0003\u0004 fake apk payload for the unit test');

function makeStaff(id: string, username: string, role: StaffUser['role']): StaffUser {
  const timestamp = new Date(nowStart);
  return {
    id,
    username,
    displayName: username,
    role,
    passwordHash: 'hashed:correct-password',
    totpSecretEnc: null,
    totpEnabled: false,
    recoveryCodeHashes: [],
    isActive: true,
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    mustChangePassword: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function makeRepository(): ApkRepository {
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

async function createFixture(role: StaffUser['role'] = 'admin') {
  const storageDir = await mkdtemp(join(tmpdir(), 'lodgelink-apk-test-'));
  const timestamp = nowStart;
  const self = makeStaff(role === 'admin' ? adminId : receptionistId, 'desk', role);
  let session: AuthSession | null = null;
  let storedTokenHash: Buffer | null = null;

  const authRepository: AuthRepository = {
    async findStaffByUsername(username) {
      return username.toLowerCase() === self.username ? self : null;
    },
    async findStaffById() {
      return self;
    },
    async recordFailedLogin() {
      return 1;
    },
    async clearFailedLogins() {},
    async createSession(input: NewStaffSession) {
      storedTokenHash = input.tokenHash;
      session = {
        id: sessionId,
        staffId: input.staffId,
        createdAt: input.lastSeenAt,
        expiresAt: input.expiresAt,
        lastSeenAt: input.lastSeenAt,
        revokedAt: null,
        staff: self,
      };
      return session.id;
    },
    async findSession(tokenHash) {
      return storedTokenHash?.equals(tokenHash) && session?.revokedAt === null
        ? { ...session, staff: self }
        : null;
    },
    async touchSession() {},
    async revokeSession() {},
    async updatePassword() {},
    async saveTotpSecret() {},
    async setTotpEnabled() {},
    async createFirstAdmin() {},
  };

  const repository = makeRepository();
  const app = Fastify({ logger: false });
  const staffGuards = registerAuthRoutes(app, {
    repository: authRepository,
    config,
    now: () => timestamp,
    hashPassword: async (password) => `hashed:${password}`,
    verifyPassword: async (password, passwordHash) => passwordHash === `hashed:${password}`,
  });
  const caPath = join(storageDir, 'lodge-ca.crt');
  await writeFile(caPath, '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n');
  registerApkRoutes(app, {
    ...staffGuards,
    repository,
    storageDir,
    lodgeCaCertPath: caPath,
    now: () => timestamp,
  });

  return { app, repository, storageDir, caPath };
}

async function login(app: ReturnType<typeof Fastify>) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { origin: appOrigin },
    payload: { username: 'desk', password: 'correct-password' },
  });
  return {
    cookie: String(response.headers['set-cookie']).split(';')[0] ?? '',
    csrfToken: String(response.json().csrfToken),
  };
}

interface MultipartPart {
  name: string;
  value?: string;
  filename?: string;
  content?: Buffer;
}

function multipartPayload(parts: MultipartPart[]): { payload: Buffer; contentType: string } {
  const boundary = '----lodgelink-test-boundary';
  const chunks: Buffer[] = [];
  for (const part of parts) {
    if (part.content) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\ncontent-disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\ncontent-type: application/vnd.android.package-archive\r\n\r\n`,
        ),
      );
      chunks.push(part.content);
      chunks.push(Buffer.from('\r\n'));
    } else {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\ncontent-disposition: form-data; name="${part.name}"\r\n\r\n${part.value}\r\n`,
        ),
      );
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('APK release routes', () => {
  const cleanups: Array<{ app: ReturnType<typeof Fastify>; storageDir: string }> = [];

  afterEach(async () => {
    await Promise.all(
      cleanups.splice(0).map(async ({ app, storageDir }) => {
        await app.close();
        await rm(storageDir, { recursive: true, force: true });
      }),
    );
  });

  async function fixture(role: StaffUser['role'] = 'admin') {
    const created = await createFixture(role);
    cleanups.push({ app: created.app, storageDir: created.storageDir });
    return created;
  }

  it('requires an admin session to list releases', async () => {
    const { app } = await fixture();
    const anonymous = await app.inject({ method: 'GET', url: '/api/apk' });
    expect(anonymous.statusCode).toBe(401);

    const receptionist = await fixture('receptionist');
    const { cookie } = await login(receptionist.app);
    const forbidden = await receptionist.app.inject({
      method: 'GET',
      url: '/api/apk',
      headers: { cookie },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('uploads an APK, stores its hash and lists it', async () => {
    const { app, storageDir } = await fixture();
    const { cookie, csrfToken } = await login(app);
    const { payload, contentType } = multipartPayload([
      { name: 'versionName', value: '1.0.0' },
      { name: 'versionCode', value: '7' },
      { name: 'file', filename: 'lodgelink-7.apk', content: apkBytes },
    ]);

    const response = await app.inject({
      method: 'POST',
      url: '/api/apk',
      headers: {
        cookie,
        origin: appOrigin,
        'x-csrf-token': csrfToken,
        'content-type': contentType,
      },
      payload,
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.release).toMatchObject({
      versionName: '1.0.0',
      versionCode: 7,
      fileName: 'lodgelink-7.apk',
      sha256: createHash('sha256').update(apkBytes).digest('hex'),
      sizeBytes: apkBytes.length,
      isCurrent: false,
    });
    expect(await readFile(join(storageDir, 'lodgelink-7.apk'))).toEqual(apkBytes);

    const listed = await app.inject({ method: 'GET', url: '/api/apk', headers: { cookie } });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().releases).toHaveLength(1);
    expect(listed.json().releases[0].versionCode).toBe(7);
  });

  it('rejects a second upload with the same version code', async () => {
    const { app } = await fixture();
    const { cookie, csrfToken } = await login(app);
    const headers = { cookie, origin: appOrigin, 'x-csrf-token': csrfToken };
    const first = multipartPayload([
      { name: 'versionName', value: '1.0.0' },
      { name: 'versionCode', value: '7' },
      { name: 'file', filename: 'lodgelink-7.apk', content: apkBytes },
    ]);
    const upload = async (part: { payload: Buffer; contentType: string }) =>
      app.inject({
        method: 'POST',
        url: '/api/apk',
        headers: { ...headers, 'content-type': part.contentType },
        payload: part.payload,
      });

    expect((await upload(first)).statusCode).toBe(201);
    const duplicate = await upload(first);
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe('DUPLICATE_VERSION');
  });

  it('marks a release current and serves it with the recorded hash', async () => {
    const { app, storageDir } = await fixture();
    const { cookie, csrfToken } = await login(app);
    const headers = { cookie, origin: appOrigin, 'x-csrf-token': csrfToken };
    const upload1 = multipartPayload([
      { name: 'versionName', value: '1.0.0' },
      { name: 'versionCode', value: '7' },
      { name: 'file', filename: 'lodgelink-7.apk', content: apkBytes },
    ]);
    const upload = await app.inject({
      method: 'POST',
      url: '/api/apk',
      headers: { ...headers, 'content-type': upload1.contentType },
      payload: upload1.payload,
    });
    expect(upload.statusCode).toBe(201);
    const releaseId = upload.json().release.id as string;

    const noReleaseYet = await app.inject({ method: 'GET', url: '/api/download/latest.apk' });
    expect(noReleaseYet.statusCode).toBe(404);
    expect(noReleaseYet.json().error.code).toBe('NO_RELEASE');

    const madeCurrent = await app.inject({
      method: 'POST',
      url: `/api/apk/${releaseId}/make-current`,
      headers,
    });
    expect(madeCurrent.statusCode).toBe(200);
    expect(madeCurrent.json().release.isCurrent).toBe(true);

    const info = await app.inject({ method: 'GET', url: '/api/download/info' });
    expect(info.statusCode).toBe(200);
    expect(info.json()).toMatchObject({
      downloadUrl: '/api/download/latest.apk',
      caUrl: '/api/download/lodge-ca.crt',
    });
    expect(info.json().release.versionCode).toBe(7);
    expect(info.json().installSteps).toHaveLength(5);

    const download = await app.inject({ method: 'GET', url: '/api/download/latest.apk' });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('application/vnd.android.package-archive');
    expect(download.headers['cache-control']).toBe('no-cache');
    expect(download.headers['x-content-sha256']).toBe(
      createHash('sha256').update(apkBytes).digest('hex'),
    );
    expect(download.rawPayload).toEqual(apkBytes);

    const aliasInfo = await app.inject({ method: 'GET', url: '/download/info' });
    expect(aliasInfo.statusCode).toBe(200);
    expect(aliasInfo.json()).toMatchObject({
      downloadUrl: '/download/latest.apk',
      caUrl: '/download/lodge-ca.crt',
    });
    const aliasDownload = await app.inject({ method: 'GET', url: '/download/latest.apk' });
    expect(aliasDownload.statusCode).toBe(200);
    expect(aliasDownload.rawPayload).toEqual(apkBytes);

    await writeFile(join(storageDir, 'lodgelink-7.apk'), Buffer.from('tampered'));
    const tampered = await app.inject({ method: 'GET', url: '/api/download/latest.apk' });
    expect(tampered.statusCode).toBe(503);
  });

  it('publishes the lodge CA certificate and reports an empty download page without a release', async () => {
    const { app } = await fixture();
    const info = await app.inject({ method: 'GET', url: '/api/download/info' });
    expect(info.statusCode).toBe(200);
    expect(info.json().release).toBeNull();

    const ca = await app.inject({ method: 'GET', url: '/api/download/lodge-ca.crt' });
    expect(ca.statusCode).toBe(200);
    expect(ca.headers['content-type']).toBe('application/x-x509-ca-cert');
    expect(ca.body).toContain('BEGIN CERTIFICATE');
  });
});
