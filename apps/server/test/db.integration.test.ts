import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { bookings, rooms, wifiVouchers } from '../src/db/schema.js';
import { DEFAULT_SEED_ROOMS, seedRooms } from '../src/db/seed.js';

const hasDatabaseEnv = Boolean(process.env.DATABASE_URL || process.env.CI);

function getPgErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.cause?.code === 'string') {
    return record.cause.code;
  }
  if (typeof record.code === 'string') {
    return record.code;
  }
  return undefined;
}

describe.runIf(hasDatabaseEnv)('PostgreSQL migrations, constraints, and room seed', () => {
  let client: DatabaseClient;

  beforeAll(async () => {
    client = createDatabaseClient();
    await runMigrations(client.db);
    await client.db.execute(
      sql`TRUNCATE TABLE wifi_vouchers, activation_codes, guest_sessions, calls, revocation_jobs, network_sessions, bookings, rooms, staff_sessions, staff, audit_events CASCADE`,
    );
  });

  afterAll(async () => {
    await client.db.execute(
      sql`TRUNCATE TABLE wifi_vouchers, activation_codes, guest_sessions, calls, revocation_jobs, network_sessions, bookings, rooms, staff_sessions, staff, audit_events CASCADE`,
    );
    await client.close();
  });

  it('seeds rooms idempotently with zero fake guests', async () => {
    const firstInsertCount = await seedRooms(client.db);
    expect(firstInsertCount).toBe(DEFAULT_SEED_ROOMS.length);

    const secondInsertCount = await seedRooms(client.db);
    expect(secondInsertCount).toBe(0);

    const allRooms = await client.db.select().from(rooms);
    const allBookings = await client.db.select().from(bookings);
    expect(allRooms).toHaveLength(DEFAULT_SEED_ROOMS.length);
    expect(allBookings).toHaveLength(0);
  });

  it('rejects duplicate room numbers, invalid foreign keys, and invalid check constraints', async () => {
    await expect(
      client.db.insert(rooms).values({ number: DEFAULT_SEED_ROOMS[0], active: true }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23505');

    const checkIn = new Date('2026-12-10T10:00:00Z');
    const validCheckOut = new Date('2026-12-11T05:30:00Z');

    // Foreign key violation (non-existent room_id)
    await expect(
      client.db.insert(bookings).values({
        roomId: '99999999-9999-4999-8999-999999999999',
        guestName: 'Test Guest',
        phone: '+919876543210',
        deviceLimit: 2,
        checkInAt: checkIn,
        checkOutAt: validCheckOut,
        status: 'provisioning',
      }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23503');

    const [room] = await client.db
      .select()
      .from(rooms)
      .where(eq(rooms.number, DEFAULT_SEED_ROOMS[0]))
      .limit(1);
    if (!room) {
      throw new Error('Expected seeded room 101');
    }

    // Check constraint violation: check_out_at <= check_in_at
    await expect(
      client.db.insert(bookings).values({
        roomId: room.id,
        guestName: 'Test Guest',
        phone: '+919876543210',
        deviceLimit: 2,
        checkInAt: checkIn,
        checkOutAt: checkIn,
        status: 'provisioning',
      }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23514');

    // Check constraint violation: device_limit = 0
    await expect(
      client.db.insert(bookings).values({
        roomId: room.id,
        guestName: 'Test Guest',
        phone: '+919876543210',
        deviceLimit: 0,
        checkInAt: checkIn,
        checkOutAt: validCheckOut,
        status: 'provisioning',
      }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23514');
  });

  it('allows only one open booking per room and enforces one voucher per booking', async () => {
    const [room] = await client.db
      .select()
      .from(rooms)
      .where(eq(rooms.number, DEFAULT_SEED_ROOMS[1]))
      .limit(1);
    if (!room) {
      throw new Error('Expected seeded room 102');
    }

    const checkIn = new Date('2026-12-10T10:00:00Z');
    const checkOut = new Date('2026-12-11T05:30:00Z');

    const [firstBooking] = await client.db
      .insert(bookings)
      .values({
        roomId: room.id,
        guestName: 'Guest One',
        phone: '+919876543211',
        deviceLimit: 2,
        checkInAt: checkIn,
        checkOutAt: checkOut,
        status: 'active',
      })
      .returning();
    if (!firstBooking) {
      throw new Error('Expected first booking row');
    }

    // Second open booking on same room must fail due to partial unique index
    await expect(
      client.db.insert(bookings).values({
        roomId: room.id,
        guestName: 'Guest Two',
        phone: '+919876543212',
        deviceLimit: 2,
        checkInAt: checkIn,
        checkOutAt: checkOut,
        status: 'provisioning',
      }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23505');

    // Only one wifi_voucher allowed per booking
    await client.db.insert(wifiVouchers).values({
      bookingId: firstBooking.id,
      routerUsername: 'lg_room102_a',
      secretEnc: 'enc_secret_a',
      status: 'active',
    });

    await expect(
      client.db.insert(wifiVouchers).values({
        bookingId: firstBooking.id,
        routerUsername: 'lg_room102_b',
        secretEnc: 'enc_secret_b',
        status: 'active',
      }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23505');

    // Closing first booking frees the room for a new open booking
    await client.db
      .update(bookings)
      .set({ status: 'closed', closedAt: new Date() })
      .where(eq(bookings.id, firstBooking.id));

    const [nextBooking] = await client.db
      .insert(bookings)
      .values({
        roomId: room.id,
        guestName: 'Guest Three',
        phone: '+919876543213',
        deviceLimit: 2,
        checkInAt: checkIn,
        checkOutAt: checkOut,
        status: 'provisioning',
      })
      .returning();

    expect(nextBooking?.status).toBe('provisioning');
  });
});
