import { z } from 'zod';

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

export const LoginSchema = z.object({
  username: z.string().trim().min(2).max(64),
  password: z.string().min(4).max(128),
  totpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/)
    .optional(),
});

export const CreateRoomSchema = z.object({
  roomNumber: z
    .string()
    .trim()
    .min(1, 'Room number is required')
    .max(12, 'Room number must be 12 characters or fewer')
    .regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers, or hyphens only'),
  floor: z.string().trim().min(1).max(24).default('Ground'),
  roomType: z.enum(['Standard', 'Deluxe', 'Suite']).default('Standard'),
  notes: z.string().trim().max(240).default(''),
});

export const UpdateRoomSchema = z.object({
  roomNumber: z
    .string()
    .trim()
    .min(1)
    .max(12)
    .regex(/^[A-Za-z0-9-]+$/)
    .optional(),
  floor: z.string().trim().min(1).max(24).optional(),
  roomType: z.enum(['Standard', 'Deluxe', 'Suite']).optional(),
  isActive: z.boolean().optional(),
  notes: z.string().trim().max(240).optional(),
});

export const CreateBookingSchema = z.object({
  roomId: z.number().int().positive(),
  guestName: z.string().trim().min(2, 'Guest name must be at least 2 characters').max(80),
  guestPhone: z
    .string()
    .trim()
    .transform((val) => val.replace(/[\s-]/g, ''))
    .refine(
      (val) => /^(\+91)?[6-9]\d{9}$/.test(val),
      'Enter a valid 10-digit Indian mobile number (with or without +91)',
    )
    .transform((val) => (val.startsWith('+91') ? val : `+91${val}`)),
  checkOutAt: z.string().datetime({ offset: true }).or(z.string().min(10)),
  deviceLimit: z.number().int().min(1).max(5).default(2),
});

export const ExtendBookingSchema = z.object({
  checkOutAt: z.string().min(10),
});

export const UpdateRequestSchema = z.object({
  status: z.enum(['CONFIRMED', 'COMPLETED']),
});

export const CreateStaffSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[a-z0-9_.-]+$/i, 'Use letters, numbers, dots, underscores, or hyphens'),
  displayName: z.string().trim().min(2).max(64),
  email: z.string().trim().email().max(120),
  role: z.enum(['admin', 'receptionist']),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const UpdateStaffSchema = z.object({
  displayName: z.string().trim().min(2).max(64).optional(),
  role: z.enum(['admin', 'receptionist']).optional(),
  isActive: z.boolean().optional(),
  unlockAccount: z.boolean().optional(),
  resetPassword: z.string().min(8).max(128).optional(),
});

export const VerifyTotpSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit authenticator code'),
});

export const SimulateGuestRequestSchema = z.object({
  bookingId: z.number().int().positive(),
  requestType: z.enum(['WATER_BOTTLE', 'FRESH_TOWELS', 'ROOM_CLEANING', 'LATE_CHECKOUT']),
  note: z.string().trim().max(200).optional(),
});

export const SimulateGuestCallSchema = z.object({
  bookingId: z.number().int().positive(),
});

export function formatTokenGrouped(token: string): string {
  const clean = token.replace(/\s+/g, '').toUpperCase();
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 4)} ${clean.slice(4)}`;
}
