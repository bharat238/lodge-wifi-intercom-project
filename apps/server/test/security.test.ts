import * as crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptToken,
  encryptToken,
  hashPassword,
  randomCode,
  randomToken,
  safeEqual,
  sha256,
  turnCredentials,
  verifyPassword,
} from '../src/security/crypto.js';

describe('security crypto primitives', () => {
  it('generates codes from the unambiguous alphabet and opaque random tokens', () => {
    const code = randomCode(8);
    const token = randomToken();

    expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(randomCode(8)).not.toBe(randomCode(8));
  });

  it('rejects invalid random value sizes', () => {
    expect(() => randomCode(0)).toThrow('Code length');
    expect(() => randomToken(15)).toThrow('Token byte length');
  });

  it('hashes values and compares equal-length buffers in constant time', () => {
    expect(sha256('lodgelink').toString('hex')).toBe(
      'e0b8b2a3f0ded26f4b58230c8eca73d393d964645e5c7da7ca9fc74667d4386f',
    );
    expect(safeEqual(Buffer.from('same'), Buffer.from('same'))).toBe(true);
    expect(safeEqual(Buffer.from('same'), Buffer.from('diff'))).toBe(false);
    expect(safeEqual(Buffer.from('a'), Buffer.from('ab'))).toBe(false);
  });

  it('encrypts with a fresh nonce and rejects tampering or invalid keys', () => {
    const key = crypto.randomBytes(32);
    const first = encryptToken('guest-wifi-token', key);
    const second = encryptToken('guest-wifi-token', key);

    expect(decryptToken(first, key)).toBe('guest-wifi-token');
    expect(first).not.toEqual(second);
    expect(() => decryptToken(first, crypto.randomBytes(32))).toThrow();
    expect(() => decryptToken(Buffer.alloc(27), key)).toThrow('payload');
    expect(() => encryptToken('token', Buffer.alloc(31))).toThrow('32 bytes');
  });

  it('mints short-lived TURN credentials clamped to checkout', () => {
    const now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const secret = Buffer.alloc(32, 7);
    const checkout = new Date(now + 90_000);
    const result = turnCredentials(secret, 'call-123', 'guest', 600, now, checkout);
    const expectedUsername = `${Math.floor(checkout.getTime() / 1000)}:call-123:guest`;
    const expectedCredential = crypto
      .createHmac('sha1', secret)
      .update(expectedUsername)
      .digest('base64');

    expect(result).toEqual({
      username: expectedUsername,
      credential: expectedCredential,
      ttlSec: 90,
    });
    expect(() => turnCredentials(secret, 'call-123', 'guest', 600, now, new Date(now))).toThrow(
      'checkout',
    );
    expect(() => turnCredentials('short', 'call-123', 'guest')).toThrow('32 bytes');
    expect(() => turnCredentials(secret, 'call-123', 'guest', 601, now)).toThrow('expiry');
  });

  it.skipIf(typeof crypto.argon2 !== 'function')(
    'hashes passwords with Argon2id and verifies only the original password',
    async () => {
      const encoded = await hashPassword('a long staff password');

      expect(encoded).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=2\$/);
      expect(await verifyPassword('a long staff password', encoded)).toBe(true);
      expect(await verifyPassword('different password', encoded)).toBe(false);
      expect(await verifyPassword('x', 'not-an-argon-hash')).toBe(false);
    },
  );

  it('reports the runtime requirement when Argon2id is unavailable', async () => {
    if (typeof crypto.argon2 === 'function') {
      return;
    }

    await expect(hashPassword('password')).rejects.toThrow('Node.js 24.7.0 or newer');
  });
});
