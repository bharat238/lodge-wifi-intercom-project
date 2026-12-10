import { z } from 'zod';

export const APP_NAME = 'LodgeLink';

export const UuidSchema = z.uuid();
export const IsoDateTimeSchema = z.iso.datetime();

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

export const StaffRoleSchema = z.enum(['admin', 'receptionist']);
export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const BookingStatusSchema = z.enum([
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
  'block_sessions',
  'disable_user',
  'remove_active',
  'remove_cookies',
  'remove_user',
  'verify',
]);
export type RevocationStep = z.infer<typeof RevocationStepSchema>;

export const RevocationJobStatusSchema = z.enum(['pending', 'running', 'succeeded', 'failed']);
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
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'ROOM_OCCUPIED',
  'RATE_LIMITED',
  'INVALID_CODE',
  'CODE_EXPIRED',
  'CODE_USED',
  'ACCOUNT_LOCKED',
  'ROUTER_UNAVAILABLE',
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
