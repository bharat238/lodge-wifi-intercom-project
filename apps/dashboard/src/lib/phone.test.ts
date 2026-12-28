import { describe, expect, it } from 'vitest';
import { normalizePhone, validatePhoneInput } from './phone';

describe('normalizePhone', () => {
  it('prefixes 10-digit numbers with 91', () => {
    expect(normalizePhone('9876543210')).toBe('919876543210');
  });

  it('strips spaces, dashes, parentheses, and plus signs', () => {
    expect(normalizePhone('98765 43210')).toBe('919876543210');
    expect(normalizePhone('987-654-3210')).toBe('919876543210');
    expect(normalizePhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizePhone('(987) 654-3210')).toBe('919876543210');
  });

  it('preserves numbers that already include a country code', () => {
    expect(normalizePhone('919876543210')).toBe('919876543210');
    expect(normalizePhone('+1 415 555 2671')).toBe('14155552671');
  });

  it('validates phone inputs accurately', () => {
    expect(validatePhoneInput('').valid).toBe(false);
    expect(validatePhoneInput('12345').valid).toBe(false);
    expect(validatePhoneInput('9876543210')).toEqual({
      valid: true,
      normalized: '919876543210',
      error: null,
    });
    expect(validatePhoneInput('1234567890123456').valid).toBe(false);
  });
});
