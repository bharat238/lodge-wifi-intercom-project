import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestAlertScheduler } from './alertScheduler';

describe('RequestAlertScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not announce while sound is off, then announces immediately when enabled', () => {
    const events: Array<{ id: string; phrase: string; isFirst: boolean }> = [];
    const scheduler = new RequestAlertScheduler({
      intervalMs: 60_000,
      onAnnounce: (event, done) => {
        events.push(event);
        done();
      },
    });

    scheduler.syncOpenRequests([{ id: 'r1', phrase: 'Room number 102 requested water bottle' }]);
    expect(events).toHaveLength(0);

    scheduler.setSoundEnabled(true);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      id: 'r1',
      phrase: 'Room number 102 requested water bottle',
      isFirst: true,
    });
    scheduler.dispose();
  });

  it('announces immediately, repeats every 60 seconds, and stops once marked done', () => {
    const events: Array<{ id: string; isFirst: boolean }> = [];
    const scheduler = new RequestAlertScheduler({
      intervalMs: 60_000,
      onAnnounce: (event, done) => {
        events.push({ id: event.id, isFirst: event.isFirst });
        done();
      },
    });

    scheduler.setSoundEnabled(true);
    scheduler.syncOpenRequests([{ id: 'r1', phrase: 'Room number 102 requested towels' }]);

    expect(events).toEqual([{ id: 'r1', isFirst: true }]);

    vi.advanceTimersByTime(59_999);
    expect(events).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(events).toEqual([
      { id: 'r1', isFirst: true },
      { id: 'r1', isFirst: false },
    ]);

    vi.advanceTimersByTime(60_000);
    expect(events).toHaveLength(3);

    // Mark done: remove from open requests
    scheduler.syncOpenRequests([]);
    vi.advanceTimersByTime(180_000);
    expect(events).toHaveLength(3);

    scheduler.dispose();
  });

  it('queues multiple open requests sequentially and never overlaps', () => {
    const started: string[] = [];
    const finishCallbacks: Array<() => void> = [];

    const scheduler = new RequestAlertScheduler({
      intervalMs: 60_000,
      onAnnounce: (event, done) => {
        started.push(event.id);
        finishCallbacks.push(done);
      },
    });

    scheduler.setSoundEnabled(true);
    scheduler.syncOpenRequests([
      { id: 'r1', phrase: 'Room number 101 requested water bottle' },
      { id: 'r2', phrase: 'Room number 102 requested towels' },
      { id: 'r3', phrase: 'Room number 103 requested cleaning' },
    ]);

    // Only the first should start until its done() callback runs.
    expect(started).toEqual(['r1']);
    expect(scheduler.getQueueLength()).toBe(2);

    finishCallbacks[0]();
    expect(started).toEqual(['r1', 'r2']);
    expect(scheduler.getQueueLength()).toBe(1);

    finishCallbacks[1]();
    expect(started).toEqual(['r1', 'r2', 'r3']);
    expect(scheduler.getQueueLength()).toBe(0);

    finishCallbacks[2]();
    scheduler.dispose();
  });

  it('removes a done request from the queue before it speaks', () => {
    const started: string[] = [];
    const finishCallbacks: Array<() => void> = [];

    const scheduler = new RequestAlertScheduler({
      intervalMs: 60_000,
      onAnnounce: (event, done) => {
        started.push(event.id);
        finishCallbacks.push(done);
      },
    });

    scheduler.setSoundEnabled(true);
    scheduler.syncOpenRequests([
      { id: 'r1', phrase: 'One' },
      { id: 'r2', phrase: 'Two' },
      { id: 'r3', phrase: 'Three' },
    ]);

    // Mark r2 done before r1 finishes
    scheduler.syncOpenRequests([
      { id: 'r1', phrase: 'One' },
      { id: 'r3', phrase: 'Three' },
    ]);

    finishCallbacks[0]();
    expect(started).toEqual(['r1', 'r3']);
    finishCallbacks[1]();
    scheduler.dispose();
  });
});
