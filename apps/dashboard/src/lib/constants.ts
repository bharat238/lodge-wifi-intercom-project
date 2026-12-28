import type { GuestRequestType } from '../firebase/types';

export const REQUEST_TYPE_LABELS: Record<GuestRequestType, string> = {
  water_bottle: 'Water bottle',
  towels: 'Towels',
  cleaning: 'Cleaning',
  other: 'Other request',
};

export const REQUEST_TYPE_SPOKEN: Record<GuestRequestType, string> = {
  water_bottle: 'water bottle',
  towels: 'towels',
  cleaning: 'cleaning',
  other: 'assistance',
};

export const CALL_RING_TIMEOUT_MS = 45_000;
export const REQUEST_REPEAT_INTERVAL_MS = 60_000;
export const PASSWORD_REVEAL_DURATION_MS = 10_000;
export const INACTIVITY_SIGNOUT_MS = 12 * 60 * 60 * 1000;

export function getSpokenRequestPhrase(
  type: GuestRequestType,
  roomNumber: string,
  note?: string,
): string {
  const cleanRoom = roomNumber.trim();
  const subject = cleanRoom ? `Room number ${cleanRoom}` : 'A guest';
  const item =
    type === 'other' && note?.trim()
      ? note.trim().slice(0, 100)
      : REQUEST_TYPE_SPOKEN[type];
  return `${subject} requested ${item}`;
}
