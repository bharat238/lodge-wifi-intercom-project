import { describe, expect, it } from 'vitest';
import {
  MikrotikRestGateway,
  type RouterTransportRequest,
  type RouterTransportResponse,
} from '../src/router/mikrotik.js';
import { RouterError } from '../src/router/gateway.js';

const baseUrl = 'https://router.test';
const ca = Buffer.from('test CA certificate');
const now = new Date('2026-12-14T12:00:00.000Z');
const expiresAt = new Date('2026-12-15T05:30:00.000Z');
const guest = {
  username: 'r101',
  password: '23456789AB',
  sharedUsers: 2,
  profile: 'guest-profile',
  comment: 'LL:booking-123',
  expiresAt,
};

interface MockRecord {
  [key: string]: unknown;
}

class MockRouterRestServer {
  readonly requests: RouterTransportRequest[] = [];
  readonly users = new Map<string, MockRecord>();
  readonly active = new Map<string, MockRecord>();
  readonly cookies = new Map<string, MockRecord>();
  readonly hosts = new Map<string, MockRecord>();
  readonly schedulers = new Map<string, MockRecord>();
  nextStatus: number | null = null;
  transportFailure: Error | null = null;

  readonly transport = async (
    request: RouterTransportRequest,
  ): Promise<RouterTransportResponse> => {
    this.requests.push(request);
    expect(request.rejectUnauthorized).toBe(true);
    expect(request.ca).toEqual(ca);
    expect(request.connectTimeoutMs).toBe(3_000);
    expect(request.timeoutMs).toBe(8_000);
    expect(request.headers.authorization).toBe(
      `Basic ${Buffer.from('router-api:router-password-value').toString('base64')}`,
    );
    if (this.transportFailure) {
      const error = this.transportFailure;
      this.transportFailure = null;
      throw error;
    }
    if (this.nextStatus !== null) {
      const statusCode = this.nextStatus;
      this.nextStatus = null;
      return { statusCode, body: '' };
    }

    const url = request.url;
    const path = url.pathname.replace('/rest', '');
    const body = request.body ? (JSON.parse(request.body) as MockRecord) : {};
    if (request.method === 'GET' && path === '/system/resource') {
      return ok({});
    }
    if (path === '/ip/hotspot/user') {
      if (request.method === 'GET') {
        return ok(
          [...this.users.values()].filter((row) => row.name === url.searchParams.get('name')),
        );
      }
      if (request.method === 'PUT') {
        const name = stringField(body, 'name');
        if (this.users.has(name)) {
          return response(409);
        }
        this.users.set(name, { '.id': '*1', ...body, disabled: false });
        return ok(null);
      }
    }
    if (path.startsWith('/ip/hotspot/user/')) {
      const id = decodeURIComponent(path.slice('/ip/hotspot/user/'.length));
      const row = [...this.users.values()].find((user) => user['.id'] === id);
      if (request.method === 'PATCH' && row) {
        Object.assign(row, body);
        return ok(null);
      }
      if (request.method === 'DELETE' && row) {
        this.users.delete(stringField(row, 'name'));
        return ok(null);
      }
      return response(404);
    }
    if (path === '/system/scheduler') {
      if (request.method === 'GET') {
        return ok(
          [...this.schedulers.values()].filter((row) => row.name === url.searchParams.get('name')),
        );
      }
      if (request.method === 'PUT') {
        this.schedulers.set(stringField(body, 'name'), { '.id': '*2', ...body });
        return ok(null);
      }
    }
    if (path.startsWith('/system/scheduler/')) {
      const id = decodeURIComponent(path.slice('/system/scheduler/'.length));
      const row = [...this.schedulers.values()].find((schedule) => schedule['.id'] === id);
      if (request.method === 'PATCH' && row) {
        Object.assign(row, body);
        return ok(null);
      }
      if (request.method === 'DELETE' && row) {
        this.schedulers.delete(stringField(row, 'name'));
        return ok(null);
      }
      return response(404);
    }
    if (path === '/ip/hotspot/active') {
      if (request.method === 'GET') {
        return ok(
          [...this.active.values()].filter((row) => row.user === url.searchParams.get('user')),
        );
      }
    }
    if (path.startsWith('/ip/hotspot/active/') && request.method === 'DELETE') {
      const id = decodeURIComponent(path.slice('/ip/hotspot/active/'.length));
      this.active.delete(id);
      return ok(null);
    }
    if (path === '/ip/hotspot/cookie' && request.method === 'GET') {
      return ok(
        [...this.cookies.values()].filter((row) => row.user === url.searchParams.get('user')),
      );
    }
    if (path.startsWith('/ip/hotspot/cookie/') && request.method === 'DELETE') {
      const id = decodeURIComponent(path.slice('/ip/hotspot/cookie/'.length));
      this.cookies.delete(id);
      return ok(null);
    }
    if (path === '/ip/hotspot/host' && request.method === 'GET') {
      return ok([...this.hosts.values()]);
    }
    if (path.startsWith('/ip/hotspot/host/') && request.method === 'DELETE') {
      const id = decodeURIComponent(path.slice('/ip/hotspot/host/'.length));
      this.hosts.delete(id);
      return ok(null);
    }
    return response(404);
  };
}

function createGateway(server: MockRouterRestServer): MikrotikRestGateway {
  return new MikrotikRestGateway({
    url: baseUrl,
    username: 'router-api',
    password: 'router-password-value',
    ca,
    hotspotServer: 'guest-hotspot',
    hotspotProfile: 'guest-profile',
    now: () => now,
    transport: server.transport,
  });
}

describe('MikrotikRestGateway', () => {
  it('provisions idempotently, installs an expiry backstop and confirms router state', async () => {
    const server = new MockRouterRestServer();
    const gateway = createGateway(server);

    await gateway.createGuestUser(guest);
    await gateway.createGuestUser(guest);

    expect(server.users.get(guest.username)).toMatchObject({
      name: guest.username,
      password: guest.password,
      server: 'guest-hotspot',
      profile: guest.profile,
      'limit-uptime': '0',
      'shared-users': 2,
      disabled: false,
    });
    expect(server.schedulers.get('ll-exp-r101')).toMatchObject({
      'start-date': 'Dec/15/2026',
      'start-time': '11:00:00',
      interval: '0s',
    });
    expect(
      await gateway.verifyProvisioned(guest.username, {
        sharedUsers: guest.sharedUsers,
        profile: guest.profile,
        comment: guest.comment,
        expiresAt,
      }),
    ).toEqual({ ok: true, problems: [] });
    expect(server.requests.some((request) => request.method === 'PATCH')).toBe(true);
    expect(server.requests.every((request) => request.url.origin === baseUrl)).toBe(true);
    expect(server.requests.every((request) => request.url.pathname.startsWith('/rest/'))).toBe(
      true,
    );
  });

  it('removes active state and confirms clean only after scheduler and user removal', async () => {
    const server = new MockRouterRestServer();
    server.active.set('*3', { '.id': '*3', user: guest.username, address: '192.0.2.3' });
    server.cookies.set('*4', {
      '.id': '*4',
      user: guest.username,
      'mac-address': '02:00:00:00:00:04',
    });
    server.hosts.set('*5', { '.id': '*5', user: guest.username, address: '192.0.2.5' });
    const gateway = createGateway(server);
    await gateway.createGuestUser(guest);

    expect(await gateway.dropActiveSessions(guest.username)).toBe(1);
    expect(await gateway.dropCookies(guest.username)).toBe(1);
    expect(await gateway.dropHosts(guest.username)).toBe(1);
    await gateway.disableGuestUser(guest.username);
    await gateway.removeGuestUser(guest.username);
    await gateway.removeScheduler(guest.username);
    await expect(gateway.verifyClean(guest.username)).resolves.toEqual({ ok: true, problems: [] });
  });

  it('validates generated usernames before any router request', async () => {
    const server = new MockRouterRestServer();
    const gateway = createGateway(server);

    await expect(gateway.getGuestUser('r101;remove-all')).rejects.toMatchObject({
      kind: 'unknown',
      retryable: false,
    });
    expect(server.requests).toHaveLength(0);
  });

  it('does not replace a router user owned by a different booking', async () => {
    const server = new MockRouterRestServer();
    server.users.set(guest.username, {
      '.id': '*9',
      name: guest.username,
      password: 'old-token',
      server: 'guest-hotspot',
      profile: guest.profile,
      comment: 'LL:another-booking',
      'shared-users': guest.sharedUsers,
      disabled: false,
    });
    const gateway = createGateway(server);

    await expect(gateway.createGuestUser(guest)).rejects.toMatchObject({
      kind: 'conflict',
      retryable: false,
    });
    expect(server.users.get(guest.username)?.password).toBe('old-token');
    expect(server.requests.some((request) => request.method === 'PATCH')).toBe(false);
  });

  it('maps authentication and network failures without exposing credentials', async () => {
    const server = new MockRouterRestServer();
    const gateway = createGateway(server);
    server.nextStatus = 403;
    await expect(gateway.getGuestUser(guest.username)).rejects.toMatchObject({
      kind: 'auth',
      retryable: false,
      message: 'Router authentication failed',
    });

    server.transportFailure = Object.assign(new Error('socket refused'), {
      code: 'ECONNREFUSED',
    });
    await expect(gateway.getGuestUser(guest.username)).rejects.toMatchObject({
      kind: 'unreachable',
      retryable: true,
      message: 'Router is unreachable',
    });
  });

  it('rejects router URLs with credentials or a non-origin path', () => {
    expect(
      () =>
        new MikrotikRestGateway({
          url: 'https://user:pass@router.test/rest',
          username: 'router-api',
          password: 'router-password-value',
          ca,
          hotspotServer: 'guest-hotspot',
          hotspotProfile: 'guest-profile',
        }),
    ).toThrow(RouterError);
  });
});

function response(statusCode: number): RouterTransportResponse {
  return { statusCode, body: '' };
}

function ok(value: unknown): RouterTransportResponse {
  return {
    statusCode: 200,
    body: value === null ? '' : JSON.stringify(value),
  };
}

function stringField(record: MockRecord, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') {
    throw new Error(`Missing mock field ${key}`);
  }
  return value;
}
