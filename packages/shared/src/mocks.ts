import type { ApiError, HealthResponse, IdParam, OkResponse, PaginationMeta } from './common.js';
import type {
  AuditEvent,
  AuthMeResponse,
  Booking,
  BookingDetailResponse,
  BookingSessionsResponse,
  BookingSummary,
  CallRecord,
  CheckoutBookingResponse,
  CreateBookingRequest,
  CreateBookingResponse,
  CreateRoomRequest,
  CreateStaffRequest,
  ExtendBookingRequest,
  ListAuditResponse,
  ListBookingsResponse,
  ListCallsResponse,
  ListRoomsResponse,
  ListStaffResponse,
  LoginRequest,
  NetworkSession,
  ReissueCodeResponse,
  RevocationJob,
  Room,
  RoomResponse,
  RouterHealthResponse,
  StaffMember,
  StaffResponse,
  UpdateRoomRequest,
  UpdateStaffRequest,
} from './rest.js';
import type {
  GuestActivateRequest,
  GuestActivateResponse,
  GuestMeResponse,
  GuestRequest,
  GuestSession,
} from './guest.js';
import type {
  BookingRevokedPayload,
  CallAcceptedPayload,
  CallBusyPayload,
  CallDeclinedPayload,
  CallEndedPayload,
  CallIdPayload,
  CallIncomingPayload,
  CallRejectPayload,
  CallRequestPayload,
  RouterStatusPayload,
  WebRtcIcePayload,
  WebRtcSdpPayload,
} from './socket.js';

const STAFF_ID = '11111111-1111-4111-8111-111111111111';
const ROOM_ID = '22222222-2222-4222-8222-222222222222';
const BOOKING_ID = '33333333-3333-4333-8333-333333333333';
const CALL_ID = '44444444-4444-4444-8444-444444444444';
const DEVICE_ID = '55555555-5555-4555-8555-555555555555';
const JOB_ID = '66666666-6666-4666-8666-666666666666';
const SESSION_ID = '77777777-7777-4777-8777-777777777777';
const AUDIT_ID = '88888888-8888-4888-8888-888888888888';

const CHECK_IN_AT = '2026-12-10T08:00:00Z';
const CHECK_OUT_AT = '2026-12-11T05:30:00Z';
const EXTENDED_OUT_AT = '2026-12-12T05:30:00Z';

const pagination: PaginationMeta = {
  page: 1,
  limit: 20,
  total: 1,
  totalPages: 1,
};

const staffMember: StaffMember = {
  id: STAFF_ID,
  username: 'reception1',
  role: 'receptionist',
  active: true,
  createdAt: CHECK_IN_AT,
  updatedAt: CHECK_IN_AT,
};

const room: Room = {
  id: ROOM_ID,
  number: '101',
  active: true,
  createdAt: CHECK_IN_AT,
  updatedAt: CHECK_IN_AT,
};

const booking: Booking = {
  id: BOOKING_ID,
  roomId: ROOM_ID,
  guestName: 'A. Naik',
  guestPhone: '+919876543210',
  deviceLimit: 2,
  checkInAt: CHECK_IN_AT,
  checkOutAt: CHECK_OUT_AT,
  status: 'active',
  closedAt: null,
  createdAt: CHECK_IN_AT,
  updatedAt: CHECK_IN_AT,
};

const bookingSummary: BookingSummary = {
  ...booking,
  roomNumber: '101',
  activeDevices: 1,
};

const callRecord: CallRecord = {
  id: CALL_ID,
  bookingId: BOOKING_ID,
  roomNumber: '101',
  staffId: STAFF_ID,
  status: 'ended',
  startedAt: CHECK_IN_AT,
  answeredAt: CHECK_IN_AT,
  endedAt: CHECK_IN_AT,
  endReason: 'hangup',
};

const revocationJob: RevocationJob = {
  id: JOB_ID,
  bookingId: BOOKING_ID,
  status: 'done',
  attempts: 1,
  nextAttemptAt: CHECK_OUT_AT,
  steps: [],
  lastError: null,
  createdAt: CHECK_OUT_AT,
  doneAt: CHECK_OUT_AT,
};

const networkSession: NetworkSession = {
  id: SESSION_ID,
  bookingId: BOOKING_ID,
  mac: '02:00:00:11:22:33',
  ip: '10.20.0.45',
  startedAt: CHECK_IN_AT,
  endedAt: null,
  bytesIn: 102400,
  bytesOut: 204800,
};

const auditEvent: AuditEvent = {
  id: AUDIT_ID,
  actorType: 'staff',
  actorId: STAFF_ID,
  action: 'booking.create',
  targetType: 'booking',
  targetId: BOOKING_ID,
  result: 'success',
  ip: '10.10.0.15',
  meta: { roomNumber: '101' },
  createdAt: CHECK_IN_AT,
};

const guestSession: GuestSession = {
  roomLabel: 'Room 101',
  guestName: 'A. Naik',
  wifiToken: '7KQ4M9TXP2',
  wifiSsid: 'Lodge Guest',
  checkInTimeMillis: Date.parse(CHECK_IN_AT),
  validTillMillis: Date.parse(CHECK_OUT_AT),
  captivePortalUrl: 'http://lodge.lan/login',
};

const guestRequest: GuestRequest = {
  id: '99999999-9999-4999-8999-999999999999',
  type: 'WATER_BOTTLE',
  status: 'PENDING',
  createdAtMillis: Date.parse(CHECK_IN_AT),
};

const guestMe: GuestMeResponse = {
  session: guestSession,
  requests: [guestRequest],
  serverTime: Date.parse(CHECK_IN_AT),
};

export const mockData = {
  common: {
    idParam: { id: BOOKING_ID } satisfies IdParam,
    ok: { ok: true } satisfies OkResponse,
    health: { status: 'ok', service: 'server' } satisfies HealthResponse,
    error: {
      error: {
        code: 'ROOM_OCCUPIED',
        message: 'Room 101 is already occupied',
      },
    } satisfies ApiError,
  },
  rest: {
    loginRequest: {
      username: 'reception1',
      password: 'example-pass-phrase',
    } satisfies LoginRequest,
    authMeResponse: {
      staff: staffMember,
      csrfToken: 'A'.repeat(43),
      mustChangePassword: false,
    } satisfies AuthMeResponse,
    listRoomsResponse: {
      rooms: [{ ...room, currentBooking: bookingSummary }],
    } satisfies ListRoomsResponse,
    createRoomRequest: {
      number: '102',
      active: true,
    } satisfies CreateRoomRequest,
    updateRoomRequest: {
      active: false,
    } satisfies UpdateRoomRequest,
    roomResponse: {
      room,
    } satisfies RoomResponse,
    listStaffResponse: {
      staff: [staffMember],
    } satisfies ListStaffResponse,
    createStaffRequest: {
      username: 'reception2',
      password: 'example-strong-password',
      role: 'receptionist',
      active: true,
    } satisfies CreateStaffRequest,
    updateStaffRequest: {
      active: false,
    } satisfies UpdateStaffRequest,
    staffResponse: {
      staff: staffMember,
    } satisfies StaffResponse,
    listBookingsResponse: {
      bookings: [bookingSummary],
      pagination,
    } satisfies ListBookingsResponse,
    createBookingRequest: {
      roomId: ROOM_ID,
      guestName: 'A. Naik',
      guestPhone: '+919876543210',
      checkInAt: CHECK_IN_AT,
      deviceLimit: 2,
      checkOutAt: CHECK_OUT_AT,
    } satisfies CreateBookingRequest,
    createBookingResponse: {
      booking,
      wifiToken: '7KQ4M9TXP2',
      activationCode: 'ABCD1234',
      activationExpiresAt: CHECK_OUT_AT,
      whatsapp: {
        mode: 'link',
        link: 'https://wa.me/919876543210?text=Welcome',
        text: 'Welcome',
      },
      apkUrl: 'http://lodge.lan/download/latest.apk',
    } satisfies CreateBookingResponse,
    bookingDetailResponse: {
      booking,
      room,
      voucherStatus: 'active',
      guestDevices: [
        {
          id: DEVICE_ID,
          deviceName: 'Pixel 8',
          activatedAt: CHECK_IN_AT,
          expiresAt: CHECK_OUT_AT,
          revokedAt: null,
        },
      ],
      calls: [callRecord],
      revocationJob: null,
    } satisfies BookingDetailResponse,
    extendBookingRequest: {
      newCheckOutAt: EXTENDED_OUT_AT,
      reason: 'Guest requested late checkout',
    } satisfies ExtendBookingRequest,
    checkoutBookingResponse: {
      booking: { ...booking, status: 'revoking' },
      revocationJob: { ...revocationJob, status: 'queued', doneAt: null },
    } satisfies CheckoutBookingResponse,
    reissueCodeResponse: {
      activationCode: 'WXYZ5678',
      expiresAt: CHECK_OUT_AT,
    } satisfies ReissueCodeResponse,
    bookingSessionsResponse: {
      sessions: [networkSession],
      pagination,
    } satisfies BookingSessionsResponse,
    listCallsResponse: {
      calls: [callRecord],
      pagination,
    } satisfies ListCallsResponse,
    routerHealthResponse: {
      status: 'online',
      checkedAt: CHECK_IN_AT,
      latencyMs: 12,
      message: null,
    } satisfies RouterHealthResponse,
    listAuditResponse: {
      events: [auditEvent],
      pagination,
    } satisfies ListAuditResponse,
    guestActivateRequest: {
      code: 'ABCD2345',
      deviceId: DEVICE_ID,
      deviceLabel: 'Pixel 8',
    } satisfies GuestActivateRequest,
    guestActivateResponse: {
      token: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      session: guestSession,
      serverTime: Date.parse(CHECK_IN_AT),
    } satisfies GuestActivateResponse,
    guestMeResponse: guestMe,
  },
  socket: {
    callRequest: {} satisfies CallRequestPayload,
    callId: { callId: CALL_ID } satisfies CallIdPayload,
    callReject: { callId: CALL_ID, reason: 'Reception busy' } satisfies CallRejectPayload,
    webrtcOffer: {
      callId: CALL_ID,
      sdp: 'v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\n',
    } satisfies WebRtcSdpPayload,
    webrtcAnswer: {
      callId: CALL_ID,
      sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n',
    } satisfies WebRtcSdpPayload,
    webrtcIce: {
      callId: CALL_ID,
      candidate: {
        candidate: 'candidate:1 1 UDP 2122260223 10.30.0.10 3478 typ relay',
        sdpMid: '0',
        sdpMLineIndex: 0,
      },
    } satisfies WebRtcIcePayload,
    callIncoming: {
      callId: CALL_ID,
      bookingId: BOOKING_ID,
      roomNumber: '101',
      guestName: 'A. Naik',
      startedAt: CHECK_IN_AT,
    } satisfies CallIncomingPayload,
    callAccepted: {
      callId: CALL_ID,
      turnUrl: 'turn:10.30.0.10:3478',
      turnUrls: ['turn:10.30.0.10:3478'],
      turnUsername: '1700000000:guest',
      turnPassword: 'example-hmac-credential',
      ttl: 3600,
    } satisfies CallAcceptedPayload,
    callDeclined: { callId: CALL_ID, reason: 'Reception busy' } satisfies CallDeclinedPayload,
    callBusy: {
      callId: CALL_ID,
      message: 'Reception is on another call',
    } satisfies CallBusyPayload,
    callEnded: {
      callId: CALL_ID,
      reason: 'hangup',
      outcome: 'answered',
    } satisfies CallEndedPayload,
    bookingRevoked: { bookingId: BOOKING_ID, reason: 'checkout' } satisfies BookingRevokedPayload,
    routerStatus: {
      ok: true,
      latencyMs: 12,
      at: CHECK_IN_AT,
    } satisfies RouterStatusPayload,
  },
} as const;
