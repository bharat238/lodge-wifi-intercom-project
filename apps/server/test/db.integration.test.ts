import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  auditLog,
  bookings,
  calls,
  guestRequests,
  guestSessions,
  lodgeSettings,
  provisionJobs,
  revocationJobs,
  routerSessions,
  rooms,
  staffUsers,
} from '../src/db/schema.js';
import { DEFAULT_SEED_ROOMS, seedRooms } from '../src/db/seed.dev.js';
import { createDrizzleBookingRepository } from '../src/bookings/repository.js';
import { createDrizzleGuestRepository } from '../src/guest/repository.js';
import { createDrizzleRealtimeRepository } from '../src/realtime/repository.js';
import { createWorkerRepository } from '../src/workers/repository.js';
import { sha256 } from '../src/security/crypto.js';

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

function bookingValues(
  roomId: string,
  suffix: string,
  checkInAt: Date,
  checkOutAt: Date,
  status: 'scheduled' | 'active' | 'closed' = 'scheduled',
) {
  const phoneSuffix = String(suffix.length).padStart(4, '0');
  return {
    roomId,
    guestName: `Guest ${suffix}`,
    guestPhoneE164: `+91987654${phoneSuffix}`,
    checkInAt,
    checkOutAt,
    status,
    deviceLimit: 2,
    routerUsername: `r${suffix.toLowerCase()}`,
    wifiTokenEnc: Buffer.from(`encrypted-token-${suffix}`),
    wifiTokenKeyId: 1,
    activationCodeHash: Buffer.from(`activation-code-hash-${suffix}`),
    activationExpiresAt: checkOutAt,
  };
}

const clearTestTables = sql`
  TRUNCATE TABLE
    callback_requests,
    guest_requests,
    router_sessions,
    revocation_jobs,
    provision_jobs,
    whatsapp_outbox,
    apk_releases,
    calls,
    guest_sessions,
    bookings,
    staff_sessions,
    rooms,
    staff_users,
    lodge_settings,
    router_health,
    settings_secrets_meta
  CASCADE
`;

describe.runIf(hasDatabaseEnv)('PostgreSQL migrations, constraints, and room seed', () => {
  let client: DatabaseClient;

  beforeAll(async () => {
    client = createDatabaseClient();
    await runMigrations(client.db);
    await client.db.execute(clearTestTables);
  });

  afterAll(async () => {
    await client.db.execute(clearTestTables);
    await client.close();
  });

  it('seeds development rooms idempotently without creating guest or booking rows', async () => {
    const firstInsertCount = await seedRooms(client.db);
    expect(firstInsertCount).toBe(DEFAULT_SEED_ROOMS.length);

    const secondInsertCount = await seedRooms(client.db);
    expect(secondInsertCount).toBe(0);

    const allRooms = await client.db.select().from(rooms);
    const allBookings = await client.db.select().from(bookings);
    const allStaff = await client.db.select().from(staffUsers);
    expect(allRooms).toHaveLength(DEFAULT_SEED_ROOMS.length);
    expect(allBookings).toHaveLength(0);
    expect(allStaff).toHaveLength(0);
  });

  it('creates bookings and applies check-in, extension, cancellation, and idempotent checkout atomically', async () => {
    const now = new Date();
    const checkInAt = new Date(now.getTime() + 60 * 60 * 1000);
    const checkOutAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const extendedCheckOutAt = new Date(now.getTime() + 30 * 60 * 60 * 1000);
    const [staff] = await client.db
      .insert(staffUsers)
      .values({
        username: 'booking-integration',
        displayName: 'Booking Integration',
        role: 'manager',
        passwordHash: 'integration-test-hash',
      })
      .returning({ id: staffUsers.id });
    if (!staff) {
      throw new Error('Expected integration staff account');
    }

    await client.db.insert(lodgeSettings).values({
      id: 1,
      lodgeName: 'Integration Lodge',
      wifiSsid: 'Integration Guest',
      portalBaseUrl: 'http://lodge.lan',
      apiBaseUrl: 'https://lodge.lan',
    });
    const [scheduledRoom, cancelRoom] = await client.db
      .insert(rooms)
      .values([
        { roomNumber: '901', isActive: true },
        { roomNumber: '902', isActive: true },
      ])
      .returning();
    if (!scheduledRoom || !cancelRoom) {
      throw new Error('Expected integration rooms');
    }

    const repository = createDrizzleBookingRepository(client.db);
    const create = async (
      roomId: string,
      roomNumber: string,
      activationCode: string,
      inAt: Date,
      outAt: Date,
    ) => {
      const result = await repository.createBooking({
        roomId,
        guestName: 'Integration Guest',
        guestPhone: '+919876543210',
        checkInAt: inAt,
        checkOutAt: outAt,
        deviceLimit: 2,
        routerUsername: `r${roomNumber}`,
        wifiTokenEnc: Buffer.from('encrypted-test-token'),
        wifiTokenKeyId: 1,
        activationCodeHash: sha256(activationCode),
        createdBy: staff.id,
        ip: '127.0.0.1',
        now,
      });
      if (!result.ok) {
        throw new Error(`Booking create failed: ${result.reason}`);
      }
      return result.value;
    };

    const booking = await create(
      scheduledRoom.id,
      scheduledRoom.roomNumber,
      'ABCD2345',
      checkInAt,
      checkOutAt,
    );
    expect(booking.status).toBe('scheduled');

    const checkedIn = await repository.checkInNow({
      bookingId: booking.id,
      staffId: staff.id,
      ip: '127.0.0.1',
      now,
    });
    expect(checkedIn.ok && checkedIn.value.checkInAt.getTime()).toBe(now.getTime());

    const workerRepository = createWorkerRepository(client.db);
    const provisionClaim = await workerRepository.claimProvisionJob(
      now,
      new Date(now.getTime() - 5 * 60 * 1000),
    );
    if (!provisionClaim) {
      throw new Error('Expected the checked-in booking to be claimed for provisioning');
    }
    expect(provisionClaim.booking.status).toBe('provisioning');
    expect(
      await workerRepository.completeProvisionJob(provisionClaim.id, booking.id, checkOutAt, now),
    ).toBe('active');
    await client.db.insert(routerSessions).values({
      bookingId: booking.id,
      mac: 'AA:BB:CC:DD:EE:FF',
      ip: '192.0.2.10',
      firstSeenAt: now,
      lastSeenAt: now,
      isActive: true,
    });
    const boardRooms = await repository.listRooms({ active: true, now });
    const boardRoom = boardRooms.find((entry) => entry.room.id === scheduledRoom.id);
    expect(boardRoom?.booking?.id).toBe(booking.id);
    expect(boardRoom?.activeDevices).toBe(1);
    expect(boardRooms.find((entry) => entry.room.id === cancelRoom.id)?.booking).toBeNull();

    await client.db.insert(guestSessions).values({
      bookingId: booking.id,
      tokenHash: sha256('integration-session'),
      deviceIdHash: sha256('integration-device'),
      createdAt: now,
      lastSeenAt: now,
    });
    await client.db.insert(calls).values({
      bookingId: booking.id,
      roomId: booking.roomId,
      state: 'connected',
      answeredAt: now,
      startedAt: now,
    });
    const extended = await repository.extendBooking({
      bookingId: booking.id,
      newCheckOutAt: extendedCheckOutAt,
      reason: 'Integration extension',
      staffId: staff.id,
      staffRole: 'manager',
      ip: '127.0.0.1',
      now,
    });
    expect(extended.ok && extended.value.checkOutAt.getTime()).toBe(extendedCheckOutAt.getTime());
    const [queuedExtension] = await client.db
      .select()
      .from(provisionJobs)
      .where(eq(provisionJobs.bookingId, booking.id))
      .limit(1);
    expect(queuedExtension?.status).toBe('queued');

    const checkoutAt = new Date(now.getTime() + 12 * 60 * 60 * 1000);
    const checkout = await repository.checkoutBooking({
      bookingId: booking.id,
      staffId: staff.id,
      ip: '127.0.0.1',
      now: checkoutAt,
      reason: 'Integration checkout',
    });
    expect(checkout.ok && checkout.value.booking.status).toBe('revoking');
    if (!checkout.ok) {
      throw new Error(`Checkout failed: ${checkout.reason}`);
    }
    const repeatedCheckout = await repository.checkoutBooking({
      bookingId: booking.id,
      staffId: staff.id,
      ip: '127.0.0.1',
      now: checkoutAt,
    });
    expect(repeatedCheckout.ok && repeatedCheckout.value.revocationJob.id).toBe(
      checkout.value.revocationJob.id,
    );
    const [revokedSession] = await client.db
      .select()
      .from(guestSessions)
      .where(eq(guestSessions.bookingId, booking.id))
      .limit(1);
    expect(revokedSession?.revokedAt?.getTime()).toBe(checkoutAt.getTime());
    const [job] = await client.db
      .select()
      .from(revocationJobs)
      .where(eq(revocationJobs.bookingId, booking.id))
      .limit(1);
    expect(job?.status).toBe('queued');
    const [endedCall] = await client.db
      .select()
      .from(calls)
      .where(eq(calls.bookingId, booking.id))
      .limit(1);
    expect(endedCall?.state).toBe('ended');
    expect(endedCall?.outcome).toBe('ended_at_checkout');
    const [finishedProvision] = await client.db
      .select()
      .from(provisionJobs)
      .where(eq(provisionJobs.bookingId, booking.id))
      .limit(1);
    expect(finishedProvision?.status).toBe('done');

    const firstRevocationClaim = await workerRepository.claimRevocationJob(
      checkoutAt,
      new Date(checkoutAt.getTime() - 5 * 60 * 1000),
    );
    expect(firstRevocationClaim?.attempts).toBe(1);
    if (!firstRevocationClaim) {
      throw new Error('Expected the checked-out booking to be claimed for revocation');
    }
    await expect(
      workerRepository.completeRevocationJob(firstRevocationClaim.id, booking.id, checkoutAt),
    ).rejects.toThrow('Router cleanup read-back must be recorded before closing the booking');
    await workerRepository.recordRevocationStep(firstRevocationClaim.id, 'block_guest', checkoutAt);
    const bookingDetail = await repository.getBookingDetail(booking.id);
    expect(bookingDetail?.guestDevices[0]).toMatchObject({
      deviceLabel: null,
      revokedAt: checkoutAt,
    });
    expect(bookingDetail?.calls[0]).toMatchObject({
      state: 'ended',
      outcome: 'ended_at_checkout',
    });
    expect(bookingDetail?.revocationJob?.steps).toContainEqual({
      step: 'block_guest',
      completedAt: checkoutAt.toISOString(),
    });
    expect(
      await workerRepository.claimRevocationJob(
        checkoutAt,
        new Date(checkoutAt.getTime() - 5 * 60 * 1000),
      ),
    ).toBeNull();
    const recoveredRevocationClaim = await workerRepository.claimRevocationJob(
      new Date(checkoutAt.getTime() + 6 * 60 * 1000),
      new Date(checkoutAt.getTime() + 60 * 1000),
    );
    expect(recoveredRevocationClaim?.attempts).toBe(2);

    const futureCheckIn = new Date(now.getTime() + 5 * 60 * 60 * 1000);
    const cancelled = await create(
      cancelRoom.id,
      cancelRoom.roomNumber,
      'WXYZ2345',
      futureCheckIn,
      new Date(now.getTime() + 24 * 60 * 60 * 1000),
    );
    const cancellation = await repository.cancelBooking({
      bookingId: cancelled.id,
      staffId: staff.id,
      ip: '127.0.0.1',
      now,
      reason: 'Integration cancellation',
    });
    expect(cancellation.ok && cancellation.value.status).toBe('cancelled');
    const [cancelledProvisionJob] = await client.db
      .select()
      .from(provisionJobs)
      .where(eq(provisionJobs.bookingId, cancelled.id))
      .limit(1);
    expect(cancelledProvisionJob).toBeUndefined();
  });

  it('enforces guest device slots and per-type open request caps transactionally', async () => {
    const now = new Date();
    const checkInAt = new Date(now.getTime() - 60 * 60 * 1000);
    const checkOutAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    await client.db
      .insert(lodgeSettings)
      .values({
        id: 1,
        lodgeName: 'Guest Integration Lodge',
        wifiSsid: 'Guest Integration WiFi',
        portalBaseUrl: 'http://lodge.lan',
        apiBaseUrl: 'https://lodge.lan',
      })
      .onConflictDoNothing();
    const [room] = await client.db
      .select()
      .from(rooms)
      .where(eq(rooms.roomNumber, DEFAULT_SEED_ROOMS[0]))
      .limit(1);
    if (!room) {
      throw new Error('Expected seeded room 101');
    }

    const code = 'GUEST234';
    const [booking] = await client.db
      .insert(bookings)
      .values({
        ...bookingValues(room.id, `guest-${randomUUID().slice(0, 8)}`, checkInAt, checkOutAt),
        status: 'active',
        deviceLimit: 2,
        activationCodeHash: sha256(code),
      })
      .returning();
    if (!booking) {
      throw new Error('Expected guest integration booking');
    }

    const repository = createDrizzleGuestRepository(client.db);
    const activate = (device: string, sessionToken: string) =>
      repository.activate({
        activationCodeHash: sha256(code),
        deviceIdHash: sha256(device),
        tokenHash: sha256(sessionToken),
        deviceLabel: device,
        now,
      });

    expect((await activate('guest-device-1', 'guest-session-1')).ok).toBe(true);
    expect((await activate('guest-device-2', 'guest-session-2')).ok).toBe(true);
    expect(await activate('guest-device-3', 'guest-session-3')).toEqual({
      ok: false,
      reason: 'code_already_used',
    });
    expect((await activate('guest-device-1', 'guest-session-4')).ok).toBe(true);

    const [oldSession] = await client.db
      .select()
      .from(guestSessions)
      .where(eq(guestSessions.tokenHash, sha256('guest-session-1')))
      .limit(1);
    expect(oldSession?.revokedAt?.getTime()).toBe(now.getTime());
    const newSession = await repository.findSession(sha256('guest-session-4'));
    expect(newSession?.tokenHash).toEqual(sha256('guest-session-4'));
    expect(newSession?.revokedAt).toBeNull();

    const createRequest = () =>
      repository.createRequest({
        bookingId: booking.id,
        type: 'water_bottle',
        now,
      });
    expect((await createRequest()).ok).toBe(true);
    expect((await createRequest()).ok).toBe(true);
    expect((await createRequest()).ok).toBe(true);
    expect(await createRequest()).toEqual({ ok: false, reason: 'too_many' });
    const storedRequests = await client.db
      .select()
      .from(guestRequests)
      .where(eq(guestRequests.bookingId, booking.id));
    expect(storedRequests).toHaveLength(3);
  });

  it('rejects duplicate rooms, invalid foreign keys, invalid windows, and invalid device limits', async () => {
    await expect(
      client.db.insert(rooms).values({ roomNumber: DEFAULT_SEED_ROOMS[0], isActive: true }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23505');

    const checkIn = new Date('2026-12-10T10:00:00Z');
    const checkOut = new Date('2026-12-11T05:30:00Z');
    const validBooking = bookingValues(
      '99999999-9999-4999-8999-999999999999',
      'foreign-key',
      checkIn,
      checkOut,
    );

    await expect(client.db.insert(bookings).values(validBooking)).rejects.toSatisfy(
      (error: unknown) => getPgErrorCode(error) === '23503',
    );

    const [room] = await client.db
      .select()
      .from(rooms)
      .where(eq(rooms.roomNumber, DEFAULT_SEED_ROOMS[0]))
      .limit(1);
    if (!room) {
      throw new Error('Expected seeded room 101');
    }

    await expect(
      client.db.insert(bookings).values(bookingValues(room.id, 'bad-window', checkIn, checkIn)),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23514');

    await expect(
      client.db.insert(bookings).values({
        ...bookingValues(room.id, 'bad-device-limit', checkIn, checkOut),
        deviceLimit: 0,
      }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23514');
  });

  it('uses the GiST exclusion constraint to prevent overlapping stays but permits adjacent stays', async () => {
    const [room] = await client.db
      .select()
      .from(rooms)
      .where(eq(rooms.roomNumber, DEFAULT_SEED_ROOMS[1]))
      .limit(1);
    if (!room) {
      throw new Error('Expected seeded room 102');
    }

    const start = new Date('2026-12-10T10:00:00Z');
    const middle = new Date('2026-12-10T12:00:00Z');
    const end = new Date('2026-12-10T14:00:00Z');

    await client.db.insert(bookings).values(bookingValues(room.id, 'one', start, middle, 'active'));

    await expect(
      client.db
        .insert(bookings)
        .values(bookingValues(room.id, 'overlap', new Date('2026-12-10T11:00:00Z'), end)),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '23P01');

    const [adjacentBooking] = await client.db
      .insert(bookings)
      .values(bookingValues(room.id, 'adjacent', middle, end))
      .returning();
    expect(adjacentBooking?.status).toBe('scheduled');

    const [closedBooking] = await client.db
      .insert(bookings)
      .values(bookingValues(room.id, 'closed', start, middle, 'closed'))
      .returning();
    expect(closedBooking?.status).toBe('closed');
  });

  it('rejects update and delete attempts against audit_log', async () => {
    const auditRow = {
      actorType: 'system' as const,
      action: 'INTEGRATION_TEST',
      entityType: 'test',
    };

    await expect(
      client.db.transaction(async (transaction) => {
        const [entry] = await transaction.insert(auditLog).values(auditRow).returning();
        if (!entry) {
          throw new Error('Expected audit row');
        }
        await transaction
          .update(auditLog)
          .set({ action: 'MUTATED' })
          .where(eq(auditLog.id, entry.id));
      }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '55000');

    await expect(
      client.db.transaction(async (transaction) => {
        const [entry] = await transaction.insert(auditLog).values(auditRow).returning();
        if (!entry) {
          throw new Error('Expected audit row');
        }
        await transaction.delete(auditLog).where(eq(auditLog.id, entry.id));
      }),
    ).rejects.toSatisfy((error: unknown) => getPgErrorCode(error) === '55000');
  });

  it('enforces active-stay call ownership and callback de-duplication', async () => {
    const now = new Date();
    const checkInAt = new Date(now.getTime() - 60_000);
    const checkOutAt = new Date(now.getTime() + 60 * 60_000);
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const [staff] = await client.db
      .insert(staffUsers)
      .values({
        username: `realtime-${suffix}`,
        displayName: 'Realtime Integration',
        role: 'manager',
        passwordHash: 'integration-test-hash',
      })
      .returning({ id: staffUsers.id });
    const [room] = await client.db
      .insert(rooms)
      .values({ roomNumber: `rt-${suffix}`, isActive: true })
      .returning();
    if (!staff || !room) {
      throw new Error('Expected integration staff and room');
    }

    const [booking] = await client.db
      .insert(bookings)
      .values({
        ...bookingValues(room.id, suffix, checkInAt, checkOutAt, 'active'),
      })
      .returning();
    if (!booking) {
      throw new Error('Expected active integration booking');
    }

    const repository = createDrizzleRealtimeRepository(client.db);
    const call = await repository.createCall(booking.id, now);
    expect(call.ok).toBe(true);
    if (!call.ok) {
      throw new Error(`Call creation failed: ${call.reason}`);
    }
    expect((await repository.createCall(booking.id, now)).ok).toBe(false);
    expect((await repository.acceptCall(call.value.call.id, staff.id, now)).ok).toBe(true);

    const unauthorizedEnd = await repository.endCall(
      call.value.call.id,
      { kind: 'staff', staffId: randomUUID() },
      now,
    );
    expect(unauthorizedEnd).toEqual({ ok: false, reason: 'not_owner' });

    expect((await repository.markConnected(call.value.call.id, staff.id, now)).ok).toBe(true);
    const ended = await repository.endCall(
      call.value.call.id,
      { kind: 'guest', bookingId: booking.id },
      new Date(now.getTime() + 20_000),
    );
    expect(ended.ok && ended.value.call.outcome).toBe('answered');
    expect(ended.ok && ended.value.call.durationSeconds).toBe(20);

    const firstCallback = await repository.createCallback(booking.id, now);
    const duplicateCallback = await repository.createCallback(
      booking.id,
      new Date(now.getTime() + 9 * 60_000),
    );
    expect(firstCallback.ok && firstCallback.created).toBe(true);
    expect(duplicateCallback.ok && duplicateCallback.created).toBe(false);

    const atCheckout = await repository.createCall(booking.id, checkOutAt);
    expect(atCheckout).toEqual({ ok: false, reason: 'not_active' });

    const [futureRoom] = await client.db
      .insert(rooms)
      .values({ roomNumber: `rf-${suffix}`, isActive: true })
      .returning();
    if (!futureRoom) {
      throw new Error('Expected future integration room');
    }
    const futureCheckIn = new Date(now.getTime() + 60_000);
    const futureCheckOut = new Date(now.getTime() + 60 * 60_000);
    const [futureBooking] = await client.db
      .insert(bookings)
      .values({
        ...bookingValues(
          futureRoom.id,
          `future-${suffix}`,
          futureCheckIn,
          futureCheckOut,
          'active',
        ),
      })
      .returning();
    if (!futureBooking) {
      throw new Error('Expected future integration booking');
    }
    expect(await repository.createCall(futureBooking.id, now)).toEqual({
      ok: false,
      reason: 'not_active',
    });
  });
});
