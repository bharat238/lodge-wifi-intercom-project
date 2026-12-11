import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const baseColumns = {
  id: uuid('id').defaultRandom().primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const staff = pgTable(
  'staff',
  {
    ...baseColumns,
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull(),
    totpSecretEnc: text('totp_secret_enc'),
    active: boolean('active').notNull().default(true),
    failedCount: integer('failed_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('staff_username_uidx').on(table.username),
    check('staff_role_check', sql`${table.role} in ('admin', 'receptionist')`),
    check('staff_failed_count_check', sql`${table.failedCount} >= 0`),
  ],
);

export const staffSessions = pgTable(
  'staff_sessions',
  {
    ...baseColumns,
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('staff_sessions_token_hash_uidx').on(table.tokenHash),
    index('staff_sessions_staff_id_idx').on(table.staffId),
  ],
);

export const rooms = pgTable(
  'rooms',
  {
    ...baseColumns,
    number: text('number').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [uniqueIndex('rooms_number_uidx').on(table.number)],
);

export const bookings = pgTable(
  'bookings',
  {
    ...baseColumns,
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'restrict' }),
    guestName: text('guest_name').notNull(),
    phone: text('phone').notNull(),
    deviceLimit: integer('device_limit').notNull(),
    checkInAt: timestamp('check_in_at', { withTimezone: true }).notNull(),
    checkOutAt: timestamp('check_out_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('provisioning'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('bookings_one_open_per_room_uidx')
      .on(table.roomId)
      .where(sql`${table.status} in ('provisioning', 'active', 'revoking')`),
    index('bookings_status_checkout_idx').on(table.status, table.checkOutAt),
    check(
      'bookings_device_limit_check',
      sql`${table.deviceLimit} >= 1 and ${table.deviceLimit} <= 10`,
    ),
    check(
      'bookings_status_check',
      sql`${table.status} in ('provisioning', 'active', 'revoking', 'closed', 'cancelled')`,
    ),
    check('bookings_checkout_after_checkin_check', sql`${table.checkOutAt} > ${table.checkInAt}`),
  ],
);

export const wifiVouchers = pgTable(
  'wifi_vouchers',
  {
    ...baseColumns,
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    routerUsername: text('router_username').notNull(),
    secretEnc: text('secret_enc').notNull(),
    status: text('status').notNull().default('active'),
  },
  (table) => [
    uniqueIndex('wifi_vouchers_booking_id_uidx').on(table.bookingId),
    uniqueIndex('wifi_vouchers_router_username_uidx').on(table.routerUsername),
    check('wifi_vouchers_status_check', sql`${table.status} in ('active', 'disabled', 'revoked')`),
  ],
);

export const activationCodes = pgTable(
  'activation_codes',
  {
    ...baseColumns,
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
  },
  (table) => [
    uniqueIndex('activation_codes_code_hash_uidx').on(table.codeHash),
    index('activation_codes_booking_id_idx').on(table.bookingId),
    check('activation_codes_attempts_check', sql`${table.attempts} >= 0`),
  ],
);

export const guestSessions = pgTable(
  'guest_sessions',
  {
    ...baseColumns,
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    deviceName: text('device_name'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('guest_sessions_token_hash_uidx').on(table.tokenHash),
    index('guest_sessions_booking_id_idx').on(table.bookingId),
  ],
);

export const calls = pgTable(
  'calls',
  {
    ...baseColumns,
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    staffId: uuid('staff_id').references(() => staff.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('ringing'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    endReason: text('end_reason'),
  },
  (table) => [
    index('calls_booking_id_idx').on(table.bookingId),
    index('calls_status_idx').on(table.status),
    check(
      'calls_status_check',
      sql`${table.status} in ('ringing', 'accepted', 'ended', 'missed', 'declined', 'busy')`,
    ),
    check(
      'calls_end_reason_check',
      sql`${table.endReason} is null or ${table.endReason} in ('hangup', 'timeout', 'revoked', 'disconnect', 'declined', 'busy')`,
    ),
  ],
);

export const revocationJobs = pgTable(
  'revocation_jobs',
  {
    ...baseColumns,
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    step: text('step').notNull().default('block_sessions'),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
  },
  (table) => [
    uniqueIndex('revocation_jobs_booking_id_uidx').on(table.bookingId),
    index('revocation_jobs_status_next_run_idx').on(table.status, table.nextRunAt),
    check(
      'revocation_jobs_step_check',
      sql`${table.step} in ('block_sessions', 'disable_user', 'remove_active', 'remove_cookies', 'remove_user', 'verify')`,
    ),
    check(
      'revocation_jobs_status_check',
      sql`${table.status} in ('pending', 'running', 'succeeded', 'failed')`,
    ),
    check('revocation_jobs_attempts_check', sql`${table.attempts} >= 0`),
  ],
);

export const networkSessions = pgTable(
  'network_sessions',
  {
    ...baseColumns,
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    mac: text('mac').notNull(),
    ip: text('ip').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    bytesIn: bigint('bytes_in', { mode: 'number' }).notNull().default(0),
    bytesOut: bigint('bytes_out', { mode: 'number' }).notNull().default(0),
  },
  (table) => [
    index('network_sessions_booking_id_idx').on(table.bookingId),
    index('network_sessions_started_at_idx').on(table.startedAt),
    check('network_sessions_bytes_in_check', sql`${table.bytesIn} >= 0`),
    check('network_sessions_bytes_out_check', sql`${table.bytesOut} >= 0`),
  ],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    ...baseColumns,
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id'),
    result: text('result').notNull(),
    ip: text('ip'),
    meta: jsonb('meta')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (table) => [
    index('audit_events_created_at_idx').on(table.createdAt),
    index('audit_events_action_idx').on(table.action),
    check('audit_events_actor_type_check', sql`${table.actorType} in ('staff', 'guest', 'system')`),
    check('audit_events_result_check', sql`${table.result} in ('success', 'failure', 'denied')`),
  ],
);

export const schema = {
  staff,
  staffSessions,
  rooms,
  bookings,
  wifiVouchers,
  activationCodes,
  guestSessions,
  calls,
  revocationJobs,
  networkSessions,
  auditEvents,
};
