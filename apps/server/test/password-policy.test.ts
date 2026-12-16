import { describe, expect, it } from 'vitest';
import { isAcceptableStaffPassword } from '../src/auth/password-policy.js';

describe('staff password policy', () => {
  it('requires 12 or more characters and rejects common passwords', () => {
    expect(isAcceptableStaffPassword('short')).toBe(false);
    expect(isAcceptableStaffPassword('Password123456')).toBe(false);
    expect(isAcceptableStaffPassword('unique passphrase 2026')).toBe(true);
  });
});
