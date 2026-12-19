import { describe, expect, it } from 'vitest';
import {
  canGuestAccess,
  guestDenial,
  msUntilEnd,
  phaseOf,
  type StayLike,
} from '../src/stay-clock/index.js';

const checkInAt = new Date('2026-12-14T14:00:00+05:30');
const checkOutAt = new Date('2026-12-15T11:00:00+05:30');
const insideWindow = new Date('2026-12-14T18:00:00+05:30');

function makeStay(overrides: Partial<StayLike> = {}): StayLike {
  return {
    status: 'active',
    checkInAt,
    checkOutAt,
    guestSessionsRevokedAt: null,
    ...overrides,
  };
}

describe('stay clock', () => {
  it.each([
    ['one millisecond before check-in', new Date(checkInAt.getTime() - 1), 'BEFORE'],
    ['at check-in', checkInAt, 'INSIDE'],
    ['one millisecond before check-out', new Date(checkOutAt.getTime() - 1), 'INSIDE'],
    ['at check-out', checkOutAt, 'AFTER'],
    ['one millisecond after check-out', new Date(checkOutAt.getTime() + 1), 'AFTER'],
  ] as const)('reports %s as %s', (_label, now, expected) => {
    expect(phaseOf(makeStay(), now)).toBe(expected);
  });

  it('uses status to classify cancelled and terminal stays', () => {
    expect(phaseOf(makeStay({ status: 'cancelled' }), insideWindow)).toBe('CANCELLED');
    expect(phaseOf(makeStay({ status: 'revoking' }), insideWindow)).toBe('AFTER');
    expect(phaseOf(makeStay({ status: 'closed' }), insideWindow)).toBe('AFTER');
    expect(phaseOf(makeStay({ status: 'scheduled' }), insideWindow)).toBe('INSIDE');
    expect(phaseOf(makeStay({ status: 'provisioning' }), insideWindow)).toBe('INSIDE');
  });

  it('allows guest access only for active, unrevoked stays inside the time window', () => {
    expect(canGuestAccess(makeStay(), insideWindow)).toBe(true);
    expect(canGuestAccess(makeStay({ status: 'scheduled' }), insideWindow)).toBe(false);
    expect(
      canGuestAccess(makeStay({ guestSessionsRevokedAt: new Date(insideWindow) }), insideWindow),
    ).toBe(false);
    expect(canGuestAccess(makeStay(), new Date(checkInAt.getTime() - 1))).toBe(false);
    expect(canGuestAccess(makeStay(), checkOutAt)).toBe(false);
  });

  it('returns the correct guest denial reason for the injected time', () => {
    expect(guestDenial(makeStay(), insideWindow)).toBeNull();
    expect(guestDenial(makeStay(), new Date(checkInAt.getTime() - 1))).toBe('NOT_YET_CHECKED_IN');
    expect(guestDenial(makeStay({ status: 'provisioning' }), insideWindow)).toBe(
      'NOT_YET_CHECKED_IN',
    );
    expect(guestDenial(makeStay({ status: 'cancelled' }), insideWindow)).toBe('STAY_ENDED');
    expect(guestDenial(makeStay(), checkOutAt)).toBe('STAY_ENDED');
  });

  it('clamps the checkout timer at zero and rejects invalid timestamps', () => {
    expect(msUntilEnd(makeStay(), insideWindow)).toBe(
      checkOutAt.getTime() - insideWindow.getTime(),
    );
    expect(msUntilEnd(makeStay(), checkOutAt)).toBe(0);
    expect(msUntilEnd(makeStay(), new Date(checkOutAt.getTime() + 1))).toBe(0);
    expect(() => phaseOf(makeStay(), new Date(Number.NaN))).toThrow(RangeError);
    expect(() => phaseOf(makeStay({ checkOutAt: new Date(checkInAt) }), insideWindow)).toThrow(
      'Check-out must be after check-in',
    );
  });
});
