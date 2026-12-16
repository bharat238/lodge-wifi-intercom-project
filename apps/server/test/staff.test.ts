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
import { registerStaffRoutes } from '../src/staff/routes.js';
import type {
  CreateStaffInput,
  NetworkSessionRecord,
  StaffRepository,
  UpdateStaffInput,
} from '../src/staff/repository.js';

const nowStart = Date.UTC(2026, 11, 15, 6, 0, 0);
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

function makeStaff(id: string, username: string, role: StaffUser['role']): StaffUser {
  const timestamp = new Date(nowStart);
  return {
    id,
    username,
    displayName: username === 'reception' ? 'Front Desk' : 'Head Admin',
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

function makeSessionRecord(): NetworkSessionRecord {
  return {
    id: '9c1d2e3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f',
    bookingId: '18a6c58e-a8da-4aeb-97ca-303725d5f31a',
    mac: 'AA:BB:CC:DD:EE:FF',
    ip: '10.5.50.24',
    deviceLabel: 'Pixel 8',
    bytesIn: 1024n,
    bytesOut: 4096n,
    isActive: true,
    firstSeenAt: new Date(nowStart),
    lastSeenAt: new Date(nowStart),
    guestName: 'Test Guest',
    roomNumber: '101',
  };
}

function createFixture(role: StaffUser['role'] = 'admin') {
  const timestamp = nowStart;
  const self = makeStaff(role === 'receptionist' ? receptionistId : adminId, 'reception', role);
  let roster: StaffUser[] = [self];
  let session: AuthSession | null = null;
  let storedTokenHash: Buffer | null = null;
  const revoked: string[] = [];
  const sessionRecords: NetworkSessionRecord[] = [makeSessionRecord()];

  const app = Fastify({ logger: false });

  const authRepository: AuthRepository = {
    async findStaffByUsername(username) {
      return username.toLowerCase() === self.username ? self : null;
    },
    async findStaffById(id) {
      return roster.find((entry) => entry.id === id) ?? null;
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

  const staffRepository: StaffRepository = {
    async listStaff() {
      return roster;
    },
    async findById(id) {
      return roster.find((entry) => entry.id === id) ?? null;
    },
    async findByUsername(username) {
      return roster.find((entry) => entry.username === username) ?? null;
    },
    async createStaff(input: CreateStaffInput) {
      const created: StaffUser = {
        ...makeStaff('7e6d5c4b-3a2b-1c0d-9e8f-7a6b5c4d3e2f', input.username, input.role),
        displayName: input.displayName,
        passwordHash: input.passwordHash,
      };
      roster = [...roster, created];
      return created;
    },
    async updateStaff(id, input: UpdateStaffInput) {
      const index = roster.findIndex((entry) => entry.id === id);
      if (index === -1) return null;
      const current = roster[index];
      if (!current) return null;
      const next: StaffUser = {
        ...current,
        displayName: input.displayName ?? current.displayName,
        role: input.role ?? current.role,
        isActive: input.isActive ?? current.isActive,
        passwordHash: input.passwordHash ?? current.passwordHash,
        lockedUntil: input.unlock ? null : current.lockedUntil,
        failedLoginCount: input.unlock ? 0 : current.failedLoginCount,
        updatedAt: input.now,
      };
      roster = roster.map((entry, entryIndex) => (entryIndex === index ? next : entry));
      return next;
    },
    async countActiveAdmins() {
      return roster.filter((entry) => entry.role === 'admin' && entry.isActive).length;
    },
    async revokeSessionsForStaff(staffId) {
      revoked.push(staffId);
    },
    async listSessions() {
      return sessionRecords;
    },
  };

  const staffGuards = registerAuthRoutes(app, {
    repository: authRepository,
    config,
    now: () => timestamp,
    hashPassword: async (password) => `hashed:${password}`,
    verifyPassword: async (password, passwordHash) => passwordHash === `hashed:${password}`,
  });
  registerStaffRoutes(app, {
    ...staffGuards,
    repository: staffRepository,
    hashPassword: async (password) => `hashed:${password}`,
    now: () => timestamp,
  });

  return {
    app,
    getRevoked: () => revoked,
    setRoster(next: StaffUser[]) {
      roster = next;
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

describe('staff management routes', () => {
  const fixtures: Array<ReturnType<typeof createFixture>> = [];

  afterEach(async () => {
    await Promise.all(fixtures.splice(0).map(({ app }) => app.close()));
  });

  it('lists staff accounts in the donor dashboard shape', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/staff',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().staff[0]).toMatchObject({
      id: adminId,
      uid: adminId,
      username: 'reception',
      displayName: 'Front Desk',
      role: 'admin',
      isActive: true,
      isLocked: false,
      lockedUntil: null,
      lastLoginAt: null,
      totpEnabled: false,
    });
  });

  it('requires a staff session to list staff accounts', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({ method: 'GET', url: '/api/staff' });
    expect(response.statusCode).toBe(401);
  });

  it('forbids non-admin staff from listing accounts', async () => {
    const fixture = createFixture('receptionist');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);
    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/staff',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(403);
  });

  it('creates a staff account and rejects a duplicate username', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const { cookie, csrfToken } = await login(fixture.app);
    const headers = { cookie, origin: appOrigin, 'x-csrf-token': csrfToken };

    const created = await fixture.app.inject({
      method: 'POST',
      url: '/api/staff',
      headers,
      payload: {
        username: 'frontdesk_day',
        displayName: 'Prakash Naik',
        email: 'desk@magvig.in',
        role: 'receptionist',
        password: 'initial-pass-123',
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().staff).toMatchObject({
      username: 'frontdesk_day',
      displayName: 'Prakash Naik',
      role: 'receptionist',
      isActive: true,
    });

    const duplicate = await fixture.app.inject({
      method: 'POST',
      url: '/api/staff',
      headers,
      payload: {
        username: 'frontdesk_day',
        displayName: 'Duplicate',
        role: 'receptionist',
        password: 'initial-pass-123',
      },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe('USERNAME_TAKEN');
  });

  it('deactivates a staff account and revokes their sessions', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const receptionist = makeStaff(receptionistId, 'frontdesk_day', 'receptionist');
    fixture.setRoster([makeStaff(adminId, 'reception', 'admin'), receptionist]);
    const { cookie, csrfToken } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'PATCH',
      url: `/api/staff/${receptionistId}`,
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: { isActive: false },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().staff.isActive).toBe(false);
    expect(fixture.getRevoked()).toEqual([receptionistId]);
  });

  it('refuses to disable the last active admin', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const { cookie, csrfToken } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'PATCH',
      url: `/api/staff/${adminId}`,
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: { isActive: false },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('LAST_ADMIN');
    expect(fixture.getRevoked()).toEqual([]);
  });

  it('returns network sessions in the donor dashboard shape', async () => {
    const fixture = createFixture('receptionist');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/sessions?limit=50',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().sessions[0]).toMatchObject({
      macAddress: 'AA:BB:CC:DD:EE:FF',
      ipAddress: '10.5.50.24',
      deviceLabel: 'Pixel 8',
      bytesIn: 1024,
      bytesOut: 4096,
      isActive: true,
      endedAt: null,
      guestName: 'Test Guest',
      roomNumber: '101',
    });
  });
});
