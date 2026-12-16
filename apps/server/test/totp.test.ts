import { describe, expect, it } from 'vitest';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  totpCode,
  totpProvisioningUri,
  verifyTotp,
} from '../src/auth/totp.js';

describe('staff TOTP', () => {
  it('matches the RFC 4226 HMAC-SHA1 test vector with six digits', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

    expect(totpCode(secret, 1)).toBe('287082');
  });

  it('verifies the current time step and one adjacent step', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const now = 30_000;

    expect(verifyTotp(secret, totpCode(secret, 1), now)).toBe(true);
    expect(verifyTotp(secret, totpCode(secret, 2), now)).toBe(true);
    expect(verifyTotp(secret, 'invalid', now)).toBe(false);
  });

  it('generates a base32 secret and an encoded provisioning URI', () => {
    const secret = generateTotpSecret();

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(totpProvisioningUri(secret, 'front desk')).toContain('front%20desk');
  });

  it('encrypts TOTP secrets with a recorded key ID for key rotation', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const keys = { 1: Buffer.alloc(32, 1), 2: Buffer.alloc(32, 2) };
    const encrypted = encryptTotpSecret(secret, 2, keys);

    expect(encrypted[0]).toBe(2);
    expect(decryptTotpSecret(encrypted, keys)).toBe(secret);
    expect(() => decryptTotpSecret(encrypted, { 1: keys[1] })).toThrow(
      'TOTP encryption key 2 is missing',
    );
  });
});
