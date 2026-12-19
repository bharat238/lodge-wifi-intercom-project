import { sql } from 'drizzle-orm';
import {
  bigserial,
  bigint,
  boolean,
  check,
  customType,
  index,
  inet,
  integer,
  jsonb,
  macaddr,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const citext = customType<{ data: string }>({
  dataType: () => 'citext',
});

const bytea = customType<{ data: Buffer }>({
  dataType: () => 'bytea',
});

const tstzrange = customType<{ data: string }>({
  dataType: () => 'tstzrange',
});

export const staffRole = pgEnum('staff_role', ['receptionist', 'manager', 'admin']);
export const bookingStatus = pgEnum('booking_status', [
  'scheduled',
  'provisioning',
  'active',
  'revoking',
  'closed',
  'cancelled',
]);
export const requestType = pgEnum('request_type', [
  'water_bottle',
  'fresh_towels',
  'room_cleaning',
  'late_checkout',
]);
export const requestStatus = pgEnum('request_status', [
  'requested',
  'confirmed',
  'completed',
  'cancelled',
]);
export const callState = pgEnum('call_state', ['ringing', 'accepted', 'connected', 'ended']);
export const callOutcome = pgEnum('call_outcome', [
  'answered',
  'missed',
  'declined',
  'cancelled',
  'busy',
  'failed',
  'ended_at_checkout',
]);
export const callbackRequestStatus = pgEnum('callback_request_status', ['open', 'done']);
export const revocationJobStatus = pgEnum('revocation_job_status', [
  'queued',
  'running',
  'verifying',
  'done',
  'failed_retrying',
]);
export const provisionJobStatus = pgEnum('provision_job_status', [
  'queued',
  'running',
  'done',
  'failed_retrying',
]);
export const whatsappMode = pgEnum('whatsapp_mode', ['link', 'cloud']);
export const whatsappOutboxStatus = pgEnum('whatsapp_outbox_status', [
  'prepared',
  'sent_by_staff',
  'queued',
  'sent',
  'delivered',
  'failed',
]);
export const auditActorType = pgEnum('audit_actor_type', ['staff', 'guest', 'system']);

export const staffUsers = pgTable(
  'staff_users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    username: citext('username').notNull(),
    displayName: text('display_name').notNull(),
    role: staffRole('role').notNull(),
    passwordHash: text('password_hash').notNull(),
    totpSecretEnc: bytea('totp_secret_enc'),
    totpEnabled: boolean('totp_enabled').notNull().default(false),
    recoveryCodeHashes: text('recovery_code_hashes')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isActive: boolean('is_active').notNull().default(true),
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    mustChangePassword: boolean('must_change_password').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('staff_users_username_uidx').on(table.username),
    check('staff_users_failed_login_count_check', sql`${table.failedLoginCount} >= 0`),
  ],
);

export const staffSessions = pgTable(
  'staff_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staffUsers.id, { onDelete: 'cascade' }),
    tokenHash: bytea('token_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
    ip: inet('ip'),
    userAgent: text('user_agent'),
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
    id: uuid('id').defaultRandom().primaryKey(),
    roomNumber: text('room_number').notNull(),
    floor: integer('floor'),
    roomType: text('room_type'),
    isActive: boolean('is_active').notNull().default(true),
    notes: text('notes'),
  },
  (table) => [uniqueIndex('rooms_room_number_uidx').on(table.roomNumber)],
);

export const lodgeSettings = pgTable(
  'lodge_settings',
  {
    id: smallint('id').primaryKey(),
    lodgeName: text('lodge_name').notNull(),
    wifiSsid: text('wifi_ssid').notNull(),
    hotspotLoginUrl: text('hotspot_login_url'),
    defaultCheckoutTime: time('default_checkout_time').notNull().default('11:00:00'),
    breakfastHours: text('breakfast_hours'),
    receptionHours: text('reception_hours'),
    helpText: text('help_text'),
    portalBaseUrl: text('portal_base_url').notNull().default('http://lodge.lan'),
    apiBaseUrl: text('api_base_url').notNull().default('https://lodge.lan'),
    deviceLimitDefault: smallint('device_limit_default').notNull().default(2),
    whatsappMode: whatsappMode('whatsapp_mode').notNull().default('link'),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
  },
  (table) => [
    check('lodge_settings_singleton_check', sql`${table.id} = 1`),
    check(
      'lodge_settings_device_limit_default_check',
      sql`${table.deviceLimitDefault} between 1 and 5`,
    ),
  ],
);

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'restrict' }),
    guestName: text('guest_name').notNull(),
    guestPhoneE164: text('guest_phone_e164').notNull(),
    checkInAt: timestamp('check_in_at', { withTimezone: true }).notNull(),
    checkOutAt: timestamp('check_out_at', { withTimezone: true }).notNull(),
    stayRange: tstzrange('stay_range').generatedAlwaysAs(
      sql` tstzrange(check_in_at, check_out_at)`,
    ),
    status: bookingStatus('status').notNull().default('scheduled'),
    deviceLimit: smallint('device_limit').notNull().default(2),
    routerUsername: text('router_username').notNull(),
    wifiTokenEnc: bytea('wifi_token_enc').notNull(),
    wifiTokenKeyId: smallint('wifi_token_key_id').notNull(),
    activationCodeHash: bytea('activation_code_hash').notNull(),
    activationCodeUsedCount: integer('activation_code_used_count').notNull().default(0),
    activationExpiresAt: timestamp('activation_expires_at', { withTimezone: true }).notNull(),
    guestSessionsRevokedAt: timestamp('guest_sessions_revoked_at', { withTimezone: true }),
    routerProvisionedAt: timestamp('router_provisioned_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => staffUsers.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('bookings_router_username_uidx')
      .on(table.routerUsername)
      .where(sql`${table.status} not in ('closed', 'cancelled')`),
    uniqueIndex('bookings_activation_code_hash_uidx').on(table.activationCodeHash),
    index('bookings_status_check_in_idx').on(table.status, table.checkInAt),
    index('bookings_status_check_out_idx').on(table.status, table.checkOutAt),
    index('bookings_router_username_idx').on(table.routerUsername),
    check('bookings_device_limit_check', sql`${table.deviceLimit} between 1 and 5`),
    check('bookings_activation_code_used_count_check', sql`${table.activationCodeUsedCount} >= 0`),
    check(
      'bookings_activation_expiry_matches_checkout_check',
      sql`${table.activationExpiresAt} = ${table.checkOutAt}`,
    ),
    check('bookings_checkout_after_checkin_check', sql`${table.checkOutAt} > ${table.checkInAt}`),
  ],
);

export const guestSessions = pgTable(
  'guest_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    tokenHash: bytea('token_hash').notNull(),
    deviceIdHash: bytea('device_id_hash').notNull(),
    deviceLabel: text('device_label'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('guest_sessions_token_hash_uidx').on(table.tokenHash),
    index('guest_sessions_booking_id_idx').on(table.bookingId),
  ],
);

export const guestRequests = pgTable(
  'guest_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'restrict' }),
    type: requestType('type').notNull(),
    note: text('note'),
    status: requestStatus('status').notNull().default('requested'),
    handledBy: uuid('handled_by').references(() => staffUsers.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('guest_requests_status_created_at_idx').on(table.status, table.createdAt),
    check(
      'guest_requests_note_length_check',
      sql`${table.note} is null or length(${table.note}) <= 200`,
    ),
  ],
);

export const calls = pgTable(
  'calls',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'restrict' }),
    state: callState('state').notNull().default('ringing'),
    outcome: callOutcome('outcome'),
    acceptedBy: uuid('accepted_by').references(() => staffUsers.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    durationSeconds: integer('duration_seconds'),
  },
  (table) => [
    index('calls_started_at_idx').on(table.startedAt),
    index('calls_booking_id_idx').on(table.bookingId),
    check(
      'calls_duration_seconds_check',
      sql`${table.durationSeconds} is null or ${table.durationSeconds} >= 0`,
    ),
  ],
);

export const callbackRequests = pgTable(
  'callback_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    callId: uuid('call_id').references(() => calls.id, { onDelete: 'set null' }),
    status: callbackRequestStatus('status').notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    doneBy: uuid('done_by').references(() => staffUsers.id, { onDelete: 'set null' }),
  },
  (table) => [index('callback_requests_status_created_at_idx').on(table.status, table.createdAt)],
);

export const routerSessions = pgTable(
  'router_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    mac: macaddr('mac').notNull(),
    ip: inet('ip').notNull(),
    deviceLabel: text('device_label'),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
    bytesIn: bigint('bytes_in', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    bytesOut: bigint('bytes_out', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    index('router_sessions_booking_id_idx').on(table.bookingId),
    index('router_sessions_is_active_idx').on(table.isActive),
  ],
);

export const revocationJobs = pgTable(
  'revocation_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    status: revocationJobStatus('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    steps: jsonb('steps')
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    doneAt: timestamp('done_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('revocation_jobs_booking_id_uidx').on(table.bookingId),
    index('revocation_jobs_status_next_attempt_idx').on(table.status, table.nextAttemptAt),
    check('revocation_jobs_attempts_check', sql`${table.attempts} >= 0`),
  ],
);

export const provisionJobs = pgTable(
  'provision_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    status: provisionJobStatus('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    lastError: text('last_error'),
  },
  (table) => [
    uniqueIndex('provision_jobs_booking_id_uidx').on(table.bookingId),
    index('provision_jobs_status_next_attempt_idx').on(table.status, table.nextAttemptAt),
    check('provision_jobs_attempts_check', sql`${table.attempts} >= 0`),
  ],
);

export const whatsappOutbox = pgTable(
  'whatsapp_outbox',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    toPhoneE164: text('to_phone_e164').notNull(),
    mode: whatsappMode('mode').notNull(),
    body: text('body').notNull(),
    status: whatsappOutboxStatus('status').notNull().default('prepared'),
    providerMessageId: text('provider_message_id'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (table) => [
    index('whatsapp_outbox_status_created_at_idx').on(table.status, table.createdAt),
    check('whatsapp_outbox_attempts_check', sql`${table.attempts} >= 0`),
  ],
);

export const apkReleases = pgTable(
  'apk_releases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    versionName: text('version_name').notNull(),
    versionCode: integer('version_code').notNull(),
    filePath: text('file_path').notNull(),
    sha256: text('sha256').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'bigint' }).notNull(),
    isCurrent: boolean('is_current').notNull().default(false),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => staffUsers.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('apk_releases_version_code_uidx').on(table.versionCode)],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    actorType: auditActorType('actor_type').notNull(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    ip: inet('ip'),
    detail: jsonb('detail')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (table) => [
    index('audit_log_at_idx').on(table.at),
    index('audit_log_action_idx').on(table.action),
  ],
);

export const routerHealth = pgTable('router_health', {
  id: bigserial('id', { mode: 'bigint' }).primaryKey(),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  ok: boolean('ok').notNull(),
  latencyMs: integer('latency_ms').notNull(),
  detail: text('detail'),
});

export const settingsSecretsMeta = pgTable('settings_secrets_meta', {
  keyId: smallint('key_id').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  retiredAt: timestamp('retired_at', { withTimezone: true }),
});

export const schema = {
  staffUsers,
  staffSessions,
  rooms,
  lodgeSettings,
  bookings,
  guestSessions,
  guestRequests,
  calls,
  callbackRequests,
  routerSessions,
  revocationJobs,
  provisionJobs,
  whatsappOutbox,
  apkReleases,
  auditLog,
  routerHealth,
  settingsSecretsMeta,
};
