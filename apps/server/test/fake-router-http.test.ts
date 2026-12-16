import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeRouterGateway } from '../src/router/fake.js';
import { registerFakeRouterTestRoutes } from '../src/router/test-routes.js';

const guest = {
  username: 'r101',
  password: '23456789AB',
  sharedUsers: 2,
  profile: 'guest-profile',
  comment: 'LL:booking-123',
  expiresAt: new Date('2026-12-15T05:30:00.000Z'),
};

describe('test-only FakeRouter routes', () => {
  const apps: Array<ReturnType<typeof Fastify>> = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it('validates controls, simulates a hotspot login and exposes no password in state', async () => {
    const app = Fastify({ logger: false });
    const router = new FakeRouterGateway({ now: () => new Date('2026-12-14T12:00:00.000Z') });
    apps.push(app);
    registerFakeRouterTestRoutes(app, router, 'test');
    await router.createGuestUser(guest);

    const invalidControl = await app.inject({
      method: 'POST',
      url: '/__test/router/control',
      payload: { unknown: true },
    });
    expect(invalidControl.statusCode).toBe(422);

    const control = await app.inject({
      method: 'POST',
      url: '/__test/router/control',
      payload: { duplicateCookie: true },
    });
    expect(control.statusCode).toBe(204);

    const invalidLogin = await app.inject({
      method: 'POST',
      url: '/__test/router/login',
      payload: { username: 'r101;bad', password: guest.password },
    });
    expect(invalidLogin.statusCode).toBe(422);

    const login = await app.inject({
      method: 'POST',
      url: '/__test/router/login',
      payload: { username: guest.username, password: guest.password },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json()).toEqual({ authenticated: true });

    const state = await app.inject({ method: 'GET', url: '/__test/router/state' });
    expect(state.statusCode).toBe(200);
    expect(state.json()).toMatchObject({
      users: [{ username: guest.username }],
      activeSessions: [{ username: guest.username }],
      cookies: [{ username: guest.username }, { username: guest.username }],
      hosts: [{ username: guest.username }],
    });
    expect(JSON.stringify(state.json())).not.toContain(guest.password);
  });

  it('refuses registration outside test mode', async () => {
    const app = Fastify({ logger: false });
    apps.push(app);

    expect(() => registerFakeRouterTestRoutes(app, new FakeRouterGateway(), 'development')).toThrow(
      /only be registered in test mode/,
    );
  });
});
