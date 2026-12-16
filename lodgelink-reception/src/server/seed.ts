import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  bookings,
  calls,
  guestRequests,
  networkSessions,
  rooms,
  routerState,
  users,
} from '../db/schema.ts';
import { generateMikrotikUsername, generateSafeToken } from './crypto.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureLodgeSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runInitialSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runInitialSeed(): Promise<void> {
  const existingRouter = await db.select({ total: count() }).from(routerState);
  if ((existingRouter[0]?.total ?? 0) === 0) {
    await db.insert(routerState).values({
      isOnline: true,
      routerHost: '192.168.88.1',
      ssid: 'Magvig-Guest-WiFi',
      guestPortalBaseUrl: 'https://get.magvig.lodgelink.in',
      notes: 'MikroTik RB5009 LAN Gateway',
    });
  }

  const existingRooms = await db.select({ total: count() }).from(rooms);
  if ((existingRooms[0]?.total ?? 0) === 0) {
    const initialRooms = [
      { roomNumber: '101', floor: 'Ground', roomType: 'Deluxe', notes: 'Garden facing' },
      { roomNumber: '102', floor: 'Ground', roomType: 'Standard', notes: 'Near courtyard' },
      { roomNumber: '103', floor: 'Ground', roomType: 'Standard', notes: 'Twin beds' },
      { roomNumber: '104', floor: 'Ground', roomType: 'Deluxe', notes: 'Corner verandah' },
      { roomNumber: '201', floor: 'First', roomType: 'Suite', notes: 'Balcony suite' },
      { roomNumber: '202', floor: 'First', roomType: 'Deluxe', notes: 'Quiet wing' },
      { roomNumber: '203', floor: 'First', roomType: 'Standard', notes: 'Queen bed' },
      { roomNumber: '204', floor: 'First', roomType: 'Standard', notes: 'East wing' },
    ];
    const insertedRooms = await db.insert(rooms).values(initialRooms).returning();

    const now = new Date();
    const todayCheckout = new Date(now);
    todayCheckout.setHours(11, 0, 0, 0);
    if (todayCheckout.getTime() <= now.getTime()) {
      todayCheckout.setHours(18, 30, 0, 0);
    }

    const tomorrowCheckout = new Date(now);
    tomorrowCheckout.setDate(tomorrowCheckout.getDate() + 1);
    tomorrowCheckout.setHours(11, 0, 0, 0);

    const twoDaysCheckout = new Date(now);
    twoDaysCheckout.setDate(twoDaysCheckout.getDate() + 2);
    twoDaysCheckout.setHours(11, 0, 0, 0);

    const room101 = insertedRooms.find((r) => r.roomNumber === '101');
    const room102 = insertedRooms.find((r) => r.roomNumber === '102');
    const room201 = insertedRooms.find((r) => r.roomNumber === '201');
    const room202 = insertedRooms.find((r) => r.roomNumber === '202');

    if (room101 && room102 && room201 && room202) {
      const seededBookings = await db
        .insert(bookings)
        .values([
          {
            roomId: room101.id,
            guestName: 'Ananya Deshmukh',
            guestPhone: '+919845012345',
            wifiSsid: 'Magvig-Guest-WiFi',
            wifiToken: '7KQ4M9TX',
            mikrotikUsername: generateMikrotikUsername('101'),
            activationCode: 'KMT4829P',
            activationCodeUsed: true,
            deviceLimit: 2,
            status: 'active',
            checkInAt: new Date(now.getTime() - 18 * 3600 * 1000),
            checkOutAt: todayCheckout,
          },
          {
            roomId: room102.id,
            guestName: 'Raghavendra Kulkarni',
            guestPhone: '+919900112233',
            wifiSsid: 'Magvig-Guest-WiFi',
            wifiToken: generateSafeToken(8),
            mikrotikUsername: generateMikrotikUsername('102'),
            activationCode: generateSafeToken(8),
            activationCodeUsed: true,
            deviceLimit: 3,
            status: 'active',
            checkInAt: new Date(now.getTime() - 5 * 3600 * 1000),
            checkOutAt: tomorrowCheckout,
          },
          {
            roomId: room201.id,
            guestName: 'Meera & Karthik Nair',
            guestPhone: '+919741234567',
            wifiSsid: 'Magvig-Guest-WiFi',
            wifiToken: generateSafeToken(8),
            mikrotikUsername: generateMikrotikUsername('201'),
            activationCode: generateSafeToken(8),
            activationCodeUsed: false,
            deviceLimit: 4,
            status: 'active',
            checkInAt: new Date(now.getTime() - 2 * 3600 * 1000),
            checkOutAt: twoDaysCheckout,
          },
          {
            roomId: room202.id,
            guestName: 'Suresh Hegde',
            guestPhone: '+919448098765',
            wifiSsid: 'Magvig-Guest-WiFi',
            wifiToken: generateSafeToken(8),
            mikrotikUsername: generateMikrotikUsername('202'),
            activationCode: generateSafeToken(8),
            activationCodeUsed: true,
            deviceLimit: 2,
            status: 'closed',
            checkInAt: new Date(now.getTime() - 48 * 3600 * 1000),
            checkOutAt: new Date(now.getTime() - 24 * 3600 * 1000),
            closedAt: new Date(now.getTime() - 24 * 3600 * 1000),
          },
        ])
        .returning();

      const b101 = seededBookings[0];
      const b102 = seededBookings[1];
      const b202 = seededBookings[3];

      await db.insert(networkSessions).values([
        {
          bookingId: b101.id,
          macAddress: 'A4:83:E7:2B:19:4C',
          ipAddress: '10.5.50.14',
          deviceLabel: 'Pixel 8a',
          bytesIn: 482_190_000,
          bytesOut: 64_120_000,
          isActive: true,
          startedAt: new Date(now.getTime() - 6 * 3600 * 1000),
        },
        {
          bookingId: b101.id,
          macAddress: '3C:22:FB:91:08:7A',
          ipAddress: '10.5.50.15',
          deviceLabel: 'MacBook Air',
          bytesIn: 1_240_500_000,
          bytesOut: 145_800_000,
          isActive: true,
          startedAt: new Date(now.getTime() - 5 * 3600 * 1000),
        },
        {
          bookingId: b102.id,
          macAddress: 'DC:A6:32:44:81:0F',
          ipAddress: '10.5.50.22',
          deviceLabel: 'Galaxy S24',
          bytesIn: 210_400_000,
          bytesOut: 28_300_000,
          isActive: true,
          startedAt: new Date(now.getTime() - 3 * 3600 * 1000),
        },
        {
          bookingId: b202.id,
          macAddress: '88:66:5A:10:C2:99',
          ipAddress: '10.5.50.09',
          deviceLabel: 'OnePlus 12',
          bytesIn: 612_000_000,
          bytesOut: 82_100_000,
          isActive: false,
          startedAt: new Date(now.getTime() - 40 * 3600 * 1000),
          endedAt: new Date(now.getTime() - 24 * 3600 * 1000),
        },
      ]);

      await db.insert(guestRequests).values([
        {
          bookingId: b101.id,
          roomNumber: '101',
          guestName: b101.guestName,
          requestType: 'FRESH_TOWELS',
          note: '2 bath towels requested via LodgeLink app',
          status: 'PENDING',
          createdAt: new Date(now.getTime() - 12 * 60 * 1000),
          updatedAt: new Date(now.getTime() - 12 * 60 * 1000),
        },
        {
          bookingId: b102.id,
          roomNumber: '102',
          guestName: b102.guestName,
          requestType: 'WATER_BOTTLE',
          note: '2 mineral water bottles',
          status: 'CONFIRMED',
          createdAt: new Date(now.getTime() - 28 * 60 * 1000),
          updatedAt: new Date(now.getTime() - 20 * 60 * 1000),
        },
      ]);

      await db.insert(calls).values([
        {
          bookingId: b101.id,
          roomNumber: '101',
          guestName: b101.guestName,
          startedAt: new Date(now.getTime() - 90 * 60 * 1000),
          answeredAt: new Date(now.getTime() - 90 * 60 * 1000 + 4000),
          endedAt: new Date(now.getTime() - 90 * 60 * 1000 + 52000),
          durationSeconds: 48,
          outcome: 'ANSWERED',
        },
        {
          bookingId: b102.id,
          roomNumber: '102',
          guestName: b102.guestName,
          startedAt: new Date(now.getTime() - 35 * 60 * 1000),
          endedAt: new Date(now.getTime() - 35 * 60 * 1000 + 30000),
          durationSeconds: 0,
          outcome: 'MISSED',
        },
      ]);

      await db.insert(auditLogs).values({
        actorName: 'System Setup',
        actorRole: 'admin',
        action: 'ROUTER_SYNC',
        targetType: 'router',
        targetId: '192.168.88.1',
        summary: 'Initialized Magvig Kumta room inventory and hotspot gateway state',
      });
    }
  }
}

export async function upsertFirebaseUser(params: {
  uid: string;
  email: string;
  displayName?: string;
}) {
  try {
    const existingByUid = await db
      .select()
      .from(users)
      .where(eq(users.uid, params.uid))
      .limit(1);

    if (existingByUid[0]) {
      const updated = await db
        .update(users)
        .set({
          email: params.email,
          displayName: params.displayName || existingByUid[0].displayName,
          lastLoginAt: new Date(),
        })
        .where(eq(users.id, existingByUid[0].id))
        .returning();
      return updated[0];
    }

    const totalUsers = await db.select({ total: count() }).from(users);
    const isFirstUser = (totalUsers[0]?.total ?? 0) === 0;
    const baseUsername = (params.email.split('@')[0] || 'staff')
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, '')
      .slice(0, 24);
    const uniqueUsername = `${baseUsername || 'staff'}_${params.uid.slice(0, 5).toLowerCase()}`;

    const result = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email,
        username: uniqueUsername,
        displayName: params.displayName || params.email.split('@')[0] || 'Front Desk Staff',
        role: isFirstUser ? 'admin' : 'receptionist',
        isActive: true,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: params.email,
          lastLoginAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to synchronize staff profile.', { cause: error });
  }
}
