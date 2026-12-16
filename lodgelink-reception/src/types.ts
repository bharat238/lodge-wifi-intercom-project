export type StaffRole = 'admin' | 'receptionist';
export type BookingStatus = 'provisioning' | 'active' | 'revoking' | 'closed';
export type RequestType =
  | 'WATER_BOTTLE'
  | 'FRESH_TOWELS'
  | 'ROOM_CLEANING'
  | 'LATE_CHECKOUT';
export type RequestStatus = 'PENDING' | 'CONFIRMED' | 'COMPLETED';
export type CallOutcome =
  | 'ANSWERED'
  | 'MISSED'
  | 'DECLINED'
  | 'BUSY'
  | 'ENDED_AT_CHECKOUT';

export interface StaffUser {
  id: number;
  uid: string;
  email: string;
  username: string;
  displayName: string;
  role: StaffRole;
  totpEnabled: boolean;
  isActive: boolean;
  isLocked: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface BookingSummary {
  id: number;
  roomId: number;
  roomNumber?: string;
  roomType?: string;
  floor?: string;
  guestName: string;
  guestPhone: string;
  wifiSsid: string;
  wifiToken: string;
  mikrotikUsername: string;
  activationCode: string;
  activationCodeUsed: boolean;
  deviceLimit: number;
  status: BookingStatus;
  checkInAt: string;
  checkOutAt: string;
  closedAt: string | null;
  connectedDevices: number;
  guestPortalUrl?: string;
}

export interface RoomWithBooking {
  id: number;
  roomNumber: string;
  floor: string;
  roomType: 'Standard' | 'Deluxe' | 'Suite';
  isActive: boolean;
  notes: string;
  createdAt: string;
  activeBooking: BookingSummary | null;
}

export interface NetworkSessionItem {
  id: number;
  bookingId: number;
  macAddress: string;
  ipAddress: string;
  deviceLabel: string;
  bytesIn: number;
  bytesOut: number;
  isActive: boolean;
  startedAt: string;
  endedAt: string | null;
  guestName?: string;
  roomNumber?: string;
}

export interface GuestRequestItem {
  id: number;
  bookingId: number;
  roomNumber: string;
  guestName: string;
  requestType: RequestType;
  note: string;
  status: RequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CallLogItem {
  id: number;
  bookingId: number;
  roomNumber: string;
  guestName: string;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
  outcome: CallOutcome;
}

export interface RevocationStep {
  key: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  detail?: string;
  updatedAt: string;
}

export interface RevocationJobItem {
  id: number;
  bookingId: number;
  status: 'running' | 'completed' | 'failed';
  steps: RevocationStep[];
  errorMessage: string | null;
  attempts: number;
  createdAt: string;
  completedAt: string | null;
}

export interface RouterStateItem {
  id: number;
  isOnline: boolean;
  routerHost: string;
  ssid: string;
  guestPortalBaseUrl: string;
  lastReconcileAt: string;
  activeHotspotUsers: number;
  notes: string;
}

export interface PendingRevocationAlert {
  bookingId: number;
  guestName: string;
  roomNumber: string;
  status: string;
  jobId: number | null;
  jobStatus: string | null;
  errorMessage: string | null;
  attempts: number | null;
  steps: RevocationStep[] | null;
}

export interface AuditLogItem {
  id: number;
  actorUserId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface IncomingCallEvent {
  callId: number;
  bookingId: number;
  roomNumber: string;
  guestName: string;
  startedAt: string;
  timeoutSeconds: number;
}

export interface TurnCredentials {
  urls: string[];
  username: string;
  credential: string;
  ttlSeconds: number;
}
