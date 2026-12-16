import { randomUUID } from 'node:crypto';
import type { RouterHealthStatus } from '@lodgelink/shared';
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

export const FAKE_ROUTER_OPERATIONS = [
  'ping',
  'createGuestUser',
  'getGuestUser',
  'setGuestUserExpiry',
  'disableGuestUser',
  'removeGuestUser',
  'removeScheduler',
  'listActiveSessions',
  'dropActiveSessions',
  'listCookies',
  'dropCookies',
  'listHosts',
  'dropHosts',
  'verifyClean',
  'verifyProvisioned',
  'simulateLogin',
] as const;

export type FakeRouterOperation = (typeof FAKE_ROUTER_OPERATIONS)[number];

interface FakeRouterUser extends GuestUserState {
  password: string;
}

interface FakeRouterOptions {
  now?: () => Date;
  slowMs?: number;
  server?: string;
}

export interface FakeRouterSnapshot {
  users: GuestUserState[];
  activeSessions: ActiveSession[];
  cookies: RouterCookie[];
  hosts: RouterHost[];
  schedulers: Array<{ username: string; expiresAt: string }>;
}

export class FakeRouterGateway implements RouterGateway {
  private readonly users = new Map<string, FakeRouterUser>();
  private readonly sessions = new Map<string, ActiveSession>();
  private readonly cookies = new Map<string, RouterCookie>();
  private readonly hosts = new Map<string, RouterHost>();
  private readonly schedulers = new Map<string, Date>();
  private readonly failures = new Map<FakeRouterOperation, Error>();
  private readonly now: () => Date;
  private readonly server: string;
  private isOffline = false;
  private slowMs: number;
  private preserveSessionOnRemove = false;
  private createDuplicateCookies = false;

  constructor(options: FakeRouterOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.slowMs = options.slowMs ?? 0;
    this.server = options.server ?? 'guest';
  }

  failNext(operation: FakeRouterOperation, error?: Error): void {
    this.failures.set(
      operation,
      error ?? new RouterError('unreachable', true, 'Injected router failure'),
    );
  }

  offline(value: boolean): void {
    this.isOffline = value;
  }

  setSlowMs(value: number): void {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError('slowMs must be a non-negative number');
    }
    this.slowMs = value;
  }

  leaveSessionAfterRemove(value: boolean): void {
    this.preserveSessionOnRemove = value;
  }

  duplicateCookie(value: boolean): void {
    this.createDuplicateCookies = value;
  }

  snapshot(): FakeRouterSnapshot {
    return {
      users: [...this.users.values()].map(publicUser),
      activeSessions: [...this.sessions.values()],
      cookies: [...this.cookies.values()],
      hosts: [...this.hosts.values()],
      schedulers: [...this.schedulers.entries()].map(([username, expiresAt]) => ({
        username,
        expiresAt: expiresAt.toISOString(),
      })),
    };
  }

  async simulateLogin(input: {
    username: string;
    password: string;
    mac?: string;
    ip?: string;
  }): Promise<boolean> {
    assertRouterUsername(input.username);
    await this.before('simulateLogin');
    const user = this.users.get(input.username);
    if (
      !user ||
      user.disabled ||
      user.password !== input.password ||
      (this.schedulers.get(input.username)?.getTime() ?? Number.POSITIVE_INFINITY) <=
        this.now().getTime()
    ) {
      return false;
    }

    const mac = input.mac ?? '02:00:00:00:00:01';
    const ip = input.ip ?? '192.0.2.10';
    const sessionId = randomUUID();
    this.sessions.set(sessionId, { id: sessionId, username: input.username, mac, ip });
    const cookieCount = this.createDuplicateCookies ? 2 : 1;
    for (let index = 0; index < cookieCount; index += 1) {
      const cookieId = randomUUID();
      this.cookies.set(cookieId, { id: cookieId, username: input.username, mac });
    }
    const hostId = randomUUID();
    this.hosts.set(hostId, { id: hostId, username: input.username, mac, ip });
    return true;
  }

  async ping(): Promise<RouterHealth> {
    const startedAt = performance.now();
    try {
      await this.before('ping');
    } catch (error) {
      if (!(error instanceof RouterError)) {
        throw error;
      }
      return {
        status: 'offline',
        checkedAt: this.now().toISOString(),
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
        message: error.message,
      };
    }
    const status: RouterHealthStatus = 'online';
    return {
      status,
      checkedAt: this.now().toISOString(),
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      message: null,
    };
  }

  async createGuestUser(input: CreateGuestUserInput): Promise<void> {
    assertRouterUsername(input.username);
    validateCreateInput(input);
    await this.before('createGuestUser');
    const previous = this.users.get(input.username);
    this.users.set(input.username, {
      id: previous?.id ?? randomUUID(),
      username: input.username,
      password: input.password,
      sharedUsers: input.sharedUsers,
      profile: input.profile,
      server: previous?.server ?? this.server,
      comment: input.comment,
      disabled: false,
    });
    this.schedulers.set(input.username, new Date(input.expiresAt));
  }

  async getGuestUser(username: string): Promise<GuestUserState | null> {
    assertRouterUsername(username);
    await this.before('getGuestUser');
    const user = this.users.get(username);
    return user ? publicUser(user) : null;
  }

  async setGuestUserExpiry(username: string, expiresAt: Date): Promise<void> {
    assertRouterUsername(username);
    validateExpiry(expiresAt);
    await this.before('setGuestUserExpiry');
    if (!this.users.has(username)) {
      throw new RouterError('not_found', false, 'Router user was not found');
    }
    this.schedulers.set(username, new Date(expiresAt));
  }

  async disableGuestUser(username: string): Promise<void> {
    assertRouterUsername(username);
    await this.before('disableGuestUser');
    const user = this.users.get(username);
    if (user) {
      user.disabled = true;
    }
  }

  async removeGuestUser(username: string): Promise<void> {
    assertRouterUsername(username);
    await this.before('removeGuestUser');
    this.users.delete(username);
    if (this.preserveSessionOnRemove) {
      const id = randomUUID();
      this.sessions.set(id, { id, username, mac: '02:00:00:00:00:02', ip: '192.0.2.11' });
    }
  }

  async removeScheduler(username: string): Promise<void> {
    assertRouterUsername(username);
    await this.before('removeScheduler');
    this.schedulers.delete(username);
  }

  async listActiveSessions(username: string): Promise<ActiveSession[]> {
    assertRouterUsername(username);
    await this.before('listActiveSessions');
    return [...this.sessions.values()].filter((session) => session.username === username);
  }

  async dropActiveSessions(username: string): Promise<number> {
    assertRouterUsername(username);
    await this.before('dropActiveSessions');
    let removed = 0;
    for (const [id, session] of this.sessions) {
      if (session.username === username) {
        this.sessions.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  async listCookies(username: string): Promise<RouterCookie[]> {
    assertRouterUsername(username);
    await this.before('listCookies');
    return [...this.cookies.values()].filter((cookie) => cookie.username === username);
  }

  async dropCookies(username: string): Promise<number> {
    assertRouterUsername(username);
    await this.before('dropCookies');
    let removed = 0;
    for (const [id, cookie] of this.cookies) {
      if (cookie.username === username) {
        this.cookies.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  async listHosts(username?: string): Promise<RouterHost[]> {
    if (username !== undefined) {
      assertRouterUsername(username);
    }
    await this.before('listHosts');
    return [...this.hosts.values()].filter(
      (host) => username === undefined || host.username === username,
    );
  }

  async dropHosts(username: string): Promise<number> {
    assertRouterUsername(username);
    await this.before('dropHosts');
    let removed = 0;
    for (const [id, host] of this.hosts) {
      if (host.username === username) {
        this.hosts.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  async verifyClean(username: string): Promise<VerifyResult> {
    assertRouterUsername(username);
    await this.before('verifyClean');
    const problems: string[] = [];
    if (this.users.has(username)) {
      problems.push('user exists');
    }
    if ([...this.sessions.values()].some((session) => session.username === username)) {
      problems.push('session active');
    }
    if ([...this.cookies.values()].some((cookie) => cookie.username === username)) {
      problems.push('cookie present');
    }
    if ([...this.hosts.values()].some((host) => host.username === username)) {
      problems.push('host entry');
    }
    if (this.schedulers.has(username)) {
      problems.push('scheduler present');
    }
    return { ok: problems.length === 0, problems };
  }

  async verifyProvisioned(
    username: string,
    expected: ProvisionedGuestUserExpectation,
  ): Promise<VerifyResult> {
    assertRouterUsername(username);
    await this.before('verifyProvisioned');
    const user = this.users.get(username);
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
    if (user.server !== this.server) {
      problems.push('hotspot server mismatch');
    }
    if (this.schedulers.get(username)?.getTime() !== expected.expiresAt.getTime()) {
      problems.push('expiry scheduler mismatch');
    }
    return { ok: problems.length === 0, problems };
  }

  private async before(operation: FakeRouterOperation): Promise<void> {
    const failure = this.failures.get(operation);
    if (failure) {
      this.failures.delete(operation);
      throw failure;
    }
    if (this.isOffline) {
      throw new RouterError('unreachable', true, 'Fake router is offline');
    }
    if (this.slowMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, this.slowMs));
    }
  }
}

function publicUser(user: FakeRouterUser): GuestUserState {
  return {
    id: user.id,
    username: user.username,
    disabled: user.disabled,
    sharedUsers: user.sharedUsers,
    profile: user.profile,
    server: user.server,
    comment: user.comment,
  };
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
