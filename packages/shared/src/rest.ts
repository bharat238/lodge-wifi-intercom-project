import { z } from 'zod';
import {
  ActorTypeSchema,
  AuditResultSchema,
  BookingStatusSchema,
  CallEndReasonSchema,
  CallStatusSchema,
  IsoDateTimeSchema,
  IsoDateTimeWithOffsetSchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
  RevocationJobStatusSchema,
  RevocationJobStepSchema,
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
  floor: z.number().int().nullable().optional(),
  roomType: z.string().nullable().optional(),
  createdAt: IsoDateTimeSchema.optional(),
  updatedAt: IsoDateTimeSchema.optional(),
});
export type Room = z.infer<typeof RoomSchema>;

export const BookingSchema = z.object({
  id: UuidSchema,
  roomId: UuidSchema,
  guestName: z.string().min(1),
  guestPhone: z.string().regex(/^\+91[6-9]\d{9}$/),
  deviceLimit: z.number().int().min(1).max(5),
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
  status: RevocationJobStatusSchema,
  attempts: z.number().int().nonnegative(),
  nextAttemptAt: IsoDateTimeSchema,
  steps: z.array(RevocationJobStepSchema),
  lastError: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  doneAt: IsoDateTimeSchema.nullable(),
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
  username: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(1024),
  totp: z
    .string()
    .regex(/^\d{6}$/, { error: 'TOTP code must be 6 digits' })
    .optional(),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const ChangePasswordRequestSchema = z.strictObject({
  currentPassword: z.string().min(1).max(1024),
  newPassword: z.string().min(12).max(128),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const AuthMeResponseSchema = z.object({
  staff: StaffMemberSchema,
  csrfToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  mustChangePassword: z.boolean(),
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;
export type LoginResponse = AuthMeResponse;

// --- Rooms ---

export const ListRoomsQuerySchema = z.strictObject({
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
  guestName: z
    .string()
    .trim()
    .max(80)
    .transform((value) => stripControlCharacters(value).trim())
    .pipe(z.string().min(1).max(80)),
  guestPhone: z
    .string()
    .trim()
    .regex(/^(?:[6-9]\d{9}|\+91[6-9]\d{9})$/, { error: 'Invalid Indian phone number' })
    .transform((value) => (value.startsWith('+91') ? value : `+91${value}`)),
  checkInAt: IsoDateTimeWithOffsetSchema.optional(),
  checkOutAt: IsoDateTimeWithOffsetSchema,
  deviceLimit: z.number().int().min(1).max(5).optional(),
});
export type CreateBookingRequest = z.infer<typeof CreateBookingRequestSchema>;

function stripControlCharacters(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const codePoint = character.codePointAt(0);
      return (
        codePoint !== undefined && codePoint >= 0x20 && !(codePoint >= 0x7f && codePoint <= 0x9f)
      );
    })
    .join('');
}

export const WhatsappBundleSchema = z.object({
  mode: z.literal('link'),
  link: z.url(),
  text: z.string().max(700),
});
export type WhatsappBundle = z.infer<typeof WhatsappBundleSchema>;

export const CreateBookingResponseSchema = z.object({
  booking: BookingSchema,
  wifiToken: z.string().length(10),
  activationCode: z.string().length(8),
  activationExpiresAt: IsoDateTimeSchema,
  whatsapp: WhatsappBundleSchema,
  apkUrl: z.url(),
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
  newCheckOutAt: IsoDateTimeWithOffsetSchema,
  reason: z.string().trim().min(1).max(200),
});
export type ExtendBookingRequest = z.infer<typeof ExtendBookingRequestSchema>;

export const CheckoutBookingRequestSchema = z.strictObject({
  reason: z.string().trim().min(1).max(200).optional(),
});
export type CheckoutBookingRequest = z.infer<typeof CheckoutBookingRequestSchema>;

export const CancelBookingRequestSchema = z.strictObject({
  reason: z.string().trim().min(1).max(200),
});
export type CancelBookingRequest = z.infer<typeof CancelBookingRequestSchema>;

export const CheckInNowRequestSchema = z.strictObject({});
export type CheckInNowRequest = z.infer<typeof CheckInNowRequestSchema>;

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

// --- APK releases and downloads ---

const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, {
  error: 'SHA-256 must be 64 lowercase hex characters',
});

/** Install steps shown on the guest download page and in the admin console. */
export const APK_INSTALL_STEPS = [
  'Tap Download APK and wait for the file to finish downloading.',
  'Open the downloaded file from the notification shade or the Files app.',
  'Allow your browser to install unknown apps when Android asks.',
  'Tap Install and wait for LodgeLink to finish installing.',
  'Open LodgeLink and type the 8 character activation code reception gave you.',
] as const;

export const ApkReleaseSchema = z.object({
  id: UuidSchema,
  versionName: z.string().min(1).max(64),
  versionCode: z.number().int().positive(),
  fileName: z.string().min(1),
  sha256: sha256HexSchema,
  sizeBytes: z.number().int().positive(),
  isCurrent: z.boolean(),
  uploadedBy: UuidSchema,
  createdAt: IsoDateTimeSchema,
});
export type ApkRelease = z.infer<typeof ApkReleaseSchema>;

export const ListApkReleasesResponseSchema = z.object({
  releases: z.array(ApkReleaseSchema),
});
export type ListApkReleasesResponse = z.infer<typeof ListApkReleasesResponseSchema>;

export const ApkReleaseResponseSchema = z.object({
  release: ApkReleaseSchema,
});
export type ApkReleaseResponse = z.infer<typeof ApkReleaseResponseSchema>;

export const ApkUploadFieldsSchema = z.strictObject({
  versionName: z.string().trim().min(1).max(64),
  versionCode: z.coerce.number().int().positive().max(2_147_483_647),
});
export type ApkUploadFields = z.infer<typeof ApkUploadFieldsSchema>;

export const ApkReleaseIdParamSchema = z.strictObject({ id: UuidSchema });
export type ApkReleaseIdParam = z.infer<typeof ApkReleaseIdParamSchema>;

export const ApkDownloadInfoResponseSchema = z.object({
  release: z
    .object({
      versionName: z.string().min(1).max(64),
      versionCode: z.number().int().positive(),
      fileName: z.string().min(1),
      sha256: sha256HexSchema,
      sizeBytes: z.number().int().positive(),
      publishedAt: IsoDateTimeSchema,
    })
    .nullable(),
  downloadUrl: z.string().min(1),
  caUrl: z.string().min(1),
  installSteps: z.array(z.string().min(1)).min(1),
});
export type ApkDownloadInfoResponse = z.infer<typeof ApkDownloadInfoResponseSchema>;

// --- Guest ---
