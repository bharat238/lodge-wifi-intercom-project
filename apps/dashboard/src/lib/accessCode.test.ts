import { describe, expect, it } from 'vitest';
import {
  ACCESS_CODE_ALPHABET,
  ACCESS_CODE_LENGTH,
  formatAccessCode,
  generateAccessCode,
  isValidAccessCode,
  normalizeAccessCode,
} from './accessCode';

describe('accessCode', () => {
  it('generates codes of length 10 using only allowed characters', () => {
    const code = generateAccessCode();
    expect(code).toHaveLength(ACCESS_CODE_LENGTH);
    expect(isValidAccessCode(code)).toBe(true);
    for (const ch of code) {
      expect(ACCESS_CODE_ALPHABET).toContain(ch);
    }
  });

  it('generates 1,000 codes with zero forbidden characters (I, O, 0, 1)', () => {
    const forbidden = /[IO01]/;
    for (let i = 0; i < 1000; i++) {
      const code = generateAccessCode();
      expect(code).toHaveLength(10);
      expect(forbidden.test(code)).toBe(false);
      expect(isValidAccessCode(code)).toBe(true);
    }
  });

  it('formats codes as ABCDE-FGHJK and normalizes user input', () => {
    expect(formatAccessCode('ABCDEFGHJK')).toBe('ABCDE-FGHJK');
    expect(formatAccessCode('abcde fghjk')).toBe('ABCDE-FGHJK');
    expect(normalizeAccessCode('abcde-fghjk')).toBe('ABCDEFGHJK');
    expect(normalizeAccessCode(' ab cde - fg hjk ')).toBe('ABCDEFGHJK');
  });

  it('rejects invalid codes', () => {
    expect(isValidAccessCode('ABCDE12345')).toBe(false); // contains 1
    expect(isValidAccessCode('ABCDEIO234')).toBe(false); // contains I and O
    expect(isValidAccessCode('SHORT')).toBe(false);
  });
});
