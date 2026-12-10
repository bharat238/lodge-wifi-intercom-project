import { z } from 'zod';
import {
  ActorTypeSchema,
  AuditResultSchema,
  BookingStatusSchema,
  CallEndReasonSchema,
  CallStatusSchema,
  IsoDateTimeSchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
  RevocationJobStatusSchema,
  RevocationStepSchema,
  RouterHealthStatusSchema,
  StaffRoleSchema,
  UuidSchema,
  VoucherStatusSchema,
} from './common.js';

// --- Shared domain entities ---

export const StaffMemberSchema = z.object({
  id: UuidSchema,
  username: z.string().min(1),
  role: StaffRoleSchema,
  active: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type StaffMember = z.infer<typeof StaffMemberSchema>;

export const RoomSchema = z.object({
  id: UuidSchema,
  number: z.string().min(1),
  active: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Room = z.infer<typeof RoomSchema>;

export const BookingSchema = z.object({
  id: UuidSchema,
  roomId: UuidSchema,
  guestName: z.string().min(1),
  phone: z.string().min(1),
  deviceLimit: z.number().int().min(1).max(10),
  checkInAt: IsoDateTimeSchema,
  checkOutAt: IsoDateTimeSchema,
  status: BookingStatusSchema,
  closedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Booking = z.infer<typeof BookingSchema>;

export const BookingSummarySchema = BookingSchema.extend({
  roomNumber: z.string().min(1),
  activeDevices: z.number().int().nonnegative(),
});
export type BookingSummary = z.infer<typeof BookingSummarySchema>;

export const RoomWithBookingSchema = RoomSchema.extend({
  currentBooking: BookingSummarySchema.nullable(),
});
export type RoomWithBooking = z.infer<typeof RoomWithBookingSchema>;

export const GuestDeviceSummarySchema = z.object({
  id: UuidSchema,
  deviceName: z.string().nullable(),
  activatedAt: IsoDateTimeSchema,
  expiresAt: IsoDateTimeSchema,
  revokedAt: IsoDateTimeSchema.nullable(),
});
export type GuestDeviceSummary = z.infer<typeof GuestDeviceSummarySchema>;

export const RevocationJobSchema = z.object({
  id: UuidSchema,
  bookingId: UuidSchema,
  step: RevocationStepSchema,
  status: RevocationJobStatusSchema,
  attempts: z.number().int().nonnegative(),
  nextRunAt: IsoDateTimeSchema,
  lastError: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type RevocationJob = z.infer<typeof RevocationJobSchema>;

export const CallRecordSchema = z.object({
  id: UuidSchema,
  bookingId: UuidSchema,
  roomNumber: z.string().min(1),
  staffId: UuidSchema.nullable(),
  status: CallStatusSchema,
  startedAt: IsoDateTimeSchema,
  answeredAt: IsoDateTimeSchema.nullable(),
  endedAt: IsoDateTimeSchema.nullable(),
  endReason: CallEndReasonSchema.nullable(),
});
export type CallRecord = z.infer<typeof CallRecordSchema>;

export const NetworkSessionSchema = z.object({
  id: UuidSchema,
  bookingId: UuidSchema,
  mac: z.string().min(1),
  ip: z.string().min(1),
  startedAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema.nullable(),
  bytesIn: z.number().int().nonnegative(),
  bytesOut: z.number().int().nonnegative(),
});
export type NetworkSession = z.infer<typeof NetworkSessionSchema>;

export const AuditEventSchema = z.object({
  id: UuidSchema,
  actorType: ActorTypeSchema,
  actorId: UuidSchema.nullable(),
  action: z.string().min(1),
  targetType: z.string().min(1),
  targetId: UuidSchema.nullable(),
  result: AuditResultSchema,
  ip: z.string().nullable(),
  meta: z.record(z.string(), z.unknown()),
  createdAt: IsoDateTimeSchema,
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

// --- Auth ---

export const LoginRequestSchema = z.strictObject({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
  totpCode: z
    .string()
    .regex(/^\d{6}$/, { error: 'TOTP code must be 6 digits' })
    .optional(),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthMeResponseSchema = z.object({
  staff: StaffMemberSchema,
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;
export type LoginResponse = AuthMeResponse;

// --- Rooms ---

export const ListRoomsQuerySchema = z.object({
  active: z.enum(['true', 'false']).optional(),
});
export type ListRoomsQuery = z.infer<typeof ListRoomsQuerySchema>;

export const ListRoomsResponseSchema = z.object({
  rooms: z.array(RoomWithBookingSchema),
});
export type ListRoomsResponse = z.infer<typeof ListRoomsResponseSchema>;

export const CreateRoomRequestSchema = z.strictObject({
  number: z.string().trim().min(1).max(20),
  active: z.boolean().default(true),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const UpdateRoomRequestSchema = z
  .strictObject({
    number: z.string().trim().min(1).max(20).optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => value.number !== undefined || value.active !== undefined, {
    error: 'At least one field must be provided',
  });
export type UpdateRoomRequest = z.infer<typeof UpdateRoomRequestSchema>;

export const RoomResponseSchema = z.object({
  room: RoomSchema,
});
export type RoomResponse = z.infer<typeof RoomResponseSchema>;

// --- Staff ---

export const ListStaffResponseSchema = z.object({
  staff: z.array(StaffMemberSchema),
});
export type ListStaffResponse = z.infer<typeof ListStaffResponseSchema>;

export const CreateStaffRequestSchema = z.strictObject({
  username: z.string().trim().min(3).max(64),
  password: z.string().min(12).max(256),
  role: StaffRoleSchema,
  active: z.boolean().default(true),
});
export type CreateStaffRequest = z.infer<typeof CreateStaffRequestSchema>;

export const UpdateStaffRequestSchema = z
  .strictObject({
    role: StaffRoleSchema.optional(),
    active: z.boolean().optional(),
    password: z.string().min(12).max(256).optional(),
  })
  .refine(
    (value) =>
      value.role !== undefined || value.active !== undefined || value.password !== undefined,
    {
      error: 'At least one field must be provided',
    },
  );
export type UpdateStaffRequest = z.infer<typeof UpdateStaffRequestSchema>;

export const StaffResponseSchema = z.object({
  staff: StaffMemberSchema,
});
export type StaffResponse = z.infer<typeof StaffResponseSchema>;

// --- Bookings ---

export const ListBookingsQuerySchema = PaginationQuerySchema.extend({
  status: BookingStatusSchema.optional(),
  roomId: UuidSchema.optional(),
});
export type ListBookingsQuery = z.infer<typeof ListBookingsQuerySchema>;

export const ListBookingsResponseSchema = z.object({
  bookings: z.array(BookingSummarySchema),
  pagination: PaginationMetaSchema,
});
export type ListBookingsResponse = z.infer<typeof ListBookingsResponseSchema>;

export const CreateBookingRequestSchema = z.strictObject({
  roomId: UuidSchema,
  guestName: z.string().trim().min(1).max(120),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[1-9]\d{6,14}$/, { error: 'Invalid phone number' }),
  deviceLimit: z.number().int().min(1).max(10),
  checkOutAt: IsoDateTimeSchema,
});
export type CreateBookingRequest = z.infer<typeof CreateBookingRequestSchema>;

export const CreateBookingResponseSchema = z.object({
  booking: BookingSchema,
  wifiToken: z.string().length(8),
  activationCode: z.string().min(6).max(32),
  activationExpiresAt: IsoDateTimeSchema,
});
export type CreateBookingResponse = z.infer<typeof CreateBookingResponseSchema>;

export const BookingDetailResponseSchema = z.object({
  booking: BookingSchema,
  room: RoomSchema,
  voucherStatus: VoucherStatusSchema.nullable(),
  guestDevices: z.array(GuestDeviceSummarySchema),
  calls: z.array(CallRecordSchema),
  revocationJob: RevocationJobSchema.nullable(),
});
export type BookingDetailResponse = z.infer<typeof BookingDetailResponseSchema>;

export const ExtendBookingRequestSchema = z.strictObject({
  checkOutAt: IsoDateTimeSchema,
});
export type ExtendBookingRequest = z.infer<typeof ExtendBookingRequestSchema>;

export const BookingResponseSchema = z.object({
  booking: BookingSchema,
});
export type BookingResponse = z.infer<typeof BookingResponseSchema>;

export const CheckoutBookingResponseSchema = z.object({
  booking: BookingSchema,
  revocationJob: RevocationJobSchema,
});
export type CheckoutBookingResponse = z.infer<typeof CheckoutBookingResponseSchema>;

export const ReissueCodeResponseSchema = z.object({
  activationCode: z.string().min(6).max(32),
  expiresAt: IsoDateTimeSchema,
});
export type ReissueCodeResponse = z.infer<typeof ReissueCodeResponseSchema>;

export const BookingSessionsResponseSchema = z.object({
  sessions: z.array(NetworkSessionSchema),
  pagination: PaginationMetaSchema,
});
export type BookingSessionsResponse = z.infer<typeof BookingSessionsResponseSchema>;

// --- Calls, Router Health, Audit ---

export const ListCallsQuerySchema = PaginationQuerySchema.extend({
  status: CallStatusSchema.optional(),
  bookingId: UuidSchema.optional(),
});
export type ListCallsQuery = z.infer<typeof ListCallsQuerySchema>;

export const ListCallsResponseSchema = z.object({
  calls: z.array(CallRecordSchema),
  pagination: PaginationMetaSchema,
});
export type ListCallsResponse = z.infer<typeof ListCallsResponseSchema>;

export const RouterHealthResponseSchema = z.object({
  status: RouterHealthStatusSchema,
  checkedAt: IsoDateTimeSchema,
  latencyMs: z.number().int().nonnegative().nullable(),
  message: z.string().nullable(),
});
export type RouterHealthResponse = z.infer<typeof RouterHealthResponseSchema>;

export const ListAuditQuerySchema = PaginationQuerySchema.extend({
  actorType: ActorTypeSchema.optional(),
  action: z.string().trim().min(1).max(80).optional(),
});
export type ListAuditQuery = z.infer<typeof ListAuditQuerySchema>;

export const ListAuditResponseSchema = z.object({
  events: z.array(AuditEventSchema),
  pagination: PaginationMetaSchema,
});
export type ListAuditResponse = z.infer<typeof ListAuditResponseSchema>;

// --- Guest ---

export const GuestActivateRequestSchema = z.strictObject({
  code: z.string().trim().min(6).max(32),
  deviceName: z.string().trim().min(1).max(80).optional(),
});
export type GuestActivateRequest = z.infer<typeof GuestActivateRequestSchema>;

export const GuestMeResponseSchema = z.object({
  bookingId: UuidSchema,
  roomNumber: z.string().min(1),
  guestName: z.string().min(1),
  checkInAt: IsoDateTimeSchema,
  checkOutAt: IsoDateTimeSchema,
  status: BookingStatusSchema,
  wifiToken: z.string().length(8),
});
export type GuestMeResponse = z.infer<typeof GuestMeResponseSchema>;

export const GuestActivateResponseSchema = z.object({
  token: z.string().min(16),
  guest: GuestMeResponseSchema,
});
export type GuestActivateResponse = z.infer<typeof GuestActivateResponseSchema>;
