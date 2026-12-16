import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { parseConfig } from '../src/config.js';
import type { AuthRepository } from '../src/auth/repository.js';
import type { GuestRepository, GuestSessionContext } from '../src/guest/repository.js';
import { sha256 } from '../src/security/crypto.js';
import { registerRealtimeServer } from '../src/realtime/service.js';
import type { RealtimeRepository } from '../src/realtime/repository.js';

const NOW = Date.parse('2026-03-01T10:00:00.000Z');
const APP_ORIGIN = 'https://lodge.lan';
const GUEST_TOKENS = {
  valid: 'v'.repeat(43),
  beforeCheckIn: 'b'.repeat(43),
  afterCheckout: 'e'.repeat(43),
};

function makeSession(token: string, checkInAt: Date, checkOutAt: Date): GuestSessionContext {
  const bookingId = crypto.randomUUID();
  return {
    id: crypto.randomUUID(),
    bookingId,
    tokenHash: sha256(token),
    deviceIdHash: sha256(`device-${token}`),
    deviceLabel: null,
    createdAt: new Date(NOW - 60_000),
    lastSeenAt: new Date(NOW - 30_000),
    revokedAt: null,
    roomNumber: '101',
    booking: {
      id: bookingId,
      roomId: crypto.randomUUID(),
      guestName: 'Integration Guest',
      guestPhoneE164: '+919876543210',
      checkInAt,
      checkOutAt,
      stayRange: null,
      status: 'active',
      deviceLimit: 2,
      routerUsername: 'r101',
      wifiTokenEnc: Buffer.alloc(0),
      wifiTokenKeyId: 1,
      activationCodeHash: sha256('activation-code'),
      activationCodeUsedCount: 1,
      activationExpiresAt: checkOutAt,
      guestSessionsRevokedAt: null,
      routerProvisionedAt: null,
      closedAt: null,
      cancelledAt: null,
      createdBy: null,
      createdAt: new Date(NOW - 60_000),
      updatedAt: new Date(NOW - 60_000),
    },
  };
}

function createGuestRepository(sessions: GuestSessionContext[]): GuestRepository {
  return {
    getLodgeSettings: async () => null,
    activate: async () => ({ ok: false, reason: 'invalid_code' }),
    findSession: async (tokenHash) =>
      sessions.find((session) => session.tokenHash.equals(tokenHash)) ?? null,
    touchSession: async () => undefined,
    revokeSession: async () => undefined,
    listRequests: async () => [],
    createRequest: async () => ({ ok: false, reason: 'stay_ended' }),
  };
}

function createAuthRepository(): AuthRepository {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected auth repository call');
  };
  return {
    findStaffByUsername: unused,
    findStaffById: unused,
    recordFailedLogin: unused,
    clearFailedLogins: unused,
    createSession: unused,
    findSession: async () => null,
    touchSession: async () => undefined,
    revokeSession: async () => undefined,
    updatePassword: unused,
    saveTotpSecret: unused,
    setTotpEnabled: unused,
    createFirstAdmin: unused,
  };
}

function createRealtimeRepository(): RealtimeRepository {
  const notFound = async () => ({ ok: false as const, reason: 'not_found' as const });
  return {
    listCalls: async () => [],
    createCall: async () => ({ ok: false, reason: 'busy' }),
    acceptCall: notFound,
    rejectCall: notFound,
    cancelCall: notFound,
    endCall: notFound,
    markConnected: notFound,
    expireCall: async () => null,
    createCallback: async () => ({ ok: false, reason: 'not_active' }),
  };
}

function testConfig() {
  const key = Buffer.alloc(32, 7).toString('base64');
  return parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://test:test@127.0.0.1/lodgelink',
    APP_ORIGIN,
    TOKEN_ENC_KEY_1: key,
    SESSION_PEPPER: key,
    TURN_SECRET: 't'.repeat(32),
  });
}

async function connectGuest(
  baseUrl: string,
  token: string,
  origin = APP_ORIGIN,
): Promise<{ sid: string; packet: string }> {
  const endpoint = `${baseUrl}/socket.io/`;
  const headers = { origin, 'content-type': 'text/plain;charset=UTF-8' };
  const openResponse = await fetch(`${endpoint}?EIO=4&transport=polling`, { headers });
  const openPacket = await openResponse.text();
  if (!openPacket.startsWith('0')) {
    throw new Error(`Unexpected Engine.IO handshake: ${openPacket}`);
  }
  const { sid } = JSON.parse(openPacket.slice(1)) as { sid: string };
  await fetch(`${endpoint}?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
    method: 'POST',
    headers,
    body: `40/guest,${JSON.stringify({ token })}`,
  });
  const connectResponse = await fetch(
    `${endpoint}?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
    { headers: { origin } },
  );
  return { sid, packet: await connectResponse.text() };
}

async function emitGuestEvent(
  baseUrl: string,
  sid: string,
  event: string,
  payload: unknown,
): Promise<string> {
  const endpoint = `${baseUrl}/socket.io/`;
  const sessionQuery = `?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`;
  const headers = { origin: APP_ORIGIN, 'content-type': 'text/plain;charset=UTF-8' };
  await fetch(`${endpoint}${sessionQuery}`, {
    method: 'POST',
    headers,
    body: `42/guest,${JSON.stringify([event, payload])}`,
  });
  const response = await fetch(`${endpoint}${sessionQuery}`, {
    headers: { origin: APP_ORIGIN },
  });
  return response.text();
}

describe('realtime guest handshake', () => {
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it('enforces the stay window and exact app origin at connection time', async () => {
    const activeSession = makeSession(
      GUEST_TOKENS.valid,
      new Date(NOW - 60_000),
      new Date(NOW + 60 * 60_000),
    );
    const beforeCheckInSession = makeSession(
      GUEST_TOKENS.beforeCheckIn,
      new Date(NOW + 60_000),
      new Date(NOW + 60 * 60_000),
    );
    const afterCheckoutSession = makeSession(
      GUEST_TOKENS.afterCheckout,
      new Date(NOW - 60 * 60_000),
      new Date(NOW),
    );
    const server = createServer();
    const hub = registerRealtimeServer(server, {
      config: testConfig(),
      authRepository: createAuthRepository(),
      guestRepository: createGuestRepository([
        activeSession,
        beforeCheckInSession,
        afterCheckoutSession,
      ]),
      repository: createRealtimeRepository(),
      now: () => NOW,
      reportError: vi.fn(),
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected the realtime test server to listen on a TCP port');
    }
    const baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;

    try {
      const active = await connectGuest(baseUrl, GUEST_TOKENS.valid);
      expect(active.packet).toMatch(/^40\/guest,/);

      const malformedEvent = await emitGuestEvent(baseUrl, active.sid, 'call:request', {
        bookingId: activeSession.bookingId,
      });
      expect(malformedEvent).toContain('"code":"VALIDATION_ERROR"');

      const busyCall = await emitGuestEvent(baseUrl, active.sid, 'call:request', {});
      expect(busyCall).toContain('"call:busy"');
      expect(busyCall).toContain('A call is already active for this stay');

      const beforeCheckIn = await connectGuest(baseUrl, GUEST_TOKENS.beforeCheckIn);
      expect(beforeCheckIn.packet).toContain('"code":"NOT_YET_CHECKED_IN"');

      const afterCheckout = await connectGuest(baseUrl, GUEST_TOKENS.afterCheckout);
      expect(afterCheckout.packet).toContain('"code":"STAY_ENDED"');

      const wrongOrigin = await connectGuest(baseUrl, GUEST_TOKENS.valid, 'https://other.lan');
      expect(wrongOrigin.packet).toContain('"code":"UNAUTHORIZED"');
    } finally {
      await hub.close();
    }
  });
});
