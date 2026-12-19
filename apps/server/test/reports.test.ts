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
import { registerReportsRoutes } from '../src/reports/routes.js';
import type {
  AuditLogRecord,
  CallsReportRow,
  ExportBookingRow,
  OccupancyReportRow,
  ReportsRepository,
  RequestsReportRow,
} from '../src/reports/repository.js';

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

function makeAuditLog(): AuditLogRecord {
  return {
    id: '1',
    actorUserId: adminId,
    actorName: 'Front Desk',
    actorRole: 'admin',
    action: 'staff.create',
    targetType: 'staff',
    targetId: '7e6d5c4b-3a2b-1c0d-9e8f-7a6b5c4d3e2f',
    summary: 'staff.create (username: frontdesk_day, role: receptionist)',
    createdAt: new Date(nowStart),
  };
}

function makeExportRow(): ExportBookingRow {
  return {
    bookingId: '18a6c58e-a8da-4aeb-97ca-303725d5f31a',
    roomNumber: '101',
    guestName: 'Test Guest',
    guestPhone: '+919876543210',
    checkInAt: new Date(nowStart),
    checkOutAt: new Date(nowStart + 24 * 60 * 60 * 1000),
    status: 'active',
    deviceLimit: 2,
  };
}

function createFixture(role: StaffUser['role'] = 'admin') {
  const timestamp = nowStart;
  const self = makeStaff(role === 'manager' ? managerId : adminId, 'reception', role);
  let session: AuthSession | null = null;
  let storedTokenHash: Buffer | null = null;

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

  const reportsRepository: ReportsRepository = {
    async listAudit() {
      return { logs: [makeAuditLog()], total: 1 };
    },
    async occupancyReport(): Promise<OccupancyReportRow[]> {
      return [{ date: '2026-12-15', stays: 2, occupiedRoomNights: 5 }];
    },
    async callsReport(): Promise<CallsReportRow[]> {
      return [{ date: '2026-12-15', total: 4, missed: 1, avgAnswerSeconds: 12.5 }];
    },
    async requestsReport(): Promise<RequestsReportRow[]> {
      return [{ requestType: 'water_bottle', total: 3, avgCompletionMinutes: 8 }];
    },
    async exportBookings(): Promise<ExportBookingRow[]> {
      return [makeExportRow()];
    },
  };

  const staffGuards = registerAuthRoutes(app, {
    repository: authRepository,
    config,
    now: () => timestamp,
    hashPassword: async (password) => `hashed:${password}`,
    verifyPassword: async (password, passwordHash) => passwordHash === `hashed:${password}`,
  });
  registerReportsRoutes(app, {
    ...staffGuards,
    repository: reportsRepository,
    now: () => timestamp,
  });

  return { app };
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
  };
}

describe('audit and reports routes', () => {
  const fixtures: Array<ReturnType<typeof createFixture>> = [];

  afterEach(async () => {
    await Promise.all(fixtures.splice(0).map(({ app }) => app.close()));
  });

  it('requires a staff session to read the audit log', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({ method: 'GET', url: '/api/audit' });
    expect(response.statusCode).toBe(401);
  });

  it('returns the audit log in the donor dashboard shape', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);

    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/audit?page=1',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({ page: 1, pageSize: 25, total: 1 });
    expect(body.logs[0]).toMatchObject({
      actorUserId: adminId,
      actorName: 'Front Desk',
      actorRole: 'admin',
      action: 'staff.create',
      targetType: 'staff',
      summary: 'staff.create (username: frontdesk_day, role: receptionist)',
    });
  });

  it('forbids non-admin staff from reading the audit log', async () => {
    const fixture = createFixture('manager');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);
    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/audit',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(403);
  });

  it('returns occupancy, calls and requests report rows for a manager', async () => {
    const fixture = createFixture('manager');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);
    const headers = { cookie };

    const occupancy = await fixture.app.inject({
      method: 'GET',
      url: '/api/reports/occupancy',
      headers,
    });
    expect(occupancy.statusCode).toBe(200);
    expect(occupancy.json().rows[0]).toMatchObject({
      date: '2026-12-15',
      stays: 2,
      occupiedRoomNights: 5,
    });

    const calls = await fixture.app.inject({ method: 'GET', url: '/api/reports/calls', headers });
    expect(calls.statusCode).toBe(200);
    expect(calls.json().rows[0]).toMatchObject({ total: 4, missed: 1, avgAnswerSeconds: 12.5 });

    const requests = await fixture.app.inject({
      method: 'GET',
      url: '/api/reports/requests',
      headers,
    });
    expect(requests.statusCode).toBe(200);
    expect(requests.json().rows[0]).toMatchObject({
      requestType: 'water_bottle',
      total: 3,
      avgCompletionMinutes: 8,
    });
  });

  it('rejects a malformed report date range', async () => {
    const fixture = createFixture('manager');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);
    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/reports/occupancy?from=not-a-date',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('exports bookings as CSV and masks PII on request', async () => {
    const fixture = createFixture('manager');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);

    const plain = await fixture.app.inject({
      method: 'GET',
      url: '/api/reports/export.csv',
      headers: { cookie },
    });
    expect(plain.statusCode).toBe(200);
    expect(plain.headers['content-type']).toContain('text/csv');
    expect(plain.body).toContain('Booking ID,Room,Guest,Phone,Check-In,Check-Out,Status,Devices');
    expect(plain.body).toContain('Test Guest');
    expect(plain.body).toContain('+919876543210');

    const masked = await fixture.app.inject({
      method: 'GET',
      url: '/api/reports/export.csv?maskPii=true',
      headers: { cookie },
    });
    expect(masked.statusCode).toBe(200);
    expect(masked.body).toContain('T***');
    expect(masked.body).toContain('******3210');
    expect(masked.body).not.toContain('Test Guest');
  });

  it('forbids receptionists from reading reports', async () => {
    const fixture = createFixture('receptionist');
    fixtures.push(fixture);
    const { cookie } = await login(fixture.app);
    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/reports/occupancy',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(403);
  });
});
