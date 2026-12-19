import Fastify, { type preHandlerHookHandler } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BookingDetailResponseSchema,
  CreateBookingResponseSchema,
  ListRoomsResponseSchema,
} from '@lodgelink/shared';
import { parseConfig } from '../src/config.js';
import type { StaffUser } from '../src/auth/repository.js';
import { decryptToken, sha256 } from '../src/security/crypto.js';
import { registerBookingRoutes } from '../src/bookings/routes.js';
import type {
  BookingRecord,
  BookingDetailRecord,
  BookingRepository,
  CreateBookingCommand,
  ExtendBookingCommand,
  BookingActionCommand,
  RoomRecord,
  ListRoomsOptions,
  RoomBoardRecord,
  LodgeSettingsRecord,
  RevocationJobRecord,
} from '../src/bookings/repository.js';

const now = new Date('2026-12-14T12:00:00.000Z');
const bookingId = '33333333-3333-4333-8333-333333333333';
const roomId = '22222222-2222-4222-8222-222222222222';
const staffId = '11111111-1111-4111-8111-111111111111';
const appOrigin = 'https://lodge.lan';
const config = parseConfig({
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
});

const staff: StaffUser = {
  id: staffId,
  username: 'reception',
  displayName: 'Front Desk',
  role: 'receptionist',
  passwordHash: 'not-used-in-booking-tests',
  totpSecretEnc: null,
  totpEnabled: false,
  recoveryCodeHashes: [],
  isActive: true,
  failedLoginCount: 0,
  lockedUntil: null,
  lastLoginAt: null,
  mustChangePassword: false,
  createdAt: now,
  updatedAt: now,
};

const room: RoomRecord = {
  id: roomId,
  roomNumber: '101',
  floor: 1,
  roomType: 'standard',
  isActive: true,
  notes: null,
};

const settings: LodgeSettingsRecord = {
  id: 1,
  lodgeName: 'Test Lodge',
  wifiSsid: 'Lodge Guest',
  hotspotLoginUrl: null,
  defaultCheckoutTime: '11:00:00',
  breakfastHours: null,
  receptionHours: null,
  helpText: null,
  portalBaseUrl: 'http://lodge.lan',
  apiBaseUrl: 'https://lodge.lan',
  deviceLimitDefault: 3,
  whatsappMode: 'link',
  timezone: 'Asia/Kolkata',
};

function makeBooking(overrides: Partial<BookingRecord> = {}): BookingRecord {
  const checkInAt = new Date('2026-12-14T12:00:00.000Z');
  const checkOutAt = new Date('2026-12-15T05:30:00.000Z');
  return {
    id: bookingId,
    roomId,
    guestName: 'Guest Name',
    guestPhoneE164: '+919876543210',
    checkInAt,
    checkOutAt,
    stayRange: `[${checkInAt.toISOString()},${checkOutAt.toISOString()})`,
    status: 'scheduled',
    deviceLimit: 3,
    routerUsername: 'r101',
    wifiTokenEnc: Buffer.alloc(0),
    wifiTokenKeyId: 1,
    activationCodeHash: Buffer.alloc(32),
    activationCodeUsedCount: 0,
    activationExpiresAt: checkOutAt,
    guestSessionsRevokedAt: null,
    routerProvisionedAt: null,
    closedAt: null,
    cancelledAt: null,
    createdBy: staffId,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeRevocationJob(overrides: Partial<RevocationJobRecord> = {}): RevocationJobRecord {
  return {
    id: '66666666-6666-4666-8666-666666666666',
    bookingId,
    status: 'queued',
    attempts: 0,
    nextAttemptAt: now,
    lockedAt: null,
    steps: [],
    lastError: null,
    createdAt: now,
    doneAt: null,
    ...overrides,
  };
}

function createFixture(options: { authenticated?: boolean; role?: StaffUser['role'] } = {}) {
  let booking = makeBooking();
  let createCommand: CreateBookingCommand | null = null;
  let extendCommand: ExtendBookingCommand | null = null;
  let actionCommand: BookingActionCommand | null = null;
  let createFailure: 'room_conflict' | 'room_not_available' | 'settings_missing' | null = null;
  let extendFailure: 'forbidden' | 'invalid_window' | 'not_active' | null = null;
  let checkInFailure: 'not_found' | 'not_scheduled' | 'invalid_window' | null = null;
  let cancelFailure: 'not_found' | 'not_scheduled' | null = null;
  let checkoutFailure: 'not_found' | 'not_active' | null = null;
  let contextFailure: 'room_not_available' | 'settings_missing' | null = null;
  let bookingDetailMissing = false;
  let roomListOptions: ListRoomsOptions | null = null;
  const authenticated = options.authenticated ?? true;
  const testStaff = { ...staff, role: options.role ?? staff.role };

  const repository: BookingRepository = {
    async listRooms(listOptions: ListRoomsOptions): Promise<RoomBoardRecord[]> {
      roomListOptions = listOptions;
      return [{ room, booking: makeBooking({ status: 'active' }), activeDevices: 2 }];
    },
    async getBookingDetail(requestedBookingId: string): Promise<BookingDetailRecord | null> {
      if (bookingDetailMissing || requestedBookingId !== bookingId) {
        return null;
      }
      return {
        booking,
        room,
        guestDevices: [
          {
            id: '77777777-7777-4777-8777-777777777777',
            deviceLabel: 'Guest phone',
            createdAt: now,
            revokedAt: null,
          },
        ],
        calls: [
          {
            id: '88888888-8888-4888-8888-888888888888',
            state: 'ended',
            outcome: 'ended_at_checkout',
            acceptedBy: staffId,
            startedAt: now,
            answeredAt: now,
            endedAt: now,
          },
        ],
        revocationJob: makeRevocationJob({
          status: 'running',
          attempts: 2,
          steps: [{ step: 'block_guest', completedAt: now.toISOString() }],
        }),
      };
    },
    async getCreationContext() {
      return contextFailure
        ? { ok: false, reason: contextFailure }
        : { ok: true, value: { room, settings } };
    },
    async createBooking(command) {
      createCommand = command;
      if (createFailure) {
        return { ok: false, reason: createFailure };
      }
      booking = makeBooking({
        roomId: command.roomId,
        guestName: command.guestName,
        guestPhoneE164: command.guestPhone,
        checkInAt: command.checkInAt,
        checkOutAt: command.checkOutAt,
        deviceLimit: command.deviceLimit,
        routerUsername: command.routerUsername,
        wifiTokenEnc: command.wifiTokenEnc,
        wifiTokenKeyId: command.wifiTokenKeyId,
        activationCodeHash: command.activationCodeHash,
        activationExpiresAt: command.checkOutAt,
        createdBy: command.createdBy,
      });
      return { ok: true, value: booking };
    },
    async extendBooking(command) {
      extendCommand = command;
      if (extendFailure) {
        return { ok: false, reason: extendFailure };
      }
      booking = makeBooking({
        ...booking,
        status: 'active',
        checkOutAt: command.newCheckOutAt,
        activationExpiresAt: command.newCheckOutAt,
      });
      return { ok: true, value: booking };
    },
    async checkInNow(command) {
      actionCommand = command;
      if (checkInFailure) {
        return { ok: false, reason: checkInFailure };
      }
      booking = makeBooking({ ...booking, checkInAt: command.now });
      return { ok: true, value: booking };
    },
    async cancelBooking(command) {
      actionCommand = command;
      if (cancelFailure) {
        return { ok: false, reason: cancelFailure };
      }
      booking = makeBooking({ ...booking, status: 'cancelled', cancelledAt: command.now });
      return { ok: true, value: booking };
    },
    async checkoutBooking(command) {
      actionCommand = command;
      if (checkoutFailure) {
        return { ok: false, reason: checkoutFailure };
      }
      booking = makeBooking({
        ...booking,
        status: 'revoking',
        guestSessionsRevokedAt: command.now,
      });
      return { ok: true, value: { booking, revocationJob: makeRevocationJob() } };
    },
  };

  const app = Fastify({ logger: false });
  app.decorateRequest('staffAuth', null);
  const authenticate: preHandlerHookHandler = async (request, reply) => {
    if (!authenticated) {
      reply
        .code(401)
        .send({ error: { code: 'UNAUTHENTICATED', message: 'Staff session required' } });
      return;
    }
    request.staffAuth = { sessionId: 'session-id', token: 'session-token', staff: testStaff };
  };
  const requireCsrf: preHandlerHookHandler = async (request, reply) => {
    if (request.headers['x-csrf-token'] !== 'test-csrf') {
      reply.code(403).send({ error: { code: 'CSRF_REJECTED', message: 'Invalid CSRF token' } });
    }
  };
  registerBookingRoutes(app, {
    repository,
    config,
    now: () => now.getTime(),
    authenticate,
    requireCsrf,
  });

  return {
    app,
    repository,
    getRoomListOptions: () => roomListOptions,
    getCreateCommand: () => createCommand,
    getExtendCommand: () => extendCommand,
    getActionCommand: () => actionCommand,
    setCreateFailure(value: typeof createFailure) {
      createFailure = value;
    },
    setExtendFailure(value: typeof extendFailure) {
      extendFailure = value;
    },
    setCheckInFailure(value: typeof checkInFailure) {
      checkInFailure = value;
    },
    setCancelFailure(value: typeof cancelFailure) {
      cancelFailure = value;
    },
    setCheckoutFailure(value: typeof checkoutFailure) {
      checkoutFailure = value;
    },
    setContextFailure(value: typeof contextFailure) {
      contextFailure = value;
    },
    setBookingDetailMissing(value: boolean) {
      bookingDetailMissing = value;
    },
  };
}

describe('staff booking routes', () => {
  const fixtures: Array<ReturnType<typeof createFixture>> = [];

  afterEach(async () => {
    await Promise.all(fixtures.splice(0).map(({ app }) => app.close()));
  });

  it('lists rooms with safe booking summaries for authenticated staff', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({ method: 'GET', url: '/api/rooms?active=true' });

    expect(response.statusCode).toBe(200);
    const body = ListRoomsResponseSchema.parse(response.json());
    expect(body.rooms).toHaveLength(1);
    expect(body.rooms[0]).toMatchObject({
      id: roomId,
      number: '101',
      active: true,
      floor: 1,
      roomType: 'standard',
      currentBooking: {
        id: bookingId,
        status: 'active',
        activeDevices: 2,
        guestName: 'Guest Name',
      },
    });
    expect(fixture.getRoomListOptions()).toEqual({ active: true, now });
    expect(body.rooms[0]?.currentBooking).not.toHaveProperty('routerUsername');
  });

  it('requires staff authentication and validates room-list query parameters', async () => {
    const unauthenticated = createFixture({ authenticated: false });
    fixtures.push(unauthenticated);
    expect(
      (await unauthenticated.app.inject({ method: 'GET', url: '/api/rooms' })).statusCode,
    ).toBe(401);

    const fixture = createFixture();
    fixtures.push(fixture);
    expect(
      (await fixture.app.inject({ method: 'GET', url: '/api/rooms?active=maybe' })).statusCode,
    ).toBe(422);
    expect(
      (await fixture.app.inject({ method: 'GET', url: '/api/rooms?unexpected=true' })).statusCode,
    ).toBe(422);
  });

  it('returns authenticated booking details with persisted revocation steps and no secrets', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({
      method: 'GET',
      url: `/api/bookings/${bookingId}`,
    });

    expect(response.statusCode).toBe(200);
    const body = BookingDetailResponseSchema.parse(response.json());
    expect(body).toMatchObject({
      booking: { id: bookingId, guestName: 'Guest Name', status: 'scheduled' },
      room: { id: roomId, number: '101' },
      voucherStatus: 'disabled',
      guestDevices: [{ deviceName: 'Guest phone' }],
      calls: [{ status: 'ended', endReason: 'revoked' }],
      revocationJob: {
        status: 'running',
        attempts: 2,
        steps: [{ step: 'block_guest', completedAt: now.toISOString() }],
      },
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('routerUsername');
    expect(serialized).not.toContain('wifiTokenEnc');
    expect(serialized).not.toContain('activationCodeHash');
    expect(serialized).not.toContain('tokenHash');
    expect(serialized).not.toContain('deviceIdHash');
  });

  it('requires authentication and validates booking detail IDs', async () => {
    const unauthenticated = createFixture({ authenticated: false });
    fixtures.push(unauthenticated);
    expect(
      (
        await unauthenticated.app.inject({
          method: 'GET',
          url: `/api/bookings/${bookingId}`,
        })
      ).statusCode,
    ).toBe(401);

    const fixture = createFixture();
    fixtures.push(fixture);
    expect(
      (await fixture.app.inject({ method: 'GET', url: '/api/bookings/not-a-uuid' })).statusCode,
    ).toBe(422);
    fixture.setBookingDetailMissing(true);
    expect(
      (
        await fixture.app.inject({
          method: 'GET',
          url: `/api/bookings/${bookingId}`,
        })
      ).statusCode,
    ).toBe(404);
  });

  it('creates a scheduled booking and returns one-time credentials and the manual WhatsApp link', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {
        roomId,
        guestName: '  Guest Name  ',
        guestPhone: '9876543210',
        checkOutAt: '2026-12-15T11:00:00+05:30',
      },
    });

    expect(response.statusCode).toBe(201);
    const body = CreateBookingResponseSchema.parse(response.json());
    const command = fixture.getCreateCommand();
    if (!command) {
      throw new Error('Booking command was not recorded');
    }
    expect(body.booking.status).toBe('scheduled');
    expect(body.booking.guestPhone).toBe('+919876543210');
    expect(body.booking.deviceLimit).toBe(settings.deviceLimitDefault);
    expect(body.wifiToken).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}$/);
    expect(body.activationCode).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
    expect(decryptToken(command.wifiTokenEnc, config.tokenEncryptionKeys[1])).toBe(body.wifiToken);
    expect(sha256(body.activationCode).equals(command.activationCodeHash)).toBe(true);
    expect(command.routerUsername).toBe('r101');
    expect(command.checkInAt.getTime()).toBe(now.getTime());
    expect(body.whatsapp.mode).toBe('link');
    expect(new URL(body.whatsapp.link).hostname).toBe('wa.me');
    expect(body.whatsapp.text).toContain(body.activationCode);
    expect(body.whatsapp.text).toContain(body.wifiToken);
    expect(body.apkUrl).toBe('http://lodge.lan/download/latest.apk');
  });

  it('rejects invalid time windows before creating any booking', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {
        roomId,
        guestName: 'Guest Name',
        guestPhone: '9876543210',
        checkInAt: '2026-12-14T14:00:00+05:30',
        checkOutAt: '2026-12-14T14:00:00+05:30',
      },
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('INVALID_WINDOW');
    expect(fixture.getCreateCommand()).toBeNull();
  });

  it('returns the documented invalid-phone error for malformed Indian numbers', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {
        roomId,
        guestName: 'Guest Name',
        guestPhone: '12345',
        checkOutAt: '2026-12-15T11:00:00+05:30',
      },
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('INVALID_PHONE');
    expect(fixture.getCreateCommand()).toBeNull();
  });

  it('requires an authenticated staff session and a CSRF token for writes', async () => {
    const unauthenticated = createFixture({ authenticated: false });
    fixtures.push(unauthenticated);
    const unauthenticatedResponse = await unauthenticated.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {},
    });
    expect(unauthenticatedResponse.statusCode).toBe(401);

    const missingCsrf = createFixture();
    fixtures.push(missingCsrf);
    const csrfResponse = await missingCsrf.app.inject({
      method: 'POST',
      url: '/api/bookings',
      payload: {},
    });
    expect(csrfResponse.statusCode).toBe(403);
  });

  it('rate limits booking mutations by IP and staff session', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const response = await fixture.app.inject({
        method: 'POST',
        url: '/api/bookings',
        headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
        payload: {},
      });
      expect(response.statusCode).toBe(422);
    }

    const limited = await fixture.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {},
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe('RATE_LIMITED');
  });

  it('maps unavailable rooms and missing lodge settings to explicit errors', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    fixture.setContextFailure('room_not_available');
    const roomUnavailable = await fixture.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {
        roomId,
        guestName: 'Guest Name',
        guestPhone: '9876543210',
        checkOutAt: '2026-12-15T11:00:00+05:30',
      },
    });
    expect(roomUnavailable.statusCode).toBe(409);
    expect(roomUnavailable.json().error.code).toBe('ROOM_NOT_AVAILABLE');

    fixture.setContextFailure('settings_missing');
    const settingsMissing = await fixture.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {
        roomId,
        guestName: 'Guest Name',
        guestPhone: '9876543210',
        checkOutAt: '2026-12-15T11:00:00+05:30',
      },
    });
    expect(settingsMissing.statusCode).toBe(503);
    expect(settingsMissing.json().error.code).toBe('SERVICE_UNAVAILABLE');

    fixture.setContextFailure(null);
    fixture.setCreateFailure('room_conflict');
    const conflicting = await fixture.app.inject({
      method: 'POST',
      url: '/api/bookings',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {
        roomId,
        guestName: 'Guest Name',
        guestPhone: '9876543210',
        checkOutAt: '2026-12-15T11:00:00+05:30',
      },
    });
    expect(conflicting.statusCode).toBe(409);
    expect(conflicting.json().error.code).toBe('ROOM_NOT_AVAILABLE');
  });

  it('enforces receptionist extension limits and requires a reason', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    fixture.setExtendFailure('forbidden');
    const response = await fixture.app.inject({
      method: 'POST',
      url: `/api/bookings/${bookingId}/extend`,
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {
        newCheckOutAt: '2026-12-15T15:00:00+05:30',
        reason: 'Guest request',
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('FORBIDDEN');
    expect(fixture.getExtendCommand()?.staffRole).toBe('receptionist');

    const missingReason = await fixture.app.inject({
      method: 'POST',
      url: `/api/bookings/${bookingId}/extend`,
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: { newCheckOutAt: '2026-12-15T15:00:00+05:30' },
    });
    expect(missingReason.statusCode).toBe(422);
  });

  it('allows managers to extend and supports check-in-now and scheduled cancellation', async () => {
    const manager = createFixture({ role: 'manager' });
    fixtures.push(manager);
    const extension = await manager.app.inject({
      method: 'POST',
      url: `/api/bookings/${bookingId}/extend`,
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {
        newCheckOutAt: '2026-12-16T11:00:00+05:30',
        reason: 'Manager approved extension',
      },
    });
    expect(extension.statusCode).toBe(200);
    expect(manager.getExtendCommand()?.staffRole).toBe('manager');

    const fixture = createFixture();
    fixtures.push(fixture);
    const checkIn = await fixture.app.inject({
      method: 'POST',
      url: `/api/bookings/${bookingId}/checkin-now`,
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {},
    });
    expect(checkIn.statusCode).toBe(200);
    expect(checkIn.json().booking.checkInAt).toBe(now.toISOString());

    const cancellationFixture = createFixture();
    fixtures.push(cancellationFixture);
    const cancellation = await cancellationFixture.app.inject({
      method: 'POST',
      url: `/api/bookings/${bookingId}/cancel`,
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: { reason: 'Guest cancelled before arrival' },
    });
    expect(cancellation.statusCode).toBe(200);
    expect(cancellation.json().booking.status).toBe('cancelled');
  });

  it('returns checkout as revoking with a queued read-back job', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const response = await fixture.app.inject({
      method: 'POST',
      url: `/api/bookings/${bookingId}/checkout`,
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: { reason: 'Guest checked out early' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().booking.status).toBe('revoking');
    expect(response.json().revocationJob.status).toBe('queued');
    expect(fixture.getActionCommand()?.reason).toBe('Guest checked out early');
  });

  it('validates path IDs and maps non-scheduled check-in and cancellation attempts', async () => {
    const fixture = createFixture();
    fixtures.push(fixture);
    const invalidId = await fixture.app.inject({
      method: 'POST',
      url: '/api/bookings/not-a-uuid/checkin-now',
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {},
    });
    expect(invalidId.statusCode).toBe(422);

    fixture.setCheckInFailure('not_scheduled');
    const checkIn = await fixture.app.inject({
      method: 'POST',
      url: `/api/bookings/${bookingId}/checkin-now`,
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: {},
    });
    expect(checkIn.statusCode).toBe(409);
    expect(checkIn.json().error.code).toBe('NOT_SCHEDULED');

    fixture.setCancelFailure('not_scheduled');
    const cancel = await fixture.app.inject({
      method: 'POST',
      url: `/api/bookings/${bookingId}/cancel`,
      headers: { origin: appOrigin, 'x-csrf-token': 'test-csrf' },
      payload: { reason: 'No longer needed' },
    });
    expect(cancel.statusCode).toBe(409);
    expect(cancel.json().error.code).toBe('NOT_SCHEDULED');
  });
});
