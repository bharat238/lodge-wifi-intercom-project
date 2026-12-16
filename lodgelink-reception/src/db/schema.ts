import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface RevocationStep {
  key: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  detail?: string;
  updatedAt: string;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('receptionist'),
  passwordHash: text('password_hash'),
  totpSecret: text('totp_secret'),
  totpEnabled: boolean('totp_enabled').notNull().default(false),
  recoveryCodes: jsonb('recovery_codes').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const rooms = pgTable('rooms', {
  id: serial('id').primaryKey(),
  roomNumber: text('room_number').notNull().unique(),
  floor: text('floor').notNull().default('Ground'),
  roomType: text('room_type').notNull().default('Standard'),
  isActive: boolean('is_active').notNull().default(true),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const bookings = pgTable('bookings', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => rooms.id)
    .notNull(),
  guestName: text('guest_name').notNull(),
  guestPhone: text('guest_phone').notNull(),
  wifiSsid: text('wifi_ssid').notNull().default('Magvig-Guest-WiFi'),
  wifiToken: text('wifi_token').notNull(),
  mikrotikUsername: text('mikrotik_username').notNull(),
  activationCode: text('activation_code').notNull(),
  activationCodeUsed: boolean('activation_code_used').notNull().default(false),
  deviceLimit: integer('device_limit').notNull().default(2),
  status: text('status').notNull().default('provisioning'),
  checkInAt: timestamp('check_in_at', { withTimezone: true }).defaultNow().notNull(),
  checkOutAt: timestamp('check_out_at', { withTimezone: true }).notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const networkSessions = pgTable('network_sessions', {
  id: serial('id').primaryKey(),
  bookingId: integer('booking_id')
    .references(() => bookings.id)
    .notNull(),
  macAddress: text('mac_address').notNull(),
  ipAddress: text('ip_address').notNull(),
  deviceLabel: text('device_label').notNull().default('Guest Device'),
  bytesIn: bigint('bytes_in', { mode: 'number' }).notNull().default(0),
  bytesOut: bigint('bytes_out', { mode: 'number' }).notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
});

export const guestRequests = pgTable('guest_requests', {
  id: serial('id').primaryKey(),
  bookingId: integer('booking_id')
    .references(() => bookings.id)
    .notNull(),
  roomNumber: text('room_number').notNull(),
  guestName: text('guest_name').notNull(),
  requestType: text('request_type').notNull(),
  note: text('note').notNull().default(''),
  status: text('status').notNull().default('PENDING'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const calls = pgTable('calls', {
  id: serial('id').primaryKey(),
  bookingId: integer('booking_id')
    .references(() => bookings.id)
    .notNull(),
  roomNumber: text('room_number').notNull(),
  guestName: text('guest_name').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  durationSeconds: integer('duration_seconds').notNull().default(0),
  outcome: text('outcome').notNull().default('MISSED'),
});

export const revocationJobs = pgTable('revocation_jobs', {
  id: serial('id').primaryKey(),
  bookingId: integer('booking_id')
    .references(() => bookings.id)
    .notNull(),
  status: text('status').notNull().default('running'),
  steps: jsonb('steps').$type<RevocationStep[]>().notNull(),
  errorMessage: text('error_message'),
  attempts: integer('attempts').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const routerState = pgTable('router_state', {
  id: serial('id').primaryKey(),
  isOnline: boolean('is_online').notNull().default(true),
  routerHost: text('router_host').notNull().default('192.168.88.1'),
  ssid: text('ssid').notNull().default('Magvig-Guest-WiFi'),
  guestPortalBaseUrl: text('guest_portal_base_url')
    .notNull()
    .default('https://get.magvig.lodgelink.in'),
  lastReconcileAt: timestamp('last_reconcile_at', { withTimezone: true }).defaultNow().notNull(),
  activeHotspotUsers: integer('active_hotspot_users').notNull().default(0),
  notes: text('notes').notNull().default('MikroTik RB5009 LAN Gateway'),
});

export const roomsRelations = relations(rooms, ({ many }) => ({
  bookings: many(bookings),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  room: one(rooms, {
    fields: [bookings.roomId],
    references: [rooms.id],
  }),
  createdBy: one(users, {
    fields: [bookings.createdByUserId],
    references: [users.id],
  }),
  sessions: many(networkSessions),
  requests: many(guestRequests),
  calls: many(calls),
  revocationJobs: many(revocationJobs),
}));
