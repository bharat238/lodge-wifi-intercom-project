export type BookingStatus =
  'scheduled' | 'provisioning' | 'active' | 'revoking' | 'closed' | 'cancelled';

export interface StayLike {
  status: BookingStatus;
  checkInAt: Date;
  checkOutAt: Date;
  guestSessionsRevokedAt: Date | null;
}

export type Phase = 'BEFORE' | 'INSIDE' | 'AFTER' | 'CANCELLED';
export type GuestDenial = 'NOT_YET_CHECKED_IN' | 'STAY_ENDED' | null;

interface StayTimes {
  checkInAt: number;
  checkOutAt: number;
  now: number;
}

function getStayTimes(booking: StayLike, now: Date): StayTimes {
  const checkInAt = booking.checkInAt.getTime();
  const checkOutAt = booking.checkOutAt.getTime();
  const currentTime = now.getTime();

  if (
    !Number.isFinite(checkInAt) ||
    !Number.isFinite(checkOutAt) ||
    !Number.isFinite(currentTime)
  ) {
    throw new RangeError('Stay timestamps must be valid dates');
  }
  if (checkOutAt <= checkInAt) {
    throw new RangeError('Check-out must be after check-in');
  }

  return { checkInAt, checkOutAt, now: currentTime };
}

export function phaseOf(booking: StayLike, now: Date): Phase {
  const times = getStayTimes(booking, now);
  if (booking.status === 'cancelled') {
    return 'CANCELLED';
  }
  if (booking.status === 'revoking' || booking.status === 'closed') {
    return 'AFTER';
  }
  if (times.now >= times.checkOutAt) {
    return 'AFTER';
  }
  if (times.now < times.checkInAt) {
    return 'BEFORE';
  }
  return 'INSIDE';
}

export function canGuestAccess(booking: StayLike, now: Date): boolean {
  return (
    phaseOf(booking, now) === 'INSIDE' &&
    booking.status === 'active' &&
    booking.guestSessionsRevokedAt === null
  );
}

export function guestDenial(booking: StayLike, now: Date): GuestDenial {
  if (canGuestAccess(booking, now)) {
    return null;
  }

  const phase = phaseOf(booking, now);
  if (phase === 'BEFORE' || (phase === 'INSIDE' && booking.status !== 'active')) {
    return 'NOT_YET_CHECKED_IN';
  }
  return 'STAY_ENDED';
}

export function msUntilEnd(booking: StayLike, now: Date): number {
  const times = getStayTimes(booking, now);
  return Math.max(0, times.checkOutAt - times.now);
}
