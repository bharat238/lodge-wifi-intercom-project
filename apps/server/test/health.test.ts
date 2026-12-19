import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

describe('GET /api/health', () => {
  const app = buildApp();

  afterAll(async () => {
    await app.close();
  });

  it('returns 200 with ok status', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', service: 'server' });
  });

  it('does not expose FakeRouter controls without a test router', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/__test/router/state',
    });

    expect(response.statusCode).toBe(404);
  });
});
