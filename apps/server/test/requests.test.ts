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
import { registerRequestRoutes } from '../src/requests/routes.js';
import type { RequestsRepository, StaffRequestRecord } from '../src/requests/repository.js';

const nowStart = Date.UTC(2026, 11, 14, 12, 0, 0);
const appOrigin = 'https://lodge.lan';
const config = parseConfig({
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
});

const bookingId = '18a6c58e-a8da-4aeb-97ca-303725d5f31a';
const requestId = '2b9e8f14-6c1a-4f0e-9c2c-7a1d2f3b4c5d';

function makeStaff(role: StaffUser['role']): StaffUser {
  const timestamp = new Date(nowStart);
  return {
    id: '3d7f2a90-11c4-4c1e-8f1e-9a0b1c2d3e4f',
    username: 'reception',
    displayName: 'Front Desk',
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

function makeRequest(status: StaffRequestRecord['request']['status']): StaffRequestRecord {
  const timestamp = new Date(nowStart);
  return {
    roomNumber: '101',
    guestName: 'Test Guest',
    request: {
      id: requestId,
      bookingId,
      roomId: '4c1e8f1e-9a0b-1c2d-3e4f-18a6c58ea8da',
      type: 'water_bottle',
      note: 'Extra bottles please',
      status,
      handledBy: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  };
}

function createFixture(role: StaffUser['role'] = 'receptionist') {
  const timestamp = nowStart;
  const staff = makeStaff(role);
  let session: AuthSession | null = null;
  let storedTokenHash: Buffer | null = null;
  let records: StaffRequestRecord[] = [makeRequest('requested')];
  let updatedEvents = 0;

  const app = Fastify({ logger: false });

  const authRepository: AuthRepository = {
    async findStaffByUsername(username) {
      return username.toLowerCase() === staff.username ? staff : null;
    },
    async findStaffById(id) {
      return id === staff.id ? staff : null;
    },
    async recordFailedLogin() {
      return 1;
    },
    async clearFailedLogins() {},
    async createSession(input: NewStaffSession) {
      storedTokenHash = input.tokenHash;
      session = {
        id: 'f53eb695-054a-42dc-aee6-e37a7d4306c8',
        staffId: input.staffId,
        createdAt: input.lastSeenAt,
        expiresAt: input.expiresAt,
        lastSeenAt: input.lastSeenAt,
        revokedAt: null,
        staff,
      };
      return session.id;
    },
    async findSession(tokenHash) {
      return storedTokenHash?.equals(tokenHash) && session?.revokedAt === null
        ? { ...session, staff }
        : null;
    },
    async touchSession() {},
    async revokeSession() {},
    async updatePassword() {},
    async saveTotpSecret() {},
    async setTotpEnabled() {},
    async createFirstAdmin() {},
  };

  const requestsRepository: RequestsRepository = {
    async list() {
      return records;
    },
    async updateStatus({ id, status, staffId, now }) {
      const record = records.find((entry) => entry.request.id === id);
      if (!record) {
        return null;
      }
      record.request.status = status;
      record.request.handledBy = staffId;
      record.request.updatedAt = now;
      return record;
    },
  };

  const staffGuards = registerAuthRoutes(app, {
    repository: authRepository,
    config,
    now: () => timestamp,
    hashPassword: async (password) => `hashed:${password}`,
    verifyPassword: async (password, passwordHash) => passwordHash === `hashed:${password}`,
  });
  registerRequestRoutes(app, {
    ...staffGuards,
    repository: requestsRepository,
    now: () => timestamp,
    realtime: {
      notifyRequestUpdated() {
        updatedEvents += 1;
      },
    },
  });

  return {
    app,
    getUpdatedEvents: () => updatedEvents,
    setRecords(next: StaffRequestRecord[]) {
      records = next;
    },
  };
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

describe('staff guest request routes', () => {
  const fixtures: Array<ReturnType<typeof createFixture>> = [];

  afterEach(async () => {
    await Promise.all(fixtures.splice(0).map(({ app }) => app.close()));
  });

  it('lists guest requests in the donor dashboard shape', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/requests',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().requests[0]).toMatchObject({
      id: requestId,
      bookingId,
      roomNumber: '101',
      guestName: 'Test Guest',
      requestType: 'WATER_BOTTLE',
      status: 'PENDING',
    });
  });

  it('requires a staff session to list requests', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({ method: 'GET', url: '/api/requests' });
    expect(response.statusCode).toBe(401);
  });

  it('updates a request status and emits request:updated', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const { cookie, csrfToken } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'PATCH',
      url: `/api/requests/${requestId}`,
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: { status: 'COMPLETED' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().request.status).toBe('COMPLETED');
    expect(fixture.getUpdatedEvents()).toBe(1);
  });

  it('rejects a status change without a CSRF token', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'PATCH',
      url: `/api/requests/${requestId}`,
      headers: { cookie, origin: appOrigin },
      payload: { status: 'CONFIRMED' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('CSRF_REJECTED');
  });

  it('returns 404 for an unknown request id', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    fixture.setRecords([]);
    const { cookie, csrfToken } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'PATCH',
      url: `/api/requests/${requestId}`,
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: { status: 'CONFIRMED' },
    });

    expect(response.statusCode).toBe(404);
  });
});
