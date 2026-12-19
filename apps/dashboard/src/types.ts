export type StaffRole = 'admin' | 'manager' | 'receptionist';
export type BookingStatus =
  'scheduled' | 'provisioning' | 'active' | 'revoking' | 'closed' | 'cancelled';
export type RequestType = 'WATER_BOTTLE' | 'FRESH_TOWELS' | 'ROOM_CLEANING' | 'LATE_CHECKOUT';
export type RequestStatus = 'PENDING' | 'CONFIRMED' | 'COMPLETED';
export type CallOutcome = 'ANSWERED' | 'MISSED' | 'DECLINED' | 'BUSY' | 'ENDED_AT_CHECKOUT';

export interface StaffUser {
  id: string;
  uid?: string;
  email?: string;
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
  id: string;
  roomId: string;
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
  id: string;
  roomNumber: string;
  floor: string;
  roomType: 'Standard' | 'Deluxe' | 'Suite';
  isActive: boolean;
  notes: string;
  createdAt: string;
  activeBooking: BookingSummary | null;
}

export interface NetworkSessionItem {
  id: string;
  bookingId: string;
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
  id: string;
  bookingId: string;
  roomNumber: string;
  guestName: string;
  requestType: RequestType;
  note: string;
  status: RequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CallLogItem {
  id: string;
  bookingId: string;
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
  id: string;
  bookingId: string;
  status: 'running' | 'completed' | 'failed';
  steps: RevocationStep[];
  errorMessage: string | null;
  attempts: number;
  createdAt: string;
  completedAt: string | null;
}

export interface RouterStateItem {
  id: string;
  isOnline: boolean;
  routerHost: string;
  ssid: string;
  guestPortalBaseUrl: string;
  lastReconcileAt: string;
  activeHotspotUsers: number;
  notes: string;
}

export interface PendingRevocationAlert {
  bookingId: string;
  guestName: string;
  roomNumber: string;
  status: string;
  jobId: string | null;
  jobStatus: string | null;
  errorMessage: string | null;
  attempts: number | null;
  steps: RevocationStep[] | null;
}

export interface AuditLogItem {
  id: string;
  actorUserId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface IncomingCallEvent {
  callId: string;
  bookingId: string;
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

export type JobKind = 'provision' | 'revocation';

export interface JobItem {
  id: string;
  bookingId: string;
  kind: JobKind;
  status: string;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string;
  doneAt: string | null;
  roomNumber: string;
  guestName: string;
}

export interface CallbackItem {
  id: string;
  bookingId: string;
  callId: string | null;
  status: 'open' | 'done';
  createdAt: string;
  doneById: string | null;
  roomNumber: string;
  guestName: string;
}

export interface OccupancyReportRow {
  date: string;
  stays: number;
  occupiedRoomNights: number;
}

export interface CallsReportRow {
  date: string;
  total: number;
  missed: number;
  avgAnswerSeconds: number | null;
}

export interface RequestsReportRow {
  requestType: string;
  total: number;
  avgCompletionMinutes: number | null;
}
