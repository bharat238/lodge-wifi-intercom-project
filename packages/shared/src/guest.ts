import { z } from 'zod';
import { UuidSchema } from './common.js';

const activationCodePattern = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
const activationCodeInput = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .transform((value) => value.toUpperCase().replace(/[\s-]/g, ''))
  .pipe(z.string().regex(activationCodePattern));

const sanitizedLabel = z
  .string()
  .max(120)
  .transform((value) => stripGuestControlCharacters(value).trim())
  .pipe(z.string().min(1).max(60));

export const GuestActivateRequestSchema = z.strictObject({
  code: activationCodeInput,
  deviceId: UuidSchema,
  deviceLabel: sanitizedLabel.optional(),
});
export type GuestActivateRequest = z.infer<typeof GuestActivateRequestSchema>;

export const GuestSessionSchema = z.strictObject({
  roomLabel: z.string().min(1),
  guestName: z.string().min(1),
  wifiToken: z.string().regex(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}$/),
  wifiSsid: z.string().min(1),
  checkInTimeMillis: z.number().int().nonnegative(),
  validTillMillis: z.number().int().positive(),
  captivePortalUrl: z.url().nullable(),
});
export type GuestSession = z.infer<typeof GuestSessionSchema>;

export const GuestLodgeInfoSchema = z.strictObject({
  lodgeName: z.string().min(1),
  wifiSsid: z.string().min(1),
  receptionHours: z.string().nullable(),
  helpText: z.string().nullable(),
});
export type GuestLodgeInfo = z.infer<typeof GuestLodgeInfoSchema>;

export const GuestLodgeInfoResponseSchema = z.strictObject({
  lodgeInfo: GuestLodgeInfoSchema,
  serverTime: z.number().int().nonnegative(),
});
export type GuestLodgeInfoResponse = z.infer<typeof GuestLodgeInfoResponseSchema>;

export const GuestActivateResponseSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  session: GuestSessionSchema,
  serverTime: z.number().int().nonnegative(),
});
export type GuestActivateResponse = z.infer<typeof GuestActivateResponseSchema>;

export const GuestRequestApiKeySchema = z.enum([
  'WATER_BOTTLE',
  'FRESH_TOWELS',
  'ROOM_CLEANING',
  'LATE_CHECKOUT',
]);
export type GuestRequestApiKey = z.infer<typeof GuestRequestApiKeySchema>;

export const GuestRequestTypeSchema = z.enum([
  'water_bottle',
  'fresh_towels',
  'room_cleaning',
  'late_checkout',
]);
export type GuestRequestType = z.infer<typeof GuestRequestTypeSchema>;

export const GuestRequestTypeMap = {
  WATER_BOTTLE: 'water_bottle',
  FRESH_TOWELS: 'fresh_towels',
  ROOM_CLEANING: 'room_cleaning',
  LATE_CHECKOUT: 'late_checkout',
} as const satisfies Record<GuestRequestApiKey, GuestRequestType>;

export function toServerGuestRequestType(apiKey: GuestRequestApiKey): GuestRequestType {
  return GuestRequestTypeMap[apiKey];
}

export function toGuestRequestApiKey(type: GuestRequestType): GuestRequestApiKey {
  const entry = Object.entries(GuestRequestTypeMap).find(([, value]) => value === type);
  if (!entry) {
    throw new Error('Unsupported guest request type');
  }
  return GuestRequestApiKeySchema.parse(entry[0]);
}

export const GuestRequestStatusSchema = z.enum(['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED']);
export type GuestRequestStatus = z.infer<typeof GuestRequestStatusSchema>;

export const GuestRequestSchema = z.strictObject({
  id: UuidSchema,
  type: GuestRequestApiKeySchema,
  status: GuestRequestStatusSchema,
  createdAtMillis: z.number().int().nonnegative(),
});
export type GuestRequest = z.infer<typeof GuestRequestSchema>;

export const GuestCreateRequestSchema = z.strictObject({
  type: GuestRequestApiKeySchema,
  note: z
    .string()
    .max(400)
    .transform((value) => stripGuestControlCharacters(value).trim())
    .pipe(z.string().max(200))
    .optional(),
});
export type GuestCreateRequest = z.infer<typeof GuestCreateRequestSchema>;

export const GuestCreateRequestResponseSchema = z.strictObject({
  request: GuestRequestSchema,
});
export type GuestCreateRequestResponse = z.infer<typeof GuestCreateRequestResponseSchema>;

export const GuestRequestsResponseSchema = z.strictObject({
  requests: z.array(GuestRequestSchema),
  serverTime: z.number().int().nonnegative(),
});
export type GuestRequestsResponse = z.infer<typeof GuestRequestsResponseSchema>;

export const GuestMeResponseSchema = z.strictObject({
  session: GuestSessionSchema,
  requests: z.array(GuestRequestSchema),
  serverTime: z.number().int().nonnegative(),
});
export type GuestMeResponse = z.infer<typeof GuestMeResponseSchema>;

export const GuestApiErrorCodeSchema = z.enum([
  'INVALID_CODE',
  'NOT_YET_CHECKED_IN',
  'STAY_ENDED',
  'CODE_ALREADY_USED',
  'RATE_LIMITED',
  'UNAUTHORIZED',
  'TOO_MANY',
  'VALIDATION_ERROR',
  'SERVICE_UNAVAILABLE',
]);
export type GuestApiErrorCode = z.infer<typeof GuestApiErrorCodeSchema>;

export const GuestApiErrorSchema = z.strictObject({
  error: z.strictObject({
    code: GuestApiErrorCodeSchema,
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type GuestApiError = z.infer<typeof GuestApiErrorSchema>;

function stripGuestControlCharacters(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const codePoint = character.codePointAt(0);
      return (
        codePoint !== undefined && codePoint >= 0x20 && !(codePoint >= 0x7f && codePoint <= 0x9f)
      );
    })
    .join('');
}
