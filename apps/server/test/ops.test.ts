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
import { registerOpsRoutes } from '../src/ops/routes.js';
import type { CallbackRecord, JobRecord, OpsRepository } from '../src/ops/repository.js';

const nowStart = Date.UTC(2026, 11, 15, 6, 0, 0);
const appOrigin = 'https://lodge.lan';
const config = parseConfig({
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
});

const adminId = '3d7f2a90-11c4-4c1e-8f1e-9a0b1c2d3e4f';
const managerId = '8f6e5d4c-3b2a-1c0d-9e8f-7a6b5c4d3e2f';
const receptionistId = '5b2a1f3c-9d4e-4a6b-8c1d-2e3f4a5b6c7d';
const bookingId = '18a6c58e-a8da-4aeb-97ca-303725d5f31a';
const callbackId = '2b3c4d5e-6f70-4a1b-8c2d-3e4f5a6b7c8d';
const sessionId = 'f53eb695-054a-42dc-aee6-e37a7d4306c8';

function makeStaff(id: string, username: string, role: StaffUser['role']): StaffUser {
  const timestamp = new Date(nowStart);
  return {
    id,
    username,
    displayName: username === 'reception' ? 'Front Desk' : 'Duty Manager',
    role,
    passwordHash: 'hashed:correct-password',
    totpSecretEnc: null,
    totpEnabled: false,
    recoveryCodeHashes: [],
    isActive: true,
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    mustChangePassword: role === 'admin',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function roleId(role: StaffUser['role']): string {
  if (role === 'manager') return managerId;
  if (role === 'receptionist') return receptionistId;
  return adminId;
}

function makeJob(): JobRecord {
  return {
    id: '42',
    bookingId,
    kind: 'revocation',
    status: 'failed_retrying',
    attempts: 3,
    lastError: 'router_unreachable',
    nextAttemptAt: new Date(nowStart),
    doneAt: null,
    roomNumber: '101',
    guestName: 'Test Guest',
  };
}

function makeCallback(): CallbackRecord {
  return {
    id: callbackId,
    bookingId,
    callId: null,
    status: 'open',
    createdAt: new Date(nowStart),
    doneById: null,
    roomNumber: '101',
    guestName: 'Test Guest',
  };
}

function createFixture(role: StaffUser['role'] = 'admin') {
  const timestamp = nowStart;
  const self = makeStaff(roleId(role), 'reception', role);
  let session: AuthSession | null = null;
  let storedTokenHash: Buffer | null = null;
  const retried: string[] = [];
  const callbacks: CallbackRecord[] = [makeCallback()];

  const app = Fastify({ logger: false });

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

  const opsRepository: OpsRepository = {
    async listJobs() {
      return [makeJob()];
    },
    async retryJob(targetBookingId) {
      if (targetBookingId !== bookingId) {
        return null;
      }
      retried.push(targetBookingId);
      return { ...makeJob(), status: 'queued' };
    },
    async listCallbacks() {
      return callbacks.filter((entry) => entry.status === 'open');
    },
    async markCallbackDone(id, staffId) {
      const index = callbacks.findIndex((entry) => entry.id === id && entry.status === 'open');
      if (index === -1) {
        return null;
      }
      const current = callbacks[index];
      if (!current) {
        return null;
      }
      const next: CallbackRecord = {
        ...current,
        status: 'done',
        doneById: staffId,
      };
      callbacks[index] = next;
      return next;
    },
  };

  const staffGuards = registerAuthRoutes(app, {
    repository: authRepository,
    config,
    now: () => timestamp,
    hashPassword: async (password) => `hashed:${password}`,
    verifyPassword: async (password, passwordHash) => passwordHash === `hashed:${password}`,
  });
  registerOpsRoutes(app, {
    ...staffGuards,
    repository: opsRepository,
    now: () => timestamp,
  });

  return { app, getRetried: () => retried };
}

async function login(app: ReturnType<typeof Fastify>) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { origin: appOrigin },
    payload: { username: 'reception', password: 'correct-password' },
  });
  return {
    cookie: String(response.headers['set-cookie']).split(';')[0] ?? '',
    csrfToken: String(response.json().csrfToken),
  };
}

describe('jobs and callback routes', () => {
  const fixtures: Array<ReturnType<typeof createFixture>> = [];

  afterEach(async () => {
    await Promise.all(fixtures.splice(0).map(({ app }) => app.close()));
  });

  it('requires a staff session to list jobs', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({ method: 'GET', url: '/api/jobs' });
    expect(response.statusCode).toBe(401);
  });

  it('forbids receptionists from listing jobs', async () => {
    const fixture = createFixture('receptionist');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);
    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/jobs',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(403);
  });

  it('lists jobs for a manager', async () => {
    const fixture = createFixture('manager');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);
    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/jobs',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().jobs[0]).toMatchObject({
      kind: 'revocation',
      status: 'failed_retrying',
      attempts: 3,
      lastError: 'router_unreachable',
      roomNumber: '101',
      guestName: 'Test Guest',
    });
  });

  it('retries a stuck job and reports a missing booking', async () => {
    const fixture = createFixture('manager');
    fixtures.push(fixture);
    const { cookie, csrfToken } = await login(fixture.app);
    const headers = { cookie, origin: appOrigin, 'x-csrf-token': csrfToken };

    const retried = await fixture.app.inject({
      method: 'POST',
      url: `/api/health/router/retry/${bookingId}`,
      headers,
    });
    expect(retried.statusCode).toBe(200);
    expect(retried.json().job).toMatchObject({ status: 'queued', kind: 'revocation' });
    expect(fixture.getRetried()).toEqual([bookingId]);

    const missing = await fixture.app.inject({
      method: 'POST',
      url: '/api/health/router/retry/00000000-0000-4000-8000-000000000000',
      headers,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
  });

  it('lists open callbacks and marks one done', async () => {
    const fixture = createFixture('receptionist');
    fixtures.push(fixture);
    const { cookie, csrfToken } = await login(fixture.app);

    const listed = await fixture.app.inject({
      method: 'GET',
      url: '/api/callbacks',
      headers: { cookie },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().callbacks[0]).toMatchObject({
      id: callbackId,
      status: 'open',
      roomNumber: '101',
      guestName: 'Test Guest',
    });

    const mention = await fixture.app.inject({
      method: 'PATCH',
      url: `/api/callbacks/${callbackId}`,
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: { status: 'done' },
    });
    expect(mention.statusCode).toBe(200);
    expect(mention.json().callback.status).toBe('done');

    const missing = await fixture.app.inject({
      method: 'PATCH',
      url: `/api/callbacks/${callbackId}`,
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: { status: 'done' },
    });
    expect(missing.statusCode).toBe(404);
  });
});
