import { z } from 'zod';

export const APP_NAME = 'LodgeLink';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime();
export const IsoDateTimeWithOffsetSchema = z.iso.datetime({ offset: true });

export const IdParamSchema = z.strictObject({
  id: UuidSchema,
});
export type IdParam = z.infer<typeof IdParamSchema>;

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const PaginationMetaSchema = z.object({
  page: z.number().int().min(1),
  limit: z.number().int().min(1).max(100),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

export const StaffRoleSchema = z.enum(['admin', 'manager', 'receptionist']);
export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const BookingStatusSchema = z.enum([
  'scheduled',
  'provisioning',
  'active',
  'revoking',
  'closed',
  'cancelled',
]);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const VoucherStatusSchema = z.enum(['active', 'disabled', 'revoked']);
export type VoucherStatus = z.infer<typeof VoucherStatusSchema>;

export const CallStatusSchema = z.enum([
  'ringing',
  'accepted',
  'ended',
  'missed',
  'declined',
  'busy',
]);
export type CallStatus = z.infer<typeof CallStatusSchema>;

export const CallEndReasonSchema = z.enum([
  'hangup',
  'timeout',
  'revoked',
  'disconnect',
  'declined',
  'busy',
]);
export type CallEndReason = z.infer<typeof CallEndReasonSchema>;

export const RevocationStepSchema = z.enum([
  'block_guest',
  'end_calls',
  'disable_user',
  'drop_sessions',
  'drop_cookies',
  'drop_hosts',
  'remove_user',
  'remove_scheduler',
  'verify_clean',
]);
export type RevocationStep = z.infer<typeof RevocationStepSchema>;

export const RevocationJobStepSchema = z.strictObject({
  step: RevocationStepSchema,
  completedAt: IsoDateTimeSchema,
});
export type RevocationJobStep = z.infer<typeof RevocationJobStepSchema>;

export const RevocationJobStatusSchema = z.enum([
  'queued',
  'running',
  'verifying',
  'done',
  'failed_retrying',
]);
export type RevocationJobStatus = z.infer<typeof RevocationJobStatusSchema>;

export const RouterHealthStatusSchema = z.enum(['online', 'offline', 'degraded']);
export type RouterHealthStatus = z.infer<typeof RouterHealthStatusSchema>;

export const ActorTypeSchema = z.enum(['staff', 'guest', 'system']);
export type ActorType = z.infer<typeof ActorTypeSchema>;

export const AuditResultSchema = z.enum(['success', 'failure', 'denied']);
export type AuditResult = z.infer<typeof AuditResultSchema>;

export const ApiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'CSRF_REJECTED',
  'NOT_FOUND',
  'CONFLICT',
  'INVALID_CREDENTIALS',
  'LOCKED',
  'TOTP_REQUIRED',
  'WEAK_PASSWORD',
  'ROOM_OCCUPIED',
  'ROOM_NOT_AVAILABLE',
  'RATE_LIMITED',
  'INVALID_PHONE',
  'INVALID_WINDOW',
  'INVALID_CODE',
  'NOT_YET_CHECKED_IN',
  'STAY_ENDED',
  'CODE_ALREADY_USED',
  'TOO_MANY',
  'CODE_EXPIRED',
  'CODE_USED',
  'ACCOUNT_LOCKED',
  'NOT_SCHEDULED',
  'STAY_NOT_ACTIVE',
  'ROUTER_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'CALL_BUSY',
  'INTERNAL_ERROR',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const OkResponseSchema = z.object({
  ok: z.literal(true),
});
export type OkResponse = z.infer<typeof OkResponseSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('server'),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
