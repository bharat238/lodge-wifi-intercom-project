import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig, type ServerConfig } from '../src/config.js';
import { registerAuthRoutes, roleAllowsMinimum } from '../src/auth/routes.js';
import type {
  AuthRepository,
  AuthSession,
  NewStaffSession,
  StaffUser,
} from '../src/auth/repository.js';
import { totpCode, encryptTotpSecret } from '../src/auth/totp.js';

const nowStart = Date.UTC(2026, 11, 14, 12, 0, 0);
const appOrigin = 'https://lodge.lan';
const config = parseConfig({
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
});

const productionConfig = parseConfig({
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
  ALLOW_FAKE_ROUTER: 'true',
});

function makeStaff(overrides: Partial<StaffUser> = {}): StaffUser {
  const timestamp = new Date(nowStart);
  return {
    id: '18a6c58e-a8da-4aeb-97ca-303725d5f31a',
    username: 'reception',
    displayName: 'Front Desk',
    role: 'receptionist',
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
    ...overrides,
  };
}

function createFixture(
  role: StaffUser['role'] = 'receptionist',
  overrides: Partial<StaffUser> = {},
  routeConfig: ServerConfig = config,
) {
  let timestamp = nowStart;
  let staff = makeStaff({ role, ...overrides });
  let session: AuthSession | null = null;
  let storedTokenHash: Buffer | null = null;
  let revokeCount = 0;
  const app = Fastify({ logger: false });

  const repository: AuthRepository = {
    async findStaffByUsername(username) {
      return username.toLowerCase() === staff.username.toLowerCase() ? staff : null;
    },
    async findStaffById(id) {
      return id === staff.id ? staff : null;
    },
    async recordFailedLogin(_id, now, lockUntil) {
      const count = staff.failedLoginCount + 1;
      staff = {
        ...staff,
        failedLoginCount: count,
        lockedUntil: count >= 5 ? lockUntil : staff.lockedUntil,
        updatedAt: now,
      };
      return count;
    },
    async clearFailedLogins(_id, now) {
      staff = { ...staff, failedLoginCount: 0, lockedUntil: null, lastLoginAt: now };
    },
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
    async touchSession(_id, now) {
      if (session) {
        session = { ...session, lastSeenAt: now, staff };
      }
    },
    async revokeSession(_id, now) {
      revokeCount += 1;
      if (session) {
        session = { ...session, revokedAt: now };
      }
    },
    async updatePassword(_id, passwordHash, now) {
      staff = { ...staff, passwordHash, mustChangePassword: false, updatedAt: now };
    },
    async saveTotpSecret(_id, secretEnc, enabled, now) {
      staff = { ...staff, totpSecretEnc: secretEnc, totpEnabled: enabled, updatedAt: now };
    },
    async setTotpEnabled(_id, enabled, now) {
      staff = {
        ...staff,
        totpEnabled: enabled,
        totpSecretEnc: enabled ? staff.totpSecretEnc : null,
        updatedAt: now,
      };
    },
    async createFirstAdmin() {},
  };

  registerAuthRoutes(app, {
    repository,
    config: routeConfig,
    now: () => timestamp,
    hashPassword: async (password) => `hashed:${password}`,
    verifyPassword: async (password, passwordHash) => passwordHash === `hashed:${password}`,
  });

  return {
    app,
    repository,
    setNow(value: number) {
      timestamp = value;
    },
    getRevokeCount() {
      return revokeCount;
    },
  };
}

async function login(app: ReturnType<typeof Fastify>, ip = '127.0.0.1', totp?: string) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    remoteAddress: ip,
    headers: { origin: appOrigin },
    payload: {
      username: 'reception',
      password: 'correct-password',
      ...(totp === undefined ? {} : { totp }),
    },
  });
}

describe('staff authentication', () => {
  const fixtures: Array<ReturnType<typeof createFixture>> = [];

  afterEach(async () => {
    await Promise.all(fixtures.splice(0).map(({ app }) => app.close()));
  });

  it('creates an opaque cookie session and returns a CSRF token', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await login(fixture.app);
    const setCookie = response.headers['set-cookie'];

    expect(response.statusCode).toBe(200);
    expect(response.json().staff).toMatchObject({
      username: 'reception',
      displayName: 'Front Desk',
      role: 'receptionist',
      active: true,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    expect(response.json().csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(setCookie).toContain('ll_sid=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Strict');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('does not expose an unauthenticated first-admin claim route', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({
      method: 'POST',
      url: '/api/auth/claim-local-admin',
      payload: { username: 'attacker', password: 'not-a-real-password' },
    });

    expect(response.statusCode).toBe(404);
  });

  it('requires Origin and a valid CSRF token for logout, then revokes the session', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const loginResponse = await login(fixture.app);
    const cookie = String(loginResponse.headers['set-cookie']).split(';')[0] ?? '';
    const csrfToken = loginResponse.json().csrfToken as string;
    const logout = await fixture.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
    });

    expect(logout.statusCode).toBe(204);
    expect(logout.headers['set-cookie']).toContain('Max-Age=0');
    expect(fixture.getRevokeCount()).toBe(1);
    const me = await fixture.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(me.statusCode).toBe(401);
  });

  it('rejects state changes without the matching Origin and CSRF header', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const loginResponse = await login(fixture.app);
    const cookie = String(loginResponse.headers['set-cookie']).split(';')[0] ?? '';
    const response = await fixture.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie, origin: 'https://attacker.example' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('CSRF_REJECTED');
  });

  it('rejects unknown login properties without reflecting submitted secrets', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: appOrigin },
      payload: {
        username: 'reception',
        password: 'correct-password',
        accessToken: 'do-not-reflect-this',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('do-not-reflect-this');
    expect(response.body).not.toContain('correct-password');
  });

  it('locks an account after five bad passwords and rate limits a sixth attempt per IP', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await fixture.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: '192.0.2.10',
        headers: { origin: appOrigin },
        payload: { username: 'reception', password: 'wrong-password' },
      });
      expect(response.statusCode).toBe(attempt === 4 ? 423 : 401);
    }

    const limited = await fixture.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '192.0.2.10',
      headers: { origin: appOrigin },
      payload: { username: 'reception', password: 'correct-password' },
    });
    expect(limited.statusCode).toBe(429);
  });

  it('requires TOTP for an administrator and verifies enabled TOTP during login', async () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const missingTotp = createFixture('admin', { mustChangePassword: false }, productionConfig);
    fixtures.push(missingTotp);
    const required = await login(missingTotp.app);
    expect(required.statusCode).toBe(401);
    expect(required.json().error.code).toBe('TOTP_REQUIRED');

    const enabledTotp = createFixture('admin', {
      totpEnabled: true,
      totpSecretEnc: encryptTotpSecret(
        secret,
        config.tokenEncryptionActiveKeyId,
        config.tokenEncryptionKeys,
      ),
    });
    fixtures.push(enabledTotp);
    const code = totpCode(secret, Math.floor(nowStart / 30_000));
    const accepted = await login(enabledTotp.app, '127.0.0.1', code);
    expect(accepted.statusCode).toBe(200);
  });

  it('allows an administrator without TOTP when running local development', async () => {
    const fixture = createFixture('admin', { mustChangePassword: false });
    fixtures.push(fixture);
    const response = await login(fixture.app);
    expect(response.statusCode).toBe(200);
  });

  it('enrolls a receptionist TOTP secret and enables it after code verification', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const loginResponse = await login(fixture.app);
    const cookie = String(loginResponse.headers['set-cookie']).split(';')[0] ?? '';
    const csrfToken = String(loginResponse.json().csrfToken);
    const setup = await fixture.app.inject({
      method: 'POST',
      url: '/api/auth/totp/setup',
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: {},
    });
    const secret = String(setup.json().secret);
    const verify = await fixture.app.inject({
      method: 'POST',
      url: '/api/auth/totp/verify',
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: { code: totpCode(secret, Math.floor(nowStart / 30_000)) },
    });

    expect(setup.statusCode).toBe(200);
    expect(setup.json().otpauthUrl).toContain('otpauth://totp/');
    expect(setup.headers['cache-control']).toBe('no-store');
    expect(verify.statusCode).toBe(204);
  });

  it('does not allow administrators to disable their required TOTP', async () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const fixture = createFixture('admin', {
      totpEnabled: true,
      totpSecretEnc: encryptTotpSecret(
        secret,
        config.tokenEncryptionActiveKeyId,
        config.tokenEncryptionKeys,
      ),
    });
    fixtures.push(fixture);
    const code = totpCode(secret, Math.floor(nowStart / 30_000));
    const loginResponse = await login(fixture.app, '127.0.0.1', code);
    const cookie = String(loginResponse.headers['set-cookie']).split(';')[0] ?? '';
    const csrfToken = String(loginResponse.json().csrfToken);
    const disable = await fixture.app.inject({
      method: 'POST',
      url: '/api/auth/totp/disable',
      headers: { cookie, origin: appOrigin, 'x-csrf-token': csrfToken },
      payload: { code },
    });

    expect(disable.statusCode).toBe(403);
    expect(disable.json().error.code).toBe('FORBIDDEN');
  });

  it('expires sessions after 30 minutes idle', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const loginResponse = await login(fixture.app);
    const cookie = String(loginResponse.headers['set-cookie']).split(';')[0] ?? '';
    fixture.setNow(nowStart + 30 * 60 * 1000);

    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(response.statusCode).toBe(401);
    expect(fixture.getRevokeCount()).toBe(1);
  });

  it('honors the receptionist-manager-admin role hierarchy', () => {
    expect(roleAllowsMinimum('admin', 'manager')).toBe(true);
    expect(roleAllowsMinimum('manager', 'receptionist')).toBe(true);
    expect(roleAllowsMinimum('receptionist', 'manager')).toBe(false);
  });
});
