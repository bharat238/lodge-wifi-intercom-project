import type { Timestamp } from 'firebase/firestore';

export type StaffRole = 'receptionist' | 'manager' | 'admin';

export interface LodgeConfigDoc {
  hotelName: string;
}

export interface StaffDoc {
  uid: string;
  displayName: string;
  role: StaffRole;
  active: boolean;
}

export interface NetworkDoc {
  id: string;
  label: string;
  ssid: string;
  password: string;
  active: boolean;
}

export interface StayDoc {
  code: string;
  guestName: string;
  guestPhone: string;
  roomNumber: string;
  checkInAt: Timestamp;
  checkOutAt: Timestamp;
  createdBy: string;
  createdAt: Timestamp;
  status?: 'cancelled';
}

export interface GuestClaimDoc {
  uid: string;
  stayId: string;
  phone: string;
  claimedAt: Timestamp;
}

export type GuestRequestType = 'water_bottle' | 'towels' | 'cleaning' | 'other';
export type GuestRequestStatus = 'open' | 'done';

export interface GuestRequestDoc {
  id: string;
  stayId: string;
  roomNumber: string;
  type: GuestRequestType;
  note?: string;
  status: GuestRequestStatus;
  createdAt: Timestamp;
  doneAt?: Timestamp;
}

export type CallDirection = 'guest_to_reception' | 'reception_to_guest';
export type CallStatus = 'ringing' | 'answered' | 'ended' | 'declined' | 'missed';

export interface SessionDescriptionPayload {
  type: string;
  sdp: string;
}

export interface CallDoc {
  id: string;
  stayId: string;
  roomNumber: string;
  hotelName: string;
  direction: CallDirection;
  status: CallStatus;
  createdAt: Timestamp;
  offer: SessionDescriptionPayload;
  answer?: SessionDescriptionPayload;
  endedAt?: Timestamp;
  lineBusy?: boolean;
  queuedAt?: Timestamp;
}

export interface IceCandidateDoc {
  id: string;
  candidate: string;
  sdpMid: string;
  sdpMLineIndex: number;
}
