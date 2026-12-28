import { getStayPhase, type StayTimeWindow } from './stayPhase';

export const CHECK_OUT_SOON_MS = 2 * 60 * 60 * 1000;

export interface TodaySummary {
  activeStays: number;
  openRequests: number;
  checkOutsToday: number;
}

export interface StayTimeProgress {
  elapsedPercent: number;
  remainingPercent: number;
  remainingMs: number;
  isEndingSoon: boolean;
}

function isSameLocalCalendarDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Compute front-desk summary counts solely from already-loaded stays and open requests.
 * Zero extra Firestore queries.
 */
export function computeTodaySummary(
  stays: readonly StayTimeWindow[],
  openRequestsCount: number,
  serverNowMs: number,
): TodaySummary {
  let activeStays = 0;
  let checkOutsToday = 0;

  for (const stay of stays) {
    if (getStayPhase(stay, serverNowMs) === 'ACTIVE') {
      activeStays += 1;
    }
    if (stay.status !== 'cancelled' && isSameLocalCalendarDay(stay.checkOutMs, serverNowMs)) {
      checkOutsToday += 1;
    }
  }

  return {
    activeStays,
    openRequests: openRequestsCount,
    checkOutsToday,
  };
}

/**
 * Compute remaining time progress for a stay window so active rows can display a clear bar.
 */
export function computeStayTimeProgress(
  checkInMs: number,
  checkOutMs: number,
  serverNowMs: number,
): StayTimeProgress {
  const durationMs = Math.max(1, checkOutMs - checkInMs);
  const remainingMs = Math.max(0, checkOutMs - serverNowMs);
  const rawElapsed = ((serverNowMs - checkInMs) / durationMs) * 100;
  const elapsedPercent = Math.min(100, Math.max(0, Math.round(rawElapsed)));
  const remainingPercent = Math.min(100, Math.max(0, 100 - elapsedPercent));

  return {
    elapsedPercent,
    remainingPercent,
    remainingMs,
    isEndingSoon: remainingMs > 0 && remainingMs <= CHECK_OUT_SOON_MS,
  };
}
