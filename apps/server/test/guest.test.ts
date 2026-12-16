import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { GuestActivateResponseSchema, GuestMeResponseSchema } from '@lodgelink/shared';
import { parseConfig } from '../src/config.js';
import type { GuestRepository } from '../src/guest/repository.js';
import type {
  GuestBooking,
  GuestLodgeSettings,
  GuestRequestRecord,
  GuestSessionContext,
} from '../src/guest/repository.js';
import { registerGuestRoutes } from '../src/guest/routes.js';
import { encryptToken, sha256 } from '../src/security/crypto.js';

const now = new Date('2026-12-14T12:00:00.000Z');
const bookingId = '33333333-3333-4333-8333-333333333333';
const roomId = '22222222-2222-4222-8222-222222222222';
const sessionId = '77777777-7777-4777-8777-777777777777';
const deviceId = '55555555-5555-4555-8555-555555555555';
const token = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const config = parseConfig({
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
});

const settings: GuestLodgeSettings = {
  id: 1,
  lodgeName: 'Test Lodge',
  wifiSsid: 'Lodge Guest',
  hotspotLoginUrl: 'http://lodge.lan/login',
  defaultCheckoutTime: '11:00:00',
  breakfastHours: null,
  receptionHours: '08:00-22:00',
  helpText: 'Contact reception',
  portalBaseUrl: 'http://lodge.lan',
  apiBaseUrl: 'https://lodge.lan',
  deviceLimitDefault: 2,
  whatsappMode: 'link',
  timezone: 'Asia/Kolkata',
};

function makeBooking(overrides: Partial<GuestBooking> = {}): GuestBooking {
  const checkInAt = new Date('2026-12-14T11:00:00.000Z');
  const checkOutAt = new Date('2026-12-15T05:30:00.000Z');
  return {
    id: bookingId,
    roomId,
    guestName: 'Guest Name',
    guestPhoneE164: '+919876543210',
    checkInAt,
    checkOutAt,
    stayRange: `[${checkInAt.toISOString()},${checkOutAt.toISOString()})`,
    status: 'active',
    deviceLimit: 2,
    routerUsername: 'r101',
    wifiTokenEnc: encryptToken('7KQ4M9TXP2', config.tokenEncryptionKeys[1]),
    wifiTokenKeyId: 1,
    activationCodeHash: sha256('ABCD2345'),
    activationCodeUsedCount: 0,
    activationExpiresAt: checkOutAt,
    guestSessionsRevokedAt: null,
    routerProvisionedAt: now,
    closedAt: null,
    cancelledAt: null,
    createdBy: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeRequest(overrides: Partial<GuestRequestRecord> = {}): GuestRequestRecord {
  return {
    id: '99999999-9999-4999-8999-999999999999',
    bookingId,
    roomId,
    type: 'water_bottle',
    note: null,
    status: 'requested',
    handledBy: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createFixture(options: { booking?: GuestBooking; revokedAt?: Date | null } = {}) {
  const booking = options.booking ?? makeBooking();
  const session: GuestSessionContext = {
    id: sessionId,
    bookingId,
    tokenHash: sha256(token),
    deviceIdHash: sha256(deviceId),
    deviceLabel: 'Pixel 8',
    createdAt: now,
    lastSeenAt: now,
    revokedAt: options.revokedAt ?? null,
    booking,
    roomNumber: '101',
  };
  let activationResult: Awaited<ReturnType<GuestRepository['activate']>> = {
    ok: true,
    booking,
    roomNumber: '101',
  };
  let createRequestResult: Awaited<ReturnType<GuestRepository['createRequest']>> = {
    ok: true,
    request: makeRequest(),
  };
  let activationCommand: Parameters<GuestRepository['activate']>[0] | null = null;
  let requestCommand: Parameters<GuestRepository['createRequest']>[0] | null = null;
  let revokedSessionId: string | null = null;
  let sessionLookups = 0;
  const repository: GuestRepository = {
    async getLodgeSettings() {
      return settings;
    },
    async activate(command) {
      activationCommand = command;
      return activationResult;
    },
    async findSession(suppliedHash) {
      sessionLookups += 1;
      return suppliedHash.equals(session.tokenHash) ? session : null;
    },
    async touchSession() {},
    async revokeSession(id) {
      revokedSessionId = id;
    },
    async listRequests() {
      return [makeRequest()];
    },
    async createRequest(command) {
      requestCommand = command;
      return createRequestResult;
    },
  };

  const app = Fastify({ logger: false });
  registerGuestRoutes(app, { repository, config, now: () => now.getTime() });
  return {
    app,
    setActivationResult(result: typeof activationResult) {
      activationResult = result;
    },
    setCreateRequestResult(result: typeof createRequestResult) {
      createRequestResult = result;
    },
    getActivationCommand: () => activationCommand,
    getRequestCommand: () => requestCommand,
    getRevokedSessionId: () => revokedSessionId,
    getSessionLookups: () => sessionLookups,
  };
}

describe('guest API routes', () => {
  const fixtures: Array<ReturnType<typeof createFixture>> = [];

  afterEach(async () => {
    await Promise.all(fixtures.splice(0).map(({ app }) => app.close()));
  });

  it('serves lodge info and activates using normalized code with hashed device and session values', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const lodgeInfo = await fixture.app.inject({
      method: 'GET',
      url: '/api/guest/lodge-info',
    });
    expect(lodgeInfo.statusCode).toBe(200);
    expect(lodgeInfo.json().lodgeInfo).toEqual({
      lodgeName: settings.lodgeName,
      wifiSsid: settings.wifiSsid,
      receptionHours: settings.receptionHours,
      helpText: settings.helpText,
    });

    const activation = await fixture.app.inject({
      method: 'POST',
      url: '/api/guest/activate',
      payload: {
        code: ' abcd-2345 ',
        deviceId,
        deviceLabel: 'Pixel 8',
      },
    });
    expect(activation.statusCode).toBe(200);
    const body = GuestActivateResponseSchema.parse(activation.json());
    expect(body.session.wifiToken).toBe('7KQ4M9TXP2');
    expect(body.session.wifiSsid).toBe(settings.wifiSsid);
    expect(body.session.captivePortalUrl).toBe(settings.hotspotLoginUrl);
    expect(fixture.getActivationCommand()?.activationCodeHash).toEqual(sha256('ABCD2345'));
    expect(fixture.getActivationCommand()?.deviceIdHash).toEqual(sha256(deviceId));
    expect(fixture.getActivationCommand()?.tokenHash).toEqual(sha256(body.token));
    expect(activation.json()).not.toHaveProperty('bookingId');
  });

  it('returns only the thank-you error after checkout and never returns session details', async () => {
    const closedBooking = makeBooking({
      status: 'closed',
      guestSessionsRevokedAt: now,
      closedAt: now,
    });
    const fixture = createFixture({ booking: closedBooking, revokedAt: now });
    fixtures.push(fixture);
    const response = await fixture.app.inject({
      method: 'GET',
      url: '/api/guest/me',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(410);
    expect(response.json().error.code).toBe('STAY_ENDED');
    expect(response.json()).not.toHaveProperty('session');
    expect(response.json()).not.toHaveProperty('wifiToken');
  });

  it('denies access before check-in and validates query parameters', async () => {
    const fixture = createFixture({
      booking: makeBooking({ checkInAt: new Date(now.getTime() + 60_000) }),
    });
    fixtures.push(fixture);
    const early = await fixture.app.inject({
      method: 'GET',
      url: '/api/guest/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(early.statusCode).toBe(403);
    expect(early.json().error.code).toBe('NOT_YET_CHECKED_IN');

    const invalidQuery = await fixture.app.inject({
      method: 'GET',
      url: '/api/guest/requests?bookingId=33333333-3333-4333-8333-333333333333',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(invalidQuery.statusCode).toBe(400);
    expect(invalidQuery.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('returns own requests and derives booking and room ownership from the guest session', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const me = await fixture.app.inject({
      method: 'GET',
      url: '/api/guest/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
    expect(GuestMeResponseSchema.parse(me.json()).requests[0]?.type).toBe('WATER_BOTTLE');

    const request = await fixture.app.inject({
      method: 'POST',
      url: '/api/guest/requests',
      headers: { authorization: `Bearer ${token}` },
      payload: { type: 'FRESH_TOWELS', note: 'Please bring towels' },
    });
    expect(request.statusCode).toBe(200);
    expect(fixture.getRequestCommand()).toMatchObject({
      bookingId,
      type: 'fresh_towels',
      note: 'Please bring towels',
    });

    const forgedOwnership = await fixture.app.inject({
      method: 'POST',
      url: '/api/guest/requests',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        type: 'WATER_BOTTLE',
        bookingId: '00000000-0000-4000-8000-000000000000',
      },
    });
    expect(forgedOwnership.statusCode).toBe(400);
    expect(fixture.getSessionLookups()).toBe(3);
  });

  it('limits requests to ten per session per hour and requires a guest token', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const unauthorized = await fixture.app.inject({
      method: 'GET',
      url: '/api/guest/me',
    });
    expect(unauthorized.statusCode).toBe(401);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await fixture.app.inject({
        method: 'POST',
        url: '/api/guest/requests',
        headers: { authorization: `Bearer ${token}` },
        payload: { type: 'WATER_BOTTLE' },
      });
      expect(response.statusCode).toBe(200);
    }
    const limited = await fixture.app.inject({
      method: 'POST',
      url: '/api/guest/requests',
      headers: { authorization: `Bearer ${token}` },
      payload: { type: 'WATER_BOTTLE' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe('RATE_LIMITED');
  });

  it('revokes the guest session on logout and reports request-count limits', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const logout = await fixture.app.inject({
      method: 'POST',
      url: '/api/guest/logout',
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    expect(logout.statusCode).toBe(204);
    expect(fixture.getRevokedSessionId()).toBe(sessionId);

    fixture.setCreateRequestResult({ ok: false, reason: 'too_many' });
    const tooMany = await fixture.app.inject({
      method: 'POST',
      url: '/api/guest/requests',
      headers: { authorization: `Bearer ${token}` },
      payload: { type: 'WATER_BOTTLE' },
    });
    expect(tooMany.statusCode).toBe(429);
    expect(tooMany.json().error.code).toBe('TOO_MANY');
  });
});
