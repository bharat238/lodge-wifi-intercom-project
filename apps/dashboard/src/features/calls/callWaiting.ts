import { INCOMING_CALL_MAX_AGE_MS, isFreshIncomingCall } from './rtc';

export const CALL_WAITING_MAX_AGE_MS = 5 * 60_000;

export interface QueueableCall {
  id: string;
  direction: 'guest_to_reception' | 'reception_to_guest';
  status: string;
  createdAtMs: number;
  lineBusy?: boolean;
  queuedAtMs?: number;
}

export function isFreshCallDoc(
  call: Pick<QueueableCall, 'createdAtMs' | 'lineBusy'>,
  nowMs: number,
): boolean {
  const maxAgeMs = call.lineBusy ? CALL_WAITING_MAX_AGE_MS : INCOMING_CALL_MAX_AGE_MS;
  return isFreshIncomingCall(call.createdAtMs, nowMs, maxAgeMs);
}

export function getQueueTimestampMs(
  call: Pick<QueueableCall, 'queuedAtMs' | 'createdAtMs'>,
): number {
  if (typeof call.queuedAtMs === 'number' && call.queuedAtMs > 0) {
    return call.queuedAtMs;
  }
  return call.createdAtMs;
}

export function sortWaitingQueue<T extends QueueableCall>(calls: readonly T[]): T[] {
  return [...calls].sort((a, b) => {
    const queueDiff = getQueueTimestampMs(a) - getQueueTimestampMs(b);
    if (queueDiff !== 0) {
      return queueDiff;
    }
    const createdDiff = a.createdAtMs - b.createdAtMs;
    if (createdDiff !== 0) {
      return createdDiff;
    }
    return a.id.localeCompare(b.id);
  });
}

export function buildWaitingQueue<T extends QueueableCall>(
  calls: readonly T[],
  options: { currentCallId: string | null; nowMs: number },
): T[] {
  const eligible = calls.filter(
    (call) =>
      call.status === 'ringing' &&
      call.direction === 'guest_to_reception' &&
      call.id !== options.currentCallId &&
      isFreshCallDoc(call, options.nowMs),
  );
  return sortWaitingQueue(eligible);
}

export function formatWaitingTitle(roomNumber: string, guestName: string): string {
  const room = roomNumber.trim();
  if (room) {
    return `Room ${room}, ${guestName} is waiting`;
  }
  return `${guestName} is waiting`;
}
