import { describe, expect, it } from 'vitest';
import { ConfigValidationError, parseConfig } from '../src/config.js';

const baseEnvironment = {
  DATABASE_URL: 'postgresql://lodgelink:local-test-password@localhost:5432/lodgelink',
  TOKEN_ENC_KEY_1: Buffer.alloc(32, 1).toString('base64'),
  SESSION_PEPPER: Buffer.alloc(32, 2).toString('base64'),
  TURN_SECRET: Buffer.alloc(32, 3).toString('hex'),
};

describe('server configuration', () => {
  it('parses valid configuration and supplies safe lodge defaults', () => {
    const config = parseConfig(baseEnvironment);

    expect(config).toMatchObject({
      nodeEnv: 'development',
      host: '0.0.0.0',
      port: 3000,
      appOrigin: 'https://lodge.lan',
      portalBaseUrl: 'http://lodge.lan',
      routerMode: 'fake',
      allowFakeRouter: false,
      whatsappMode: 'link',
      timezone: 'Asia/Kolkata',
      tokenEncryptionActiveKeyId: 1,
    });
    expect(config.tokenEncryptionKeys[1]).toEqual(Buffer.alloc(32, 1));
  });

  it('lists missing, placeholder, and malformed secret values clearly', () => {
    expect(() =>
      parseConfig({
        DATABASE_URL: 'postgresql://lodgelink:REPLACE_WITH_RANDOM_PASSWORD@localhost/lodgelink',
        TOKEN_ENC_KEY_1: 'REPLACE_WITH_BASE64_32_BYTE_KEY',
        SESSION_PEPPER: 'invalid',
        TURN_SECRET: 'lodgelink-lan-coturn',
      }),
    ).toThrow(ConfigValidationError);
  });

  it('refuses fake router mode in production unless explicitly allowed', () => {
    expect(() =>
      parseConfig({
        ...baseEnvironment,
        NODE_ENV: 'production',
      }),
    ).toThrow(/ALLOW_FAKE_ROUTER: must be true/);

    expect(
      parseConfig({
        ...baseEnvironment,
        NODE_ENV: 'production',
        ALLOW_FAKE_ROUTER: 'true',
      }).allowFakeRouter,
    ).toBe(true);
  });

  it('requires an HTTPS application origin in production', () => {
    expect(() =>
      parseConfig({
        ...baseEnvironment,
        NODE_ENV: 'production',
        APP_ORIGIN: 'http://lodge.lan',
        ALLOW_FAKE_ROUTER: 'true',
      }),
    ).toThrow(/APP_ORIGIN: must use HTTPS in production/);
  });

  it('requires an encryption key when key id 2 is active', () => {
    expect(() =>
      parseConfig({
        ...baseEnvironment,
        TOKEN_ENC_ACTIVE_KEY_ID: '2',
      }),
    ).toThrow(/TOKEN_ENC_KEY_2: is required/);

    const key2 = Buffer.alloc(32, 4);
    expect(
      parseConfig({
        ...baseEnvironment,
        TOKEN_ENC_KEY_2: key2.toString('base64'),
        TOKEN_ENC_ACTIVE_KEY_ID: '2',
      }).tokenEncryptionKeys[2],
    ).toEqual(key2);
  });

  it('requires a verified HTTPS router configuration in MikroTik mode', () => {
    expect(() =>
      parseConfig({
        ...baseEnvironment,
        ROUTER_MODE: 'mikrotik',
        ROUTER_URL: 'http://192.0.2.1',
      }),
    ).toThrow(/ROUTER_URL/);

    expect(() =>
      parseConfig({
        ...baseEnvironment,
        ROUTER_MODE: 'mikrotik',
        ROUTER_URL: 'https://router.lodge.lan/rest',
        ROUTER_USER: 'router-api',
        ROUTER_PASSWORD: 'local-router-password',
        ROUTER_CA_PATH: './infra/certs/router-ca.pem',
        ROUTER_HOTSPOT_SERVER: 'guest-hotspot',
        ROUTER_HOTSPOT_PROFILE: 'guest-profile',
      }),
    ).toThrow(/ROUTER_URL: must be an HTTPS origin/);
  });

  it('reports all Zod issues through the typed validation error', () => {
    try {
      parseConfig({ ...baseEnvironment, PORT: '0', APP_ORIGIN: 'not-an-origin' });
      throw new Error('Expected invalid configuration');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError);
      expect((error as Error).message).toContain('PORT');
      expect((error as Error).message).toContain('APP_ORIGIN');
    }
  });
});
