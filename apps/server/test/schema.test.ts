import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED_ROOMS } from '../src/db/seed.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationSqlPath = path.resolve(currentDir, '../drizzle/0000_bumpy_quentin_quire.sql');

describe('Database schema and migration SQL', () => {
  const migrationSql = readFileSync(migrationSqlPath, 'utf8');

  it('creates all 11 tables from docs/05_database_api.md', () => {
    const expectedTables = [
      'staff',
      'staff_sessions',
      'rooms',
      'bookings',
      'wifi_vouchers',
      'activation_codes',
      'guest_sessions',
      'calls',
      'revocation_jobs',
      'network_sessions',
      'audit_events',
    ];

    for (const table of expectedTables) {
      expect(migrationSql).toContain(`CREATE TABLE "${table}"`);
    }
  });

  it('includes partial unique index for one open booking per room and checkout check constraint', () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "bookings_one_open_per_room_uidx" ON "bookings" USING btree ("room_id") WHERE "bookings"."status" in (\'provisioning\', \'active\', \'revoking\')',
    );
    expect(migrationSql).toContain(
      'CONSTRAINT "bookings_checkout_after_checkin_check" CHECK ("bookings"."check_out_at" > "bookings"."check_in_at")',
    );
  });

  it('defines default room seed without empty list', () => {
    expect(DEFAULT_SEED_ROOMS.length).toBeGreaterThan(0);
    expect(new Set(DEFAULT_SEED_ROOMS).size).toBe(DEFAULT_SEED_ROOMS.length);
  });
});
