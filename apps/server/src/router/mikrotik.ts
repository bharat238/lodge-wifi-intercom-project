import { request as httpsRequest } from 'node:https';
import type { IncomingMessage } from 'node:http';
import {
  assertRouterUsername,
  containsControlCharacters,
  RouterError,
  type ActiveSession,
  type CreateGuestUserInput,
  type GuestUserState,
  type ProvisionedGuestUserExpectation,
  type RouterCookie,
  type RouterGateway,
  type RouterHealth,
  type RouterHost,
  type VerifyResult,
} from './gateway.js';

const CONNECT_TIMEOUT_MS = 3_000;
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 1_048_576;
const ROUTER_TIME_ZONE = 'Asia/Kolkata';

export interface RouterTransportRequest {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body?: string;
  ca: Buffer;
  rejectUnauthorized: true;
  connectTimeoutMs: number;
  timeoutMs: number;
}

export interface RouterTransportResponse {
  statusCode: number;
  body: string;
}

export type RouterTransport = (request: RouterTransportRequest) => Promise<RouterTransportResponse>;

export interface MikrotikRestGatewayOptions {
  url: string;
  username: string;
  password: string;
  ca: Buffer;
  hotspotServer: string;
  hotspotProfile: string;
  now?: () => Date;
  transport?: RouterTransport;
}

interface RouterRecord {
  [key: string]: unknown;
}

interface ScheduleState {
  id: string;
  startDate: string;
  startTime: string;
  disabled: boolean;
}

export class MikrotikRestGateway implements RouterGateway {
  private readonly baseUrl: URL;
  private readonly authorization: string;
  private readonly now: () => Date;
  private readonly transport: RouterTransport;

  constructor(private readonly options: MikrotikRestGatewayOptions) {
    this.baseUrl = new URL(options.url);
    if (
      this.baseUrl.protocol !== 'https:' ||
      this.baseUrl.username.length > 0 ||
      this.baseUrl.password.length > 0 ||
      this.baseUrl.pathname !== '/' ||
      this.baseUrl.search.length > 0 ||
      this.baseUrl.hash.length > 0
    ) {
      throw new RouterError('unknown', false, 'Router URL must be an HTTPS origin');
    }
    if (options.username.length === 0 || options.username.includes(':')) {
      throw new RouterError('unknown', false, 'Invalid router API username');
    }
    if (
      options.password.length === 0 ||
      containsControlCharacters(options.password) ||
      options.ca.length === 0
    ) {
      throw new RouterError('unknown', false, 'Invalid router connection settings');
    }
    this.authorization = `Basic ${Buffer.from(`${options.username}:${options.password}`).toString('base64')}`;
    this.now = options.now ?? (() => new Date());
    this.transport = options.transport ?? requestOverHttps;
  }

  async ping(): Promise<RouterHealth> {
    const startedAt = performance.now();
    try {
      await this.request('GET', '/system/resource');
      return {
        status: 'online',
        checkedAt: this.now().toISOString(),
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
        message: null,
      };
    } catch (error) {
      if (!(error instanceof RouterError)) {
        throw error;
      }
      return {
        status: 'offline',
        checkedAt: this.now().toISOString(),
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
        message: error.kind,
      };
    }
  }

  async createGuestUser(input: CreateGuestUserInput): Promise<void> {
    assertRouterUsername(input.username);
    validateCreateInput(input);
    if (input.profile !== this.options.hotspotProfile) {
      throw new RouterError('unknown', false, 'Router profile does not match configured profile');
    }

    const body = {
      name: input.username,
      password: input.password,
      server: this.options.hotspotServer,
      profile: this.options.hotspotProfile,
      'limit-uptime': '0',
      comment: input.comment,
      'shared-users': input.sharedUsers,
      disabled: false,
    };
    const existing = await this.getGuestUser(input.username);
    if (existing) {
      if (existing.comment !== input.comment) {
        throw new RouterError('conflict', false, 'Router username belongs to another booking');
      }
      await this.request('PATCH', `/ip/hotspot/user/${encodeURIComponent(existing.id)}`, body);
    } else {
      await this.request('PUT', '/ip/hotspot/user', body);
    }
    await this.setGuestUserExpiry(input.username, input.expiresAt);
  }

  async getGuestUser(username: string): Promise<GuestUserState | null> {
    assertRouterUsername(username);
    const rows = asRows(
      await this.request('GET', '/ip/hotspot/user', undefined, { name: username }),
    );
    const row = rows.find((candidate) => readString(candidate, 'name') === username);
    if (!row) {
      return null;
    }
    return {
      id: requireString(row, '.id'),
      username,
      disabled: readBoolean(row, 'disabled'),
      sharedUsers: readNumber(row, 'shared-users'),
      profile: readString(row, 'profile') ?? '',
      server: readString(row, 'server') ?? '',
      comment: readString(row, 'comment') ?? '',
    };
  }

  async setGuestUserExpiry(username: string, expiresAt: Date): Promise<void> {
    assertRouterUsername(username);
    validateExpiry(expiresAt);
    if (!(await this.getGuestUser(username))) {
      throw new RouterError('not_found', false, 'Router user was not found');
    }
    const schedule = await this.getSchedule(username);
    const scheduleFields = buildScheduleFields(username, expiresAt);
    if (schedule) {
      await this.request(
        'PATCH',
        `/system/scheduler/${encodeURIComponent(schedule.id)}`,
        scheduleFields,
      );
    } else {
      await this.request('PUT', '/system/scheduler', scheduleFields);
    }
  }

  async disableGuestUser(username: string): Promise<void> {
    assertRouterUsername(username);
    const user = await this.getGuestUser(username);
    if (!user || user.disabled) {
      return;
    }
    await this.request('PATCH', `/ip/hotspot/user/${encodeURIComponent(user.id)}`, {
      disabled: true,
    });
  }

  async removeGuestUser(username: string): Promise<void> {
    assertRouterUsername(username);
    const user = await this.getGuestUser(username);
    if (user) {
      await this.deleteRecord(`/ip/hotspot/user/${encodeURIComponent(user.id)}`);
    }
  }

  async removeScheduler(username: string): Promise<void> {
    assertRouterUsername(username);
    const schedule = await this.getSchedule(username);
    if (schedule) {
      await this.deleteRecord(`/system/scheduler/${encodeURIComponent(schedule.id)}`);
    }
  }

  async listActiveSessions(username: string): Promise<ActiveSession[]> {
    assertRouterUsername(username);
    const rows = asRows(
      await this.request('GET', '/ip/hotspot/active', undefined, { user: username }),
    );
    return rows
      .filter((row) => readString(row, 'user') === username)
      .map((row) => ({
        id: requireString(row, '.id'),
        username,
        mac: readString(row, 'mac-address') ?? null,
        ip: readString(row, 'address') ?? null,
      }));
  }

  async dropActiveSessions(username: string): Promise<number> {
    const sessions = await this.listActiveSessions(username);
    await this.deleteRows(sessions, '/ip/hotspot/active');
    return sessions.length;
  }

  async listCookies(username: string): Promise<RouterCookie[]> {
    assertRouterUsername(username);
    const rows = asRows(
      await this.request('GET', '/ip/hotspot/cookie', undefined, { user: username }),
    );
    return rows
      .filter((row) => readString(row, 'user') === username)
      .map((row) => ({
        id: requireString(row, '.id'),
        username,
        mac: readString(row, 'mac-address') ?? null,
      }));
  }

  async dropCookies(username: string): Promise<number> {
    const cookies = await this.listCookies(username);
    await this.deleteRows(cookies, '/ip/hotspot/cookie');
    return cookies.length;
  }

  async listHosts(username?: string): Promise<RouterHost[]> {
    if (username !== undefined) {
      assertRouterUsername(username);
    }
    const rows = asRows(await this.request('GET', '/ip/hotspot/host'));
    return rows
      .filter((row) => username === undefined || readString(row, 'user') === username)
      .map((row) => ({
        id: requireString(row, '.id'),
        username: readString(row, 'user') ?? null,
        mac: readString(row, 'mac-address') ?? null,
        ip: readString(row, 'address') ?? null,
      }));
  }

  async dropHosts(username: string): Promise<number> {
    const hosts = await this.listHosts(username);
    await this.deleteRows(hosts, '/ip/hotspot/host');
    return hosts.length;
  }

  async verifyClean(username: string): Promise<VerifyResult> {
    assertRouterUsername(username);
    const [user, sessions, cookies, hosts, schedule] = await Promise.all([
      this.getGuestUser(username),
      this.listActiveSessions(username),
      this.listCookies(username),
      this.listHosts(username),
      this.getSchedule(username),
    ]);
    const problems: string[] = [];
    if (user) {
      problems.push('user exists');
    }
    if (sessions.length > 0) {
      problems.push('session active');
    }
    if (cookies.length > 0) {
      problems.push('cookie present');
    }
    if (hosts.length > 0) {
      problems.push('host entry');
    }
    if (schedule) {
      problems.push('scheduler present');
    }
    return { ok: problems.length === 0, problems };
  }

  async verifyProvisioned(
    username: string,
    expected: ProvisionedGuestUserExpectation,
  ): Promise<VerifyResult> {
    assertRouterUsername(username);
    const [user, schedule] = await Promise.all([
      this.getGuestUser(username),
      this.getSchedule(username),
    ]);
    const problems: string[] = [];
    if (!user) {
      problems.push('user missing');
      return { ok: false, problems };
    }
    if (user.disabled) {
      problems.push('user disabled');
    }
    if (user.sharedUsers !== expected.sharedUsers) {
      problems.push('shared users mismatch');
    }
    if (user.profile !== expected.profile) {
      problems.push('profile mismatch');
    }
    if (user.comment !== expected.comment) {
      problems.push('comment mismatch');
    }
    if (user.server !== this.options.hotspotServer) {
      problems.push('hotspot server mismatch');
    }
    if (!schedule || schedule.disabled) {
      problems.push('expiry scheduler missing or disabled');
    } else {
      const expectedFields = formatRouterDateTime(expected.expiresAt);
      if (schedule.startDate !== expectedFields.startDate) {
        problems.push('expiry date mismatch');
      }
      if (schedule.startTime !== expectedFields.startTime) {
        problems.push('expiry time mismatch');
      }
    }
    return { ok: problems.length === 0, problems };
  }

  private async getSchedule(username: string): Promise<ScheduleState | null> {
    const rows = asRows(
      await this.request('GET', '/system/scheduler', undefined, {
        name: schedulerName(username),
      }),
    );
    const row = rows.find((candidate) => readString(candidate, 'name') === schedulerName(username));
    if (!row) {
      return null;
    }
    return {
      id: requireString(row, '.id'),
      startDate: readString(row, 'start-date') ?? '',
      startTime: readString(row, 'start-time') ?? '',
      disabled: readBoolean(row, 'disabled'),
    };
  }

  private async deleteRows(rows: Array<{ id: string }>, endpoint: string): Promise<void> {
    for (const row of rows) {
      await this.deleteRecord(`${endpoint}/${encodeURIComponent(row.id)}`);
    }
  }

  private async deleteRecord(path: string): Promise<void> {
    try {
      await this.request('DELETE', path);
    } catch (error) {
      if (error instanceof RouterError && error.kind === 'not_found') {
        return;
      }
      throw error;
    }
  }

  private async request(
    method: string,
    path: string,
    body?: Record<string, unknown>,
    query?: Record<string, string>,
  ): Promise<unknown> {
    const url = new URL(`/rest${path}`, this.baseUrl);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        url.searchParams.set(key, value);
      }
    }
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: this.authorization,
    };
    let serializedBody: string | undefined;
    if (body) {
      headers['content-type'] = 'application/json';
      serializedBody = JSON.stringify(body);
    }
    let response: RouterTransportResponse;
    try {
      response = await this.transport({
        url,
        method,
        headers,
        ...(serializedBody === undefined ? {} : { body: serializedBody }),
        ca: this.options.ca,
        rejectUnauthorized: true,
        connectTimeoutMs: CONNECT_TIMEOUT_MS,
        timeoutMs: REQUEST_TIMEOUT_MS,
      });
    } catch (error) {
      if (error instanceof RouterError) {
        throw error;
      }
      throw mapTransportError(error);
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw mapStatusError(response.statusCode);
    }
    if (!response.body) {
      return null;
    }
    try {
      return JSON.parse(response.body) as unknown;
    } catch (error) {
      throw new RouterError('unknown', false, 'Router returned an invalid response', {
        cause: error,
      });
    }
  }
}

function requestOverHttps(input: RouterTransportRequest): Promise<RouterTransportResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let responseBytes = 0;
    const chunks: Buffer[] = [];
    let connectTimer: NodeJS.Timeout | undefined;
    const request = httpsRequest(input.url, {
      method: input.method,
      headers: input.headers,
      ca: input.ca,
      rejectUnauthorized: input.rejectUnauthorized,
      servername: input.url.hostname,
    });
    const requestTimer = setTimeout(
      () => request.destroy(new RouterError('unreachable', true, 'Router request timed out')),
      input.timeoutMs,
    );
    const cleanup = () => {
      if (connectTimer) {
        clearTimeout(connectTimer);
      }
      clearTimeout(requestTimer);
    };
    const fail = (error: unknown) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(error);
      }
    };
    request.on('response', (response) => {
      collectResponse(response, chunks, (chunkLength) => {
        responseBytes += chunkLength;
        if (responseBytes > MAX_RESPONSE_BYTES) {
          request.destroy(new RouterError('unknown', false, 'Router response exceeded size limit'));
        }
      });
      response.on('end', () => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve({
          statusCode: response.statusCode ?? 0,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
      response.on('error', fail);
    });
    request.on('socket', (socket) => {
      connectTimer = setTimeout(
        () => request.destroy(new RouterError('unreachable', true, 'Router connection timed out')),
        input.connectTimeoutMs,
      );
      socket.once('secureConnect', () => {
        if (connectTimer) {
          clearTimeout(connectTimer);
        }
      });
    });
    request.on('error', fail);
    if (input.body !== undefined) {
      request.write(input.body);
    }
    request.end();
  });
}

function collectResponse(
  response: IncomingMessage,
  chunks: Buffer[],
  onChunk: (length: number) => void,
): void {
  response.on('data', (chunk: Buffer | string) => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    chunks.push(buffer);
    onChunk(buffer.length);
  });
}

function mapStatusError(statusCode: number): RouterError {
  if (statusCode === 401 || statusCode === 403) {
    return new RouterError('auth', false, 'Router authentication failed');
  }
  if (statusCode === 404) {
    return new RouterError('not_found', false, 'Router resource was not found');
  }
  if (statusCode === 409) {
    return new RouterError('conflict', false, 'Router resource conflicts with current state');
  }
  if (statusCode === 408 || statusCode === 429 || statusCode >= 500) {
    return new RouterError('unreachable', true, 'Router request failed temporarily');
  }
  return new RouterError('unknown', false, 'Router rejected the request');
}

function mapTransportError(error: unknown): RouterError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';
  if (
    [
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'ENOTFOUND',
    ].includes(code)
  ) {
    return new RouterError('unreachable', true, 'Router is unreachable', { cause: error });
  }
  return new RouterError('unknown', false, 'Router transport failed', { cause: error });
}

function asRows(value: unknown): RouterRecord[] {
  if (value === null || value === undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    return value.filter(isRouterRecord);
  }
  if (isRouterRecord(value)) {
    return [value];
  }
  throw new RouterError('unknown', false, 'Router returned an invalid resource list');
}

function isRouterRecord(value: unknown): value is RouterRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(record: RouterRecord, key: string): string | undefined {
  const value = record[key];
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return String(value);
  }
  return undefined;
}

function requireString(record: RouterRecord, key: string): string {
  const value = readString(record, key);
  if (!value) {
    throw new RouterError('unknown', false, 'Router response is missing an identifier');
  }
  return value;
}

function readBoolean(record: RouterRecord, key: string): boolean {
  const value = record[key];
  return value === true || value === 'true';
}

function readNumber(record: RouterRecord, key: string): number {
  const value = record[key];
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(number)) {
    throw new RouterError('unknown', false, 'Router response has an invalid numeric field');
  }
  return number;
}

function validateCreateInput(input: CreateGuestUserInput): void {
  if (
    input.password.length === 0 ||
    input.password.length > 128 ||
    containsControlCharacters(input.password)
  ) {
    throw new RouterError('unknown', false, 'Invalid router password');
  }
  if (!Number.isInteger(input.sharedUsers) || input.sharedUsers < 1 || input.sharedUsers > 5) {
    throw new RouterError('unknown', false, 'Invalid shared user limit');
  }
  if (!input.profile || !input.comment || input.comment.length > 128) {
    throw new RouterError('unknown', false, 'Invalid router user settings');
  }
  validateExpiry(input.expiresAt);
}

function validateExpiry(expiresAt: Date): void {
  if (!Number.isFinite(expiresAt.getTime())) {
    throw new RouterError('unknown', false, 'Invalid router expiry');
  }
}

function schedulerName(username: string): string {
  return `ll-exp-${username}`;
}

function buildScheduleFields(username: string, expiresAt: Date): Record<string, unknown> {
  const formatted = formatRouterDateTime(expiresAt);
  const onEvent = [
    `/ip hotspot user disable [find name="${username}"]`,
    `/ip hotspot active remove [find user="${username}"]`,
    `/ip hotspot cookie remove [find user="${username}"]`,
    `/ip hotspot user remove [find name="${username}"]`,
  ].join('; ');
  return {
    name: schedulerName(username),
    'start-date': formatted.startDate,
    'start-time': formatted.startTime,
    interval: '0s',
    'on-event': onEvent,
    policy: 'read,write,policy,test',
    disabled: false,
  };
}

function formatRouterDateTime(date: Date): { startDate: string; startTime: string } {
  validateExpiry(date);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ROUTER_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const month = values.get('month');
  const day = values.get('day');
  const year = values.get('year');
  const hour = values.get('hour');
  const minute = values.get('minute');
  const second = values.get('second');
  if (!month || !day || !year || !hour || !minute || !second) {
    throw new RouterError('unknown', false, 'Router expiry could not be formatted');
  }
  return {
    startDate: `${month}/${day}/${year}`,
    startTime: `${hour}:${minute}:${second}`,
  };
}
