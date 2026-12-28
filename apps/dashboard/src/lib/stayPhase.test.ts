import { describe, expect, it } from 'vitest';
import {
  THANK_YOU_TEXT,
  formatCountdown,
  getStayBadgeStatus,
  getStayPhase,
} from './stayPhase';

describe('stayPhase', () => {
  const checkInMs = 1_000_000;
  const checkOutMs = 2_000_000;

  it('returns BEFORE strictly before check-in', () => {
    expect(getStayPhase({ checkInMs, checkOutMs }, checkInMs - 1)).toBe('BEFORE');
    expect(getStayBadgeStatus({ checkInMs, checkOutMs }, checkInMs - 1)).toBe('Upcoming');
  });

  it('returns ACTIVE on exact check-in boundary and up to 1ms before check-out', () => {
    expect(getStayPhase({ checkInMs, checkOutMs }, checkInMs)).toBe('ACTIVE');
    expect(getStayPhase({ checkInMs, checkOutMs }, checkOutMs - 1)).toBe('ACTIVE');
    expect(getStayBadgeStatus({ checkInMs, checkOutMs }, checkInMs)).toBe('Active');
  });

  it('returns ENDED on exact check-out boundary and after', () => {
    expect(getStayPhase({ checkInMs, checkOutMs }, checkOutMs)).toBe('ENDED');
    expect(getStayPhase({ checkInMs, checkOutMs }, checkOutMs + 1000)).toBe('ENDED');
    expect(getStayBadgeStatus({ checkInMs, checkOutMs }, checkOutMs)).toBe('Ended');
  });

  it('treats cancelled stays as ENDED regardless of clock', () => {
    const stay = { checkInMs, checkOutMs, status: 'cancelled' as const };
    expect(getStayPhase(stay, checkInMs - 10_000)).toBe('ENDED');
    expect(getStayPhase(stay, checkInMs + 10_000)).toBe('ENDED');
    expect(getStayBadgeStatus(stay, checkInMs + 10_000)).toBe('Cancelled');
  });

  it('formats countdowns cleanly', () => {
    expect(formatCountdown(0)).toBe('00:00:00');
    expect(formatCountdown(-5000)).toBe('00:00:00');
    expect(formatCountdown(185_000)).toBe('00:03:05');
    expect(formatCountdown(90_061_000)).toBe('1d 01:01:01');
  });

  it('exports the exact contract thank-you copy', () => {
    expect(THANK_YOU_TEXT).toBe(
      'Thank you for visiting. To use this app again, please visit us again.',
    );
  });
});
