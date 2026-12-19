import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';
import { createRouterGateway } from '../src/router/factory.js';
import { FakeRouterGateway } from '../src/router/fake.js';
import { RouterError } from '../src/router/gateway.js';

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

describe('FakeRouterGateway', () => {
  it('uses the fake implementation for the configured default mode', () => {
    const config = parseConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
      TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
      SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
      TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
    });

    expect(createRouterGateway(config)).toBeInstanceOf(FakeRouterGateway);
  });

  it('creates users idempotently and verifies the expiry and user limits', async () => {
    const router = new FakeRouterGateway({ now: () => now });
    await router.createGuestUser(guest);
    await router.createGuestUser(guest);

    expect(await router.getGuestUser(guest.username)).toMatchObject({
      username: guest.username,
      disabled: false,
      sharedUsers: 2,
      profile: guest.profile,
      comment: guest.comment,
    });
    expect(
      await router.verifyProvisioned(guest.username, {
        sharedUsers: guest.sharedUsers,
        profile: guest.profile,
        comment: guest.comment,
        expiresAt,
      }),
    ).toEqual({ ok: true, problems: [] });
    await expect(
      router.simulateLogin({ username: guest.username, password: guest.password }),
    ).resolves.toBe(true);
    await expect(
      router.simulateLogin({ username: guest.username, password: 'incorrect' }),
    ).resolves.toBe(false);
  });

  it('drops sessions, cookies, hosts, user and scheduler before confirming clean state', async () => {
    const router = new FakeRouterGateway({ now: () => now });
    router.duplicateCookie(true);
    await router.createGuestUser(guest);
    await router.simulateLogin({ username: guest.username, password: guest.password });

    expect(await router.dropActiveSessions(guest.username)).toBe(1);
    expect(await router.dropCookies(guest.username)).toBe(2);
    expect(await router.dropHosts(guest.username)).toBe(1);
    await router.disableGuestUser(guest.username);
    await router.disableGuestUser(guest.username);
    await router.removeGuestUser(guest.username);
    await router.removeGuestUser(guest.username);
    await router.removeScheduler(guest.username);
    await router.removeScheduler(guest.username);
    await expect(router.verifyClean(guest.username)).resolves.toEqual({ ok: true, problems: [] });
  });

  it('reports a dirty read-back when an active session survives user removal', async () => {
    const router = new FakeRouterGateway({ now: () => now });
    await router.createGuestUser(guest);
    await router.simulateLogin({ username: guest.username, password: guest.password });
    await router.dropActiveSessions(guest.username);
    await router.dropCookies(guest.username);
    await router.dropHosts(guest.username);
    router.leaveSessionAfterRemove(true);
    await router.removeGuestUser(guest.username);
    await router.removeScheduler(guest.username);

    await expect(router.verifyClean(guest.username)).resolves.toEqual({
      ok: false,
      problems: ['session active'],
    });
  });

  it('supports time travel, injected failures, offline health and username validation', async () => {
    let clock = new Date('2026-12-15T05:29:59.000Z');
    const router = new FakeRouterGateway({ now: () => clock });
    await router.createGuestUser(guest);
    await expect(
      router.simulateLogin({ username: guest.username, password: guest.password }),
    ).resolves.toBe(true);
    clock = new Date(expiresAt.getTime() + 1);
    await expect(
      router.simulateLogin({ username: guest.username, password: guest.password }),
    ).resolves.toBe(false);

    router.failNext('getGuestUser');
    await expect(router.getGuestUser(guest.username)).rejects.toMatchObject({
      kind: 'unreachable',
      retryable: true,
    });
    router.offline(true);
    await expect(router.ping()).resolves.toMatchObject({ status: 'offline' });
    await expect(router.listCookies(guest.username)).rejects.toBeInstanceOf(RouterError);
    await expect(router.getGuestUser('r-invalid!')).rejects.toMatchObject({
      kind: 'unknown',
      retryable: false,
    });
  });
});
