import { describe, expect, it } from 'vitest';
import { GuestRateLimiter } from '../src/guest/rate-limiter.js';

describe('GuestRateLimiter', () => {
  it('allows requests up to the limit then reports the remaining delay', () => {
    const limiter = new GuestRateLimiter();
    const now = 1_000_000;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(limiter.consume('10.0.0.5', 3, 60_000, now)).toBeNull();
    }

    expect(limiter.retryAfter('10.0.0.5', 3, now)).toBe(60);
    expect(limiter.consume('10.0.0.5', 3, 60_000, now + 30_000)).toBe(30);
  });

  it('starts a fresh window once the previous one expires', () => {
    const limiter = new GuestRateLimiter();
    const now = 5_000;

    expect(limiter.consume('guest', 1, 10_000, now)).toBeNull();
    expect(limiter.consume('guest', 1, 10_000, now + 9_999)).toBe(1);
    expect(limiter.retryAfter('guest', 1, now + 10_000)).toBeNull();
    expect(limiter.consume('guest', 1, 10_000, now + 10_000)).toBeNull();
  });

  it('counts each key on its own', () => {
    const limiter = new GuestRateLimiter();

    expect(limiter.consume('a', 1, 1_000, 0)).toBeNull();
    expect(limiter.consume('b', 1, 1_000, 0)).toBeNull();
    expect(limiter.retryAfter('a', 1, 0)).toBe(1);
    expect(limiter.retryAfter('b', 1, 0)).toBe(1);
    expect(limiter.retryAfter('c', 1, 0)).toBeNull();
  });

  it('never reports a zero-second delay for a sub-second window', () => {
    const limiter = new GuestRateLimiter();

    expect(limiter.consume('fast', 1, 100, 0)).toBeNull();
    expect(limiter.consume('fast', 1, 100, 0)).toBe(1);
  });

  it('drops expired entries instead of growing past the cap', () => {
    const limiter = new GuestRateLimiter();
    for (let index = 0; index < 10_000; index += 1) {
      expect(
        limiter.consume(`10.0.${Math.floor(index / 256)}.${index % 256}`, 5, 1_000, 0),
      ).toBeNull();
    }

    // At the cap with nothing expired the limiter refuses the new key.
    expect(limiter.consume('new-key', 5, 1_000, 0)).toBe(1);

    // Once the window passes the stale entries are evicted and the key is accepted.
    expect(limiter.consume('new-key', 5, 1_000, 2_000)).toBeNull();
  });
});
