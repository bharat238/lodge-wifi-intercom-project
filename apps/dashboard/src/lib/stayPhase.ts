export const THANK_YOU_TEXT =
  'Thank you for visiting. To use this app again, please visit us again.';

export type StayPhase = 'BEFORE' | 'ACTIVE' | 'ENDED';
export type StayBadgeStatus = 'Upcoming' | 'Active' | 'Ended' | 'Cancelled';

export interface StayTimeWindow {
  checkInMs: number;
  checkOutMs: number;
  status?: 'cancelled';
}

export function getStayPhase(stay: StayTimeWindow, serverNowMs: number): StayPhase {
  if (stay.status === 'cancelled' || serverNowMs >= stay.checkOutMs) {
    return 'ENDED';
  }
  if (serverNowMs < stay.checkInMs) {
    return 'BEFORE';
  }
  return 'ACTIVE';
}

export function getStayBadgeStatus(
  stay: StayTimeWindow,
  serverNowMs: number,
): StayBadgeStatus {
  if (stay.status === 'cancelled') {
    return 'Cancelled';
  }
  const phase = getStayPhase(stay, serverNowMs);
  if (phase === 'BEFORE') {
    return 'Upcoming';
  }
  if (phase === 'ACTIVE') {
    return 'Active';
  }
  return 'Ended';
}

export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  if (days > 0) {
    return `${days}d ${hh}:${mm}:${ss}`;
  }
  return `${hh}:${mm}:${ss}`;
}
