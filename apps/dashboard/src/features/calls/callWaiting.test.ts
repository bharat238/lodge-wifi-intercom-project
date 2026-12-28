import { describe, expect, it } from 'vitest';
import {
  CALL_WAITING_MAX_AGE_MS,
  buildWaitingQueue,
  formatWaitingTitle,
  getQueueTimestampMs,
  isFreshCallDoc,
  sortWaitingQueue,
  type QueueableCall,
} from './callWaiting';
import { INCOMING_CALL_MAX_AGE_MS } from './rtc';

function makeCall(overrides: Partial<QueueableCall> & { id: string }): QueueableCall {
  return {
    direction: 'guest_to_reception',
    status: 'ringing',
    createdAtMs: 1_000_000,
    ...overrides,
  };
}

describe('isFreshCallDoc', () => {
  const now = 2_000_000;

  it('keeps the 60 second limit for non-lineBusy calls', () => {
    expect(isFreshCallDoc({ createdAtMs: now - INCOMING_CALL_MAX_AGE_MS }, now)).toBe(true);
    expect(isFreshCallDoc({ createdAtMs: now - INCOMING_CALL_MAX_AGE_MS - 1 }, now)).toBe(false);
    expect(
      isFreshCallDoc({ createdAtMs: now - INCOMING_CALL_MAX_AGE_MS - 1, lineBusy: false }, now),
    ).toBe(false);
  });

  it('allows lineBusy calls for up to 5 minutes', () => {
    expect(
      isFreshCallDoc({ createdAtMs: now - 120_000, lineBusy: true }, now),
    ).toBe(true);
    expect(
      isFreshCallDoc({ createdAtMs: now - CALL_WAITING_MAX_AGE_MS, lineBusy: true }, now),
    ).toBe(true);
    expect(
      isFreshCallDoc({ createdAtMs: now - CALL_WAITING_MAX_AGE_MS - 1, lineBusy: true }, now),
    ).toBe(false);
  });
});

describe('sortWaitingQueue', () => {
  it('orders waiting calls oldest first by queuedAtMs', () => {
    const c1 = makeCall({ id: 'c1', createdAtMs: 1000, queuedAtMs: 3000 });
    const c2 = makeCall({ id: 'c2', createdAtMs: 2000, queuedAtMs: 1000 });
    const c3 = makeCall({ id: 'c3', createdAtMs: 1500, queuedAtMs: 2000 });

    const sorted = sortWaitingQueue([c1, c2, c3]);
    expect(sorted.map((c) => c.id)).toEqual(['c2', 'c3', 'c1']);
  });

  it('falls back to createdAtMs when queuedAtMs is missing', () => {
    const c1 = makeCall({ id: 'c1', createdAtMs: 2500 });
    const c2 = makeCall({ id: 'c2', createdAtMs: 1200, lineBusy: true });
    const c3 = makeCall({ id: 'c3', createdAtMs: 2000, queuedAtMs: 1500, lineBusy: true });

    expect(getQueueTimestampMs(c1)).toBe(2500);
    expect(getQueueTimestampMs(c3)).toBe(1500);
    expect(sortWaitingQueue([c1, c2, c3]).map((c) => c.id)).toEqual(['c2', 'c3', 'c1']);
  });

  it('breaks ties by createdAtMs and then id', () => {
    const a = makeCall({ id: 'b', createdAtMs: 1000, queuedAtMs: 5000 });
    const b = makeCall({ id: 'a', createdAtMs: 1000, queuedAtMs: 5000 });
    const c = makeCall({ id: 'c', createdAtMs: 900, queuedAtMs: 5000 });

    expect(sortWaitingQueue([a, b, c]).map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('does not mutate the input array', () => {
    const input = [
      makeCall({ id: 'new', createdAtMs: 2000 }),
      makeCall({ id: 'old', createdAtMs: 1000 }),
    ];
    const result = sortWaitingQueue(input);
    expect(result.map((c) => c.id)).toEqual(['old', 'new']);
    expect(input.map((c) => c.id)).toEqual(['new', 'old']);
  });
});

describe('buildWaitingQueue', () => {
  const now = 1_000_000;

  it('excludes current call, non-ringing calls, outgoing calls, and stale calls', () => {
    const calls = [
      makeCall({ id: 'active', createdAtMs: now - 10_000 }),
      makeCall({ id: 'ended', status: 'ended', createdAtMs: now - 5_000 }),
      makeCall({ id: 'declined', status: 'declined', createdAtMs: now - 5_000 }),
      makeCall({ id: 'outgoing', direction: 'reception_to_guest', createdAtMs: now - 5_000 }),
      makeCall({ id: 'stale-normal', createdAtMs: now - INCOMING_CALL_MAX_AGE_MS - 1 }),
      makeCall({
        id: 'stale-busy',
        lineBusy: true,
        createdAtMs: now - CALL_WAITING_MAX_AGE_MS - 1,
      }),
      makeCall({
        id: 'busy-second',
        lineBusy: true,
        createdAtMs: now - 180_000,
        queuedAtMs: now - 100_000,
      }),
      makeCall({
        id: 'busy-first',
        lineBusy: true,
        createdAtMs: now - 150_000,
        queuedAtMs: now - 120_000,
      }),
      makeCall({ id: 'fresh-new', createdAtMs: now - 20_000 }),
    ];

    const queue = buildWaitingQueue(calls, { currentCallId: 'active', nowMs: now });
    expect(queue.map((c) => c.id)).toEqual(['busy-first', 'busy-second', 'fresh-new']);
  });
});

describe('formatWaitingTitle', () => {
  it('formats room and name or falls back to name only', () => {
    expect(formatWaitingTitle('204', 'Asha Rao')).toBe('Room 204, Asha Rao is waiting');
    expect(formatWaitingTitle('  ', 'Asha Rao')).toBe('Asha Rao is waiting');
  });
});
