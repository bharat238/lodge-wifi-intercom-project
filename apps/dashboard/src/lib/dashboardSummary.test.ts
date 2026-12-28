import { describe, expect, it } from 'vitest';
import {
  CHECK_OUT_SOON_MS,
  computeStayTimeProgress,
  computeTodaySummary,
} from './dashboardSummary';

describe('computeTodaySummary', () => {
  it('counts active stays, open requests, and non-cancelled check-outs today', () => {
    const now = new Date(2026, 11, 23, 10, 0, 0).getTime();
    const yesterday = new Date(2026, 11, 22, 14, 0, 0).getTime();
    const laterToday = new Date(2026, 11, 23, 12, 0, 0).getTime();
    const earlierToday = new Date(2026, 11, 23, 8, 0, 0).getTime();
    const tomorrow = new Date(2026, 11, 24, 11, 0, 0).getTime();

    const summary = computeTodaySummary(
      [
        // Active and checking out later today
        { checkInMs: yesterday, checkOutMs: laterToday },
        // Active and checking out tomorrow
        { checkInMs: yesterday, checkOutMs: tomorrow },
        // Ended earlier today (still counts as check-out today)
        { checkInMs: yesterday, checkOutMs: earlierToday },
        // Cancelled stay checking out today (excluded)
        { checkInMs: yesterday, checkOutMs: laterToday, status: 'cancelled' },
        // Upcoming stay checking out tomorrow
        { checkInMs: laterToday, checkOutMs: tomorrow },
      ],
      3,
      now,
    );

    expect(summary).toEqual({
      activeStays: 2,
      openRequests: 3,
      checkOutsToday: 2,
    });
  });

  it('returns zeroes for empty stays and no open requests', () => {
    const now = new Date(2026, 11, 23, 10, 0, 0).getTime();
    expect(computeTodaySummary([], 0, now)).toEqual({
      activeStays: 0,
      openRequests: 0,
      checkOutsToday: 0,
    });
  });
});

describe('computeStayTimeProgress', () => {
  it('computes midpoint remaining progress cleanly', () => {
    const start = 1_000_000;
    const end = start + 10 * 60 * 60 * 1000;
    const mid = start + 5 * 60 * 60 * 1000;

    const progress = computeStayTimeProgress(start, end, mid);
    expect(progress.elapsedPercent).toBe(50);
    expect(progress.remainingPercent).toBe(50);
    expect(progress.isEndingSoon).toBe(false);
  });

  it('flags stays ending within 2 hours as ending soon', () => {
    const start = 1_000_000;
    const end = start + 24 * 60 * 60 * 1000;
    const nearEnd = end - CHECK_OUT_SOON_MS + 60_000;

    const progress = computeStayTimeProgress(start, end, nearEnd);
    expect(progress.isEndingSoon).toBe(true);
    expect(progress.remainingMs).toBe(CHECK_OUT_SOON_MS - 60_000);
  });

  it('clamps progress before check-in and after check-out', () => {
    const start = 1_000_000;
    const end = 2_000_000;

    expect(computeStayTimeProgress(start, end, start - 5000).remainingPercent).toBe(100);
    const ended = computeStayTimeProgress(start, end, end + 5000);
    expect(ended.remainingPercent).toBe(0);
    expect(ended.remainingMs).toBe(0);
    expect(ended.isEndingSoon).toBe(false);
  });
});
