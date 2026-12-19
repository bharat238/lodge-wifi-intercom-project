import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertDevelopmentSeedAllowed, DEFAULT_SEED_ROOMS } from '../src/db/seed.dev.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(currentDir, '../drizzle');
const migrationSql = readdirSync(migrationsDir)
  .filter((fileName) => fileName.endsWith('.sql'))
  .sort()
  .map((fileName) => readFileSync(path.join(migrationsDir, fileName), 'utf8'))
  .join('\n');

describe('Database schema and migration SQL', () => {
  it('creates all 17 tables from the master data model', () => {
    const expectedTables = [
      'staff_users',
      'staff_sessions',
      'rooms',
      'lodge_settings',
      'bookings',
      'guest_sessions',
      'guest_requests',
      'calls',
      'callback_requests',
      'router_sessions',
      'revocation_jobs',
      'provision_jobs',
      'whatsapp_outbox',
      'apk_releases',
      'audit_log',
      'router_health',
      'settings_secrets_meta',
    ];

    for (const table of expectedTables) {
      expect(migrationSql).toContain(`CREATE TABLE "${table}"`);
    }
  });

  it('includes database-level booking overlap prevention and encrypted-token columns', () => {
    expect(migrationSql).toContain('CREATE EXTENSION IF NOT EXISTS pgcrypto');
    expect(migrationSql).toContain('CREATE EXTENSION IF NOT EXISTS citext');
    expect(migrationSql).toContain('CREATE EXTENSION IF NOT EXISTS btree_gist');
    expect(migrationSql).toContain('EXCLUDE USING gist ("room_id" WITH =, "stay_range" WITH &&)');
    expect(migrationSql).toContain('"wifi_token_enc" "bytea" NOT NULL');
    expect(migrationSql).toContain('"activation_code_hash" "bytea" NOT NULL');
    expect(migrationSql).toContain(
      'CONSTRAINT "bookings_checkout_after_checkin_check" CHECK ("bookings"."check_out_at" > "bookings"."check_in_at")',
    );
  });

  it('defines the approved staff roles and booking lifecycle states', () => {
    expect(migrationSql).toContain(
      "CREATE TYPE \"public\".\"staff_role\" AS ENUM('receptionist', 'manager', 'admin')",
    );
    expect(migrationSql).toContain(
      "CREATE TYPE \"public\".\"booking_status\" AS ENUM('scheduled', 'provisioning', 'active', 'revoking', 'closed', 'cancelled')",
    );
  });

  it('makes audit_log append-only at the database layer', () => {
    expect(migrationSql).toContain('CREATE TRIGGER "audit_log_reject_mutation"');
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON "audit_log"');
    expect(migrationSql).toContain('BEFORE TRUNCATE ON "audit_log"');
    expect(migrationSql).toContain(
      'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_log FROM lodgelink_app',
    );
  });

  it('creates the router-username uniqueness index only for live bookings', () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "bookings_router_username_uidx" ON "bookings" USING btree ("router_username") WHERE "bookings"."status" not in (\'closed\', \'cancelled\')',
    );
  });

  it('defines unique development rooms without shipping them to production', () => {
    expect(DEFAULT_SEED_ROOMS.length).toBeGreaterThan(0);
    expect(new Set(DEFAULT_SEED_ROOMS).size).toBe(DEFAULT_SEED_ROOMS.length);
  });

  it('refuses to seed development rooms in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(assertDevelopmentSeedAllowed).toThrow(
      'Development room seeds are disabled in production',
    );
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});
