import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  auditLogs,
  bookings,
  calls,
  guestRequests,
  networkSessions,
  revocationJobs,
  rooms,
  routerState,
  users,
} from './src/db/schema.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  generateBase32Secret,
  generateMikrotikUsername,
  generateRecoveryCodes,
  generateSafeToken,
  hashPassword,
  signStaffToken,
  verifyPassword,
  verifyStaffToken,
  verifyTotpCode,
} from './src/server/crypto.ts';
import {
  generateHighThinkingAnalysis,
  generateLowLatencyDraft,
} from './src/server/gemini.ts';
import { executeCheckoutRevocation, getRouterStateRecord } from './src/server/mikrotik.ts';
import { ensureLodgeSeeded, upsertFirebaseUser } from './src/server/seed.ts';
import { dispatchIncomingGuestCall, getIO, initSocketServer } from './src/server/socket.ts';
import {
  CreateBookingSchema,
  CreateRoomSchema,
  CreateStaffSchema,
  ExtendBookingSchema,
  LoginSchema,
  SimulateGuestCallSchema,
  SimulateGuestRequestSchema,
  UpdateRequestSchema,
  UpdateRoomSchema,
  UpdateStaffSchema,
  VerifyTotpSchema,
} from './src/shared/schemas.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type StaffUserRow = typeof users.$inferSelect;

interface AuthRequest extends Request {
  staffUser?: StaffUserRow;
}

function sanitizeUser(u: StaffUserRow) {
  return {
    id: u.id,
    uid: u.uid,
    email: u.email,
    username: u.username,
    displayName: u.displayName,
    role: u.role as 'admin' | 'receptionist',
    totpEnabled: u.totpEnabled,
    isActive: u.isActive,
    isLocked: Boolean(u.lockedUntil && u.lockedUntil.getTime() > Date.now()),
    lockedUntil: u.lockedUntil,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing' });
    return;
  }

  try {
    await ensureLodgeSeeded();

    if (token.startsWith('ll_staff.')) {
      const payload = verifyStaffToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Session expired. Please sign in again.' });
        return;
      }
      const rows = await db
        .select()
        .from(users)
        .where(eq(users.id, payload.userId))
        .limit(1);
      const staff = rows[0];
      if (!staff || !staff.isActive) {
        res.status(403).json({ error: 'Staff account is deactivated.' });
        return;
      }
      req.staffUser = staff;
      next();
      return;
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const staff = await upsertFirebaseUser({
      uid: decoded.uid,
      email: decoded.email ?? `${decoded.uid}@lodgelink.local`,
      displayName: decoded.name,
    });
    if (!staff || !staff.isActive) {
      res.status(403).json({ error: 'Staff account is deactivated.' });
      return;
    }
    req.staffUser = staff;
    next();
  } catch (err) {
    console.error('Authentication check failed:', err);
    res.status(401).json({ error: 'Invalid or expired authentication credentials.' });
  }
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.staffUser || req.staffUser.role !== 'admin') {
    res.status(403).json({ error: 'Admin permission required for this action.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const io = initSocketServer(httpServer);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Check if local first-run staff credentials exist
  app.get('/api/auth/local-status', async (_req, res) => {
    try {
      await ensureLodgeSeeded();
      const passwordAdmins = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'admin'), sql`${users.passwordHash} IS NOT NULL`))
        .limit(1);
      res.json({ hasLocalAdmin: passwordAdmins.length > 0 });
    } catch (err) {
      console.error('Failed checking local auth status:', err);
      res.status(500).json({ error: 'Database unavailable.' });
    }
  });

  // One-time bootstrap to claim first local LAN admin password (locks once claimed)
  app.post('/api/auth/claim-local-admin', async (req, res) => {
    try {
      await ensureLodgeSeeded();
      const parsed = CreateStaffSchema.safeParse({
        ...req.body,
        role: 'admin',
      });
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
        return;
      }
      const existingAdmins = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'admin'), sql`${users.passwordHash} IS NOT NULL`))
        .limit(1);

      if (existingAdmins.length > 0) {
        res.status(409).json({
          error: 'Local LAN admin credentials are already configured. Sign in normally.',
        });
        return;
      }

      const [created] = await db
        .insert(users)
        .values({
          uid: `local:${parsed.data.username.toLowerCase()}`,
          email: parsed.data.email.toLowerCase(),
          username: parsed.data.username.toLowerCase(),
          displayName: parsed.data.displayName,
          role: 'admin',
          passwordHash: hashPassword(parsed.data.password),
          isActive: true,
          lastLoginAt: new Date(),
        })
        .returning();

      await db.insert(auditLogs).values({
        actorUserId: created.id,
        actorName: created.displayName,
        actorRole: created.role,
        action: 'STAFF_CLAIM',
        targetType: 'auth',
        targetId: String(created.id),
        summary: `Configured initial LAN admin account (${created.username})`,
      });

      const token = signStaffToken({
        userId: created.id,
        uid: created.uid,
        role: 'admin',
      });
      res.json({ token, user: sanitizeUser(created) });
    } catch (err) {
      console.error('Claim local admin failed:', err);
      res.status(500).json({ error: 'Unable to configure local admin account.' });
    }
  });

  // Staff username/password (+ TOTP) login
  app.post('/api/auth/login', async (req, res) => {
    try {
      await ensureLodgeSeeded();
      const parsed = LoginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credentials' });
        return;
      }

      const username = parsed.data.username.toLowerCase();
      const rows = await db
        .select()
        .from(users)
        .where(eq(users.username, username))
        .limit(1);
      const staff = rows[0];

      if (!staff || !staff.passwordHash) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }

      if (!staff.isActive) {
        res.status(403).json({ error: 'This staff account has been deactivated by an admin.' });
        return;
      }

      if (staff.lockedUntil && staff.lockedUntil.getTime() > Date.now()) {
        const minsLeft = Math.ceil((staff.lockedUntil.getTime() - Date.now()) / 60000);
        res.status(423).json({
          error: `Account temporarily locked after repeated failures. Try again in ${minsLeft} min or ask an admin to unlock.`,
        });
        return;
      }

      const validPassword = verifyPassword(parsed.data.password, staff.passwordHash);
      if (!validPassword) {
        const attempts = staff.failedLoginAttempts + 1;
        const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        await db
          .update(users)
          .set({
            failedLoginAttempts: attempts,
            lockedUntil: lockUntil,
          })
          .where(eq(users.id, staff.id));
        res.status(401).json({
          error: lockUntil
            ? 'Account locked for 15 minutes after 5 failed attempts.'
            : 'Invalid username or password.',
        });
        return;
      }

      if (staff.totpEnabled && staff.totpSecret) {
        if (!parsed.data.totpCode) {
          res.status(401).json({
            requiresTotp: true,
            error: 'Enter the 6-digit authenticator code for this admin account.',
          });
          return;
        }
        const okTotp = verifyTotpCode(staff.totpSecret, parsed.data.totpCode);
        if (!okTotp) {
          res.status(401).json({
            requiresTotp: true,
            error: 'Invalid 6-digit authenticator code.',
          });
          return;
        }
      }

      const [updated] = await db
        .update(users)
        .set({
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        })
        .where(eq(users.id, staff.id))
        .returning();

      await db.insert(auditLogs).values({
        actorUserId: updated.id,
        actorName: updated.displayName,
        actorRole: updated.role,
        action: 'LOGIN',
        targetType: 'auth',
        targetId: String(updated.id),
        summary: `Staff sign-in (${updated.username})`,
      });

      const token = signStaffToken({
        userId: updated.id,
        uid: updated.uid,
        role: updated.role as 'admin' | 'receptionist',
      });
      res.json({ token, user: sanitizeUser(updated) });
    } catch (err) {
      console.error('Staff login error:', err);
      res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.staffUser) {
        await db.insert(auditLogs).values({
          actorUserId: req.staffUser.id,
          actorName: req.staffUser.displayName,
          actorRole: req.staffUser.role,
          action: 'LOGOUT',
          targetType: 'auth',
          targetId: String(req.staffUser.id),
          summary: `Staff signed out (${req.staffUser.username})`,
        });
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout log failed:', err);
      res.json({ ok: true });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    res.json({ user: sanitizeUser(req.staffUser!) });
  });

  // Rooms overview & management
  app.get('/api/rooms', requireAuth, async (_req, res) => {
    try {
      const allRooms = await db.select().from(rooms).orderBy(rooms.roomNumber);
      const nonClosedBookings = await db
        .select()
        .from(bookings)
        .where(ne(bookings.status, 'closed'))
        .orderBy(desc(bookings.id));
      const activeSessions = await db
        .select()
        .from(networkSessions)
        .where(eq(networkSessions.isActive, true));

      const sessionCounts = new Map<number, number>();
      for (const s of activeSessions) {
        sessionCounts.set(s.bookingId, (sessionCounts.get(s.bookingId) ?? 0) + 1);
      }

      const bookingByRoom = new Map<number, typeof nonClosedBookings[number]>();
      for (const b of nonClosedBookings) {
        if (!bookingByRoom.has(b.roomId)) {
          bookingByRoom.set(b.roomId, b);
        }
      }

      const enriched = allRooms.map((r) => {
        const b = bookingByRoom.get(r.id) ?? null;
        return {
          ...r,
          activeBooking: b
            ? {
                ...b,
                connectedDevices: sessionCounts.get(b.id) ?? 0,
              }
            : null,
        };
      });

      res.json({ rooms: enriched });
    } catch (err) {
      console.error('GET /api/rooms failed:', err);
      res.status(500).json({ error: 'Failed to load rooms.' });
    }
  });

  app.post('/api/rooms', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const parsed = CreateRoomSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid room data' });
        return;
      }

      const dup = await db
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.roomNumber, parsed.data.roomNumber))
        .limit(1);

      if (dup.length > 0) {
        res.status(409).json({
          error: `Room ${parsed.data.roomNumber} already exists. Choose a unique room number.`,
        });
        return;
      }

      const [created] = await db.insert(rooms).values(parsed.data).returning();
      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'ROOM_CREATE',
        targetType: 'room',
        targetId: String(created.id),
        summary: `Added Room ${created.roomNumber} (${created.roomType})`,
      });
      res.status(201).json({ room: created });
    } catch (err) {
      console.error('POST /api/rooms failed:', err);
      res.status(500).json({ error: 'Failed to create room.' });
    }
  });

  app.patch('/api/rooms/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const roomId = Number(req.params['id']);
      if (!Number.isInteger(roomId) || roomId <= 0) {
        res.status(400).json({ error: 'Invalid room ID' });
        return;
      }
      const parsed = UpdateRoomSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update' });
        return;
      }

      if (parsed.data.roomNumber) {
        const dup = await db
          .select({ id: rooms.id })
          .from(rooms)
          .where(and(eq(rooms.roomNumber, parsed.data.roomNumber), ne(rooms.id, roomId)))
          .limit(1);
        if (dup.length > 0) {
          res.status(409).json({
            error: `Room ${parsed.data.roomNumber} already exists.`,
          });
          return;
        }
      }

      const [updated] = await db
        .update(rooms)
        .set(parsed.data)
        .where(eq(rooms.id, roomId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'ROOM_UPDATE',
        targetType: 'room',
        targetId: String(updated.id),
        summary: `Updated Room ${updated.roomNumber} (${updated.isActive ? 'Active' : 'Inactive'})`,
      });
      res.json({ room: updated });
    } catch (err) {
      console.error('PATCH /api/rooms/:id failed:', err);
      res.status(500).json({ error: 'Failed to update room.' });
    }
  });

  // Bookings & Check-In / Check-Out
  app.get('/api/bookings', requireAuth, async (req, res) => {
    try {
      const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'] : '';
      const allRooms = await db.select().from(rooms);
      const roomMap = new Map(allRooms.map((r) => [r.id, r]));

      const rows = statusFilter
        ? await db
            .select()
            .from(bookings)
            .where(eq(bookings.status, statusFilter))
            .orderBy(desc(bookings.id))
            .limit(100)
        : await db.select().from(bookings).orderBy(desc(bookings.id)).limit(100);

      const activeSessions = await db
        .select()
        .from(networkSessions)
        .where(eq(networkSessions.isActive, true));
      const sessionCounts = new Map<number, number>();
      for (const s of activeSessions) {
        sessionCounts.set(s.bookingId, (sessionCounts.get(s.bookingId) ?? 0) + 1);
      }

      const router = await getRouterStateRecord();
      res.json({
        bookings: rows.map((b) => ({
          ...b,
          roomNumber: roomMap.get(b.roomId)?.roomNumber ?? String(b.roomId),
          roomType: roomMap.get(b.roomId)?.roomType ?? 'Standard',
          connectedDevices: sessionCounts.get(b.id) ?? 0,
          guestPortalUrl: `${router.guestPortalBaseUrl}/s#${b.activationCode}`,
        })),
      });
    } catch (err) {
      console.error('GET /api/bookings failed:', err);
      res.status(500).json({ error: 'Failed to load bookings.' });
    }
  });

  app.post('/api/bookings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const parsed = CreateBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid check-in details' });
        return;
      }

      const roomRows = await db
        .select()
        .from(rooms)
        .where(eq(rooms.id, parsed.data.roomId))
        .limit(1);
      const room = roomRows[0];
      if (!room || !room.isActive) {
        res.status(400).json({ error: 'Selected room is unavailable or inactive.' });
        return;
      }

      const existingActive = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.roomId, room.id), ne(bookings.status, 'closed')))
        .limit(1);
      if (existingActive.length > 0) {
        res.status(409).json({
          error: `Room ${room.roomNumber} already has an active or pending booking.`,
        });
        return;
      }

      const checkOutDate = new Date(parsed.data.checkOutAt);
      if (Number.isNaN(checkOutDate.getTime()) || checkOutDate.getTime() <= Date.now()) {
        res.status(400).json({ error: 'Checkout date & time must be in the future.' });
        return;
      }

      const router = await getRouterStateRecord();
      if (!router.isOnline) {
        res.status(503).json({
          error: `MikroTik router at ${router.routerHost} is offline. Bring router online before provisioning new Wi-Fi tokens.`,
        });
        return;
      }

      const wifiToken = generateSafeToken(8);
      const activationCode = generateSafeToken(8);
      const mikrotikUsername = generateMikrotikUsername(room.roomNumber);

      const [created] = await db
        .insert(bookings)
        .values({
          roomId: room.id,
          guestName: parsed.data.guestName,
          guestPhone: parsed.data.guestPhone,
          wifiSsid: router.ssid,
          wifiToken,
          mikrotikUsername,
          activationCode,
          activationCodeUsed: false,
          deviceLimit: parsed.data.deviceLimit,
          status: 'active',
          checkInAt: new Date(),
          checkOutAt: checkOutDate,
          createdByUserId: req.staffUser!.id,
        })
        .returning();

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'CHECK_IN',
        targetType: 'booking',
        targetId: String(created.id),
        summary: `Checked in ${created.guestName} to Room ${room.roomNumber} (${parsed.data.deviceLimit} devices)`,
      });

      io.emit('booking:updated', { bookingId: created.id, roomId: room.id });

      res.status(201).json({
        booking: {
          ...created,
          roomNumber: room.roomNumber,
          roomType: room.roomType,
          connectedDevices: 0,
          guestPortalUrl: `${router.guestPortalBaseUrl}/s#${created.activationCode}`,
        },
      });
    } catch (err) {
      console.error('POST /api/bookings failed:', err);
      res.status(500).json({ error: 'Check-in failed. Please try again.' });
    }
  });

  app.get('/api/bookings/:id', requireAuth, async (req, res) => {
    try {
      const bookingId = Number(req.params['id']);
      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        res.status(400).json({ error: 'Invalid booking ID' });
        return;
      }

      const rows = await db
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1);
      const booking = rows[0];
      if (!booking) {
        res.status(404).json({ error: 'Booking not found' });
        return;
      }

      const roomRows = await db
        .select()
        .from(rooms)
        .where(eq(rooms.id, booking.roomId))
        .limit(1);
      const sessions = await db
        .select()
        .from(networkSessions)
        .where(eq(networkSessions.bookingId, bookingId))
        .orderBy(desc(networkSessions.startedAt));
      const bookingCalls = await db
        .select()
        .from(calls)
        .where(eq(calls.bookingId, bookingId))
        .orderBy(desc(calls.startedAt));
      const requests = await db
        .select()
        .from(guestRequests)
        .where(eq(guestRequests.bookingId, bookingId))
        .orderBy(desc(guestRequests.createdAt));
      const jobs = await db
        .select()
        .from(revocationJobs)
        .where(eq(revocationJobs.bookingId, bookingId))
        .orderBy(desc(revocationJobs.id))
        .limit(1);
      const router = await getRouterStateRecord();

      res.json({
        booking: {
          ...booking,
          roomNumber: roomRows[0]?.roomNumber ?? String(booking.roomId),
          roomType: roomRows[0]?.roomType ?? 'Standard',
          floor: roomRows[0]?.floor ?? 'Ground',
          connectedDevices: sessions.filter((s) => s.isActive).length,
          guestPortalUrl: `${router.guestPortalBaseUrl}/s#${booking.activationCode}`,
        },
        sessions,
        calls: bookingCalls,
        requests,
        revocationJob: jobs[0] ?? null,
      });
    } catch (err) {
      console.error('GET /api/bookings/:id failed:', err);
      res.status(500).json({ error: 'Failed to load booking details.' });
    }
  });

  app.post('/api/bookings/:id/extend', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookingId = Number(req.params['id']);
      const parsed = ExtendBookingSchema.safeParse(req.body);
      if (!Number.isInteger(bookingId) || !parsed.success) {
        res.status(400).json({ error: 'Provide a valid new checkout date and time.' });
        return;
      }
      const nextDate = new Date(parsed.data.checkOutAt);
      if (Number.isNaN(nextDate.getTime()) || nextDate.getTime() <= Date.now()) {
        res.status(400).json({ error: 'New checkout time must be in the future.' });
        return;
      }

      const [updated] = await db
        .update(bookings)
        .set({ checkOutAt: nextDate })
        .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'active')))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Active booking not found.' });
        return;
      }

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'EXTEND_STAY',
        targetType: 'booking',
        targetId: String(updated.id),
        summary: `Extended stay for ${updated.guestName} to ${nextDate.toISOString()}`,
      });
      io.emit('booking:updated', { bookingId: updated.id });
      res.json({ booking: updated });
    } catch (err) {
      console.error('POST /api/bookings/:id/extend failed:', err);
      res.status(500).json({ error: 'Failed to extend stay.' });
    }
  });

  app.post('/api/bookings/:id/reissue-code', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookingId = Number(req.params['id']);
      if (!Number.isInteger(bookingId)) {
        res.status(400).json({ error: 'Invalid booking ID' });
        return;
      }
      const newCode = generateSafeToken(8);
      const [updated] = await db
        .update(bookings)
        .set({
          activationCode: newCode,
          activationCodeUsed: false,
        })
        .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'active')))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Active booking not found.' });
        return;
      }

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'REISSUE_CODE',
        targetType: 'booking',
        targetId: String(updated.id),
        summary: `Reissued single-use activation code for ${updated.guestName}`,
      });
      const router = await getRouterStateRecord();
      io.emit('booking:updated', { bookingId: updated.id });
      res.json({
        booking: {
          ...updated,
          guestPortalUrl: `${router.guestPortalBaseUrl}/s#${updated.activationCode}`,
        },
      });
    } catch (err) {
      console.error('POST /api/bookings/:id/reissue-code failed:', err);
      res.status(500).json({ error: 'Failed to reissue activation code.' });
    }
  });

  app.post('/api/bookings/:id/checkout', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookingId = Number(req.params['id']);
      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        res.status(400).json({ error: 'Invalid booking ID' });
        return;
      }
      const existing = await db
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1);
      if (!existing[0]) {
        res.status(404).json({ error: 'Booking not found' });
        return;
      }
      if (existing[0].status === 'closed') {
        res.status(409).json({ error: 'Booking is already closed.' });
        return;
      }

      const result = await executeCheckoutRevocation({
        bookingId,
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        io: getIO(),
      });

      res.status(result.ok ? 200 : 503).json(result);
    } catch (err) {
      console.error('POST /api/bookings/:id/checkout failed:', err);
      res.status(500).json({ error: 'Checkout revocation failed.' });
    }
  });

  app.get('/api/bookings/:id/sessions', requireAuth, async (req, res) => {
    try {
      const bookingId = Number(req.params['id']);
      const rows = await db
        .select()
        .from(networkSessions)
        .where(eq(networkSessions.bookingId, bookingId))
        .orderBy(desc(networkSessions.startedAt));
      res.json({ sessions: rows });
    } catch (err) {
      console.error('GET /api/bookings/:id/sessions failed:', err);
      res.status(500).json({ error: 'Failed to load booking sessions.' });
    }
  });

  // Network sessions list for History screen
  app.get('/api/sessions', requireAuth, async (req, res) => {
    try {
      const limit = Math.min(100, Math.max(10, Number(req.query['limit'] ?? 50)));
      const offset = Math.max(0, Number(req.query['offset'] ?? 0));

      const rows = await db
        .select({
          id: networkSessions.id,
          bookingId: networkSessions.bookingId,
          macAddress: networkSessions.macAddress,
          ipAddress: networkSessions.ipAddress,
          deviceLabel: networkSessions.deviceLabel,
          bytesIn: networkSessions.bytesIn,
          bytesOut: networkSessions.bytesOut,
          isActive: networkSessions.isActive,
          startedAt: networkSessions.startedAt,
          endedAt: networkSessions.endedAt,
          guestName: bookings.guestName,
          roomNumber: rooms.roomNumber,
        })
        .from(networkSessions)
        .innerJoin(bookings, eq(networkSessions.bookingId, bookings.id))
        .innerJoin(rooms, eq(bookings.roomId, rooms.id))
        .orderBy(desc(networkSessions.startedAt))
        .limit(limit)
        .offset(offset);

      res.json({ sessions: rows });
    } catch (err) {
      console.error('GET /api/sessions failed:', err);
      res.status(500).json({ error: 'Failed to load network sessions.' });
    }
  });

  // Guest Service Requests Queue
  app.get('/api/requests', requireAuth, async (_req, res) => {
    try {
      const rows = await db
        .select()
        .from(guestRequests)
        .orderBy(desc(guestRequests.createdAt))
        .limit(100);
      res.json({ requests: rows });
    } catch (err) {
      console.error('GET /api/requests failed:', err);
      res.status(500).json({ error: 'Failed to load guest service requests.' });
    }
  });

  app.patch('/api/requests/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const requestId = Number(req.params['id']);
      const parsed = UpdateRequestSchema.safeParse(req.body);
      if (!Number.isInteger(requestId) || !parsed.success) {
        res.status(400).json({ error: 'Invalid request status update.' });
        return;
      }

      const [updated] = await db
        .update(guestRequests)
        .set({
          status: parsed.data.status,
          updatedAt: new Date(),
        })
        .where(eq(guestRequests.id, requestId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Service request not found.' });
        return;
      }

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'REQUEST_UPDATE',
        targetType: 'request',
        targetId: String(updated.id),
        summary: `Marked Room ${updated.roomNumber} ${updated.requestType} as ${updated.status}`,
      });

      io.emit('request:updated', updated);
      res.json({ request: updated });
    } catch (err) {
      console.error('PATCH /api/requests/:id failed:', err);
      res.status(500).json({ error: 'Failed to update guest request.' });
    }
  });

  // Calls log
  app.get('/api/calls', requireAuth, async (_req, res) => {
    try {
      const rows = await db
        .select()
        .from(calls)
        .orderBy(desc(calls.startedAt))
        .limit(100);
      res.json({ calls: rows });
    } catch (err) {
      console.error('GET /api/calls failed:', err);
      res.status(500).json({ error: 'Failed to load call history.' });
    }
  });

  // Router health & pending revocations
  app.get('/api/health/router', requireAuth, async (_req, res) => {
    try {
      const router = await getRouterStateRecord();
      const pendingRevocations = await db
        .select({
          bookingId: bookings.id,
          guestName: bookings.guestName,
          roomNumber: rooms.roomNumber,
          status: bookings.status,
          jobId: revocationJobs.id,
          jobStatus: revocationJobs.status,
          errorMessage: revocationJobs.errorMessage,
          attempts: revocationJobs.attempts,
          steps: revocationJobs.steps,
        })
        .from(bookings)
        .innerJoin(rooms, eq(bookings.roomId, rooms.id))
        .leftJoin(revocationJobs, eq(revocationJobs.bookingId, bookings.id))
        .where(eq(bookings.status, 'revoking'));

      const activeHotspots = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(eq(bookings.status, 'active'));

      res.json({
        router: {
          ...router,
          activeHotspotUsers: activeHotspots.length,
        },
        pendingRevocations,
      });
    } catch (err) {
      console.error('GET /api/health/router failed:', err);
      res.status(500).json({ error: 'Failed to load router health.' });
    }
  });

  app.post('/api/health/router/toggle', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const router = await getRouterStateRecord();
      const nextOnline = typeof req.body?.isOnline === 'boolean' ? req.body.isOnline : !router.isOnline;
      const [updated] = await db
        .update(routerState)
        .set({
          isOnline: nextOnline,
          lastReconcileAt: new Date(),
        })
        .where(eq(routerState.id, router.id))
        .returning();

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'ROUTER_STATE',
        targetType: 'router',
        targetId: updated.routerHost,
        summary: `Router link state set to ${updated.isOnline ? 'Online' : 'Offline'}`,
      });

      io.emit('router:status', updated);
      res.json({ router: updated });
    } catch (err) {
      console.error('POST /api/health/router/toggle failed:', err);
      res.status(500).json({ error: 'Failed to update router link state.' });
    }
  });

  app.post('/api/health/router/retry/:bookingId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const bookingId = Number(req.params['bookingId']);
      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        res.status(400).json({ error: 'Invalid booking ID' });
        return;
      }

      const latestJob = await db
        .select()
        .from(revocationJobs)
        .where(eq(revocationJobs.bookingId, bookingId))
        .orderBy(desc(revocationJobs.id))
        .limit(1);

      const result = await executeCheckoutRevocation({
        bookingId,
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        io: getIO(),
        existingJobId: latestJob[0]?.id,
      });

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'ROUTER_RETRY',
        targetType: 'booking',
        targetId: String(bookingId),
        summary: result.ok
          ? `Retry succeeded: booking #${bookingId} verified clean`
          : `Retry failed: router still unreachable`,
      });

      res.status(result.ok ? 200 : 503).json(result);
    } catch (err) {
      console.error('POST /api/health/router/retry/:bookingId failed:', err);
      res.status(500).json({ error: 'Retry revocation failed.' });
    }
  });

  // Audit Log (Admin only)
  app.get('/api/audit', requireAuth, requireAdmin, async (req, res) => {
    try {
      const page = Math.max(1, Number(req.query['page'] ?? 1));
      const pageSize = 25;
      const offset = (page - 1) * pageSize;

      const rows = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(pageSize)
        .offset(offset);

      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(auditLogs);

      res.json({
        logs: rows,
        page,
        pageSize,
        total,
      });
    } catch (err) {
      console.error('GET /api/audit failed:', err);
      res.status(500).json({ error: 'Failed to load audit log.' });
    }
  });

  // Staff management (Admin only)
  app.get('/api/staff', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const rows = await db.select().from(users).orderBy(users.id);
      res.json({ staff: rows.map(sanitizeUser) });
    } catch (err) {
      console.error('GET /api/staff failed:', err);
      res.status(500).json({ error: 'Failed to load staff accounts.' });
    }
  });

  app.post('/api/staff', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const parsed = CreateStaffSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid staff details' });
        return;
      }
      const username = parsed.data.username.toLowerCase();
      const dup = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, username))
        .limit(1);
      if (dup.length > 0) {
        res.status(409).json({ error: `Username "${username}" is already taken.` });
        return;
      }

      const [created] = await db
        .insert(users)
        .values({
          uid: `local:${username}`,
          email: parsed.data.email.toLowerCase(),
          username,
          displayName: parsed.data.displayName,
          role: parsed.data.role,
          passwordHash: hashPassword(parsed.data.password),
          isActive: true,
        })
        .returning();

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'STAFF_CREATE',
        targetType: 'staff',
        targetId: String(created.id),
        summary: `Created ${created.role} account (${created.username})`,
      });
      res.status(201).json({ staff: sanitizeUser(created) });
    } catch (err) {
      console.error('POST /api/staff failed:', err);
      res.status(500).json({ error: 'Failed to create staff account.' });
    }
  });

  app.patch('/api/staff/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const targetId = Number(req.params['id']);
      const parsed = UpdateStaffSchema.safeParse(req.body);
      if (!Number.isInteger(targetId) || !parsed.success) {
        res.status(400).json({ error: 'Invalid staff update payload.' });
        return;
      }

      const updateValues: Partial<StaffUserRow> = {};
      if (parsed.data.displayName !== undefined) updateValues.displayName = parsed.data.displayName;
      if (parsed.data.role !== undefined) updateValues.role = parsed.data.role;
      if (parsed.data.isActive !== undefined) updateValues.isActive = parsed.data.isActive;
      if (parsed.data.unlockAccount) {
        updateValues.failedLoginAttempts = 0;
        updateValues.lockedUntil = null;
      }
      if (parsed.data.resetPassword) {
        updateValues.passwordHash = hashPassword(parsed.data.resetPassword);
      }

      const [updated] = await db
        .update(users)
        .set(updateValues)
        .where(eq(users.id, targetId))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Staff member not found.' });
        return;
      }

      await db.insert(auditLogs).values({
        actorUserId: req.staffUser!.id,
        actorName: req.staffUser!.displayName,
        actorRole: req.staffUser!.role,
        action: 'STAFF_UPDATE',
        targetType: 'staff',
        targetId: String(updated.id),
        summary: `Updated staff account ${updated.username} (${updated.role}, ${updated.isActive ? 'active' : 'deactivated'})`,
      });
      res.json({ staff: sanitizeUser(updated) });
    } catch (err) {
      console.error('PATCH /api/staff/:id failed:', err);
      res.status(500).json({ error: 'Failed to update staff account.' });
    }
  });

  // Admin TOTP 2FA enrollment & verification
  app.post('/api/admin/totp/setup', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const secret = generateBase32Secret(20);
      const recoveryCodes = generateRecoveryCodes(6);
      const label = encodeURIComponent(`LodgeLink:${req.staffUser!.username}`);
      const otpauthUri = `otpauth://totp/${label}?secret=${secret}&issuer=LodgeLink`;

      await db
        .update(users)
        .set({
          totpSecret: secret,
          totpEnabled: false,
          recoveryCodes,
        })
        .where(eq(users.id, req.staffUser!.id));

      res.json({
        secret,
        otpauthUri,
        recoveryCodes,
      });
    } catch (err) {
      console.error('POST /api/admin/totp/setup failed:', err);
      res.status(500).json({ error: 'Failed to initialize TOTP enrollment.' });
    }
  });

  app.post('/api/admin/totp/verify', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const parsed = VerifyTotpSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid code' });
        return;
      }
      const secret = req.staffUser!.totpSecret;
      if (!secret) {
        res.status(400).json({ error: 'Generate an authenticator secret first.' });
        return;
      }
      if (!verifyTotpCode(secret, parsed.data.code)) {
        res.status(400).json({ error: 'Verification code did not match. Check device clock.' });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({ totpEnabled: true })
        .where(eq(users.id, req.staffUser!.id))
        .returning();

      await db.insert(auditLogs).values({
        actorUserId: updated.id,
        actorName: updated.displayName,
        actorRole: updated.role,
        action: 'TOTP_ENABLE',
        targetType: 'staff',
        targetId: String(updated.id),
        summary: `Enabled TOTP 2FA for ${updated.username}`,
      });
      res.json({ user: sanitizeUser(updated) });
    } catch (err) {
      console.error('POST /api/admin/totp/verify failed:', err);
      res.status(500).json({ error: 'Failed to activate 2FA.' });
    }
  });

  app.post('/api/admin/totp/disable', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const [updated] = await db
        .update(users)
        .set({ totpEnabled: false, totpSecret: null, recoveryCodes: [] })
        .where(eq(users.id, req.staffUser!.id))
        .returning();

      await db.insert(auditLogs).values({
        actorUserId: updated.id,
        actorName: updated.displayName,
        actorRole: updated.role,
        action: 'TOTP_DISABLE',
        targetType: 'staff',
        targetId: String(updated.id),
        summary: `Disabled TOTP 2FA for ${updated.username}`,
      });
      res.json({ user: sanitizeUser(updated) });
    } catch (err) {
      console.error('POST /api/admin/totp/disable failed:', err);
      res.status(500).json({ error: 'Failed to disable 2FA.' });
    }
  });

  // Guest APK Simulator helpers (for testing LAN WebSocket & WebRTC workflows directly from reception PC)
  app.post('/api/simulator/request', requireAuth, async (req, res) => {
    try {
      const parsed = SimulateGuestRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid guest request payload.' });
        return;
      }
      const rows = await db
        .select({
          bookingId: bookings.id,
          guestName: bookings.guestName,
          roomNumber: rooms.roomNumber,
          status: bookings.status,
        })
        .from(bookings)
        .innerJoin(rooms, eq(bookings.roomId, rooms.id))
        .where(eq(bookings.id, parsed.data.bookingId))
        .limit(1);

      const target = rows[0];
      if (!target || target.status !== 'active') {
        res.status(404).json({ error: 'Active booking not found.' });
        return;
      }

      const [created] = await db
        .insert(guestRequests)
        .values({
          bookingId: target.bookingId,
          roomNumber: target.roomNumber,
          guestName: target.guestName,
          requestType: parsed.data.requestType,
          note: parsed.data.note ?? 'Sent via LodgeLink guest handset',
          status: 'PENDING',
        })
        .returning();

      io.emit('request:new', created);
      res.status(201).json({ request: created });
    } catch (err) {
      console.error('POST /api/simulator/request failed:', err);
      res.status(500).json({ error: 'Failed to dispatch guest request.' });
    }
  });

  app.post('/api/simulator/call', requireAuth, async (req, res) => {
    try {
      const parsed = SimulateGuestCallSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid booking selection.' });
        return;
      }
      const rows = await db
        .select({
          bookingId: bookings.id,
          guestName: bookings.guestName,
          roomNumber: rooms.roomNumber,
          status: bookings.status,
        })
        .from(bookings)
        .innerJoin(rooms, eq(bookings.roomId, rooms.id))
        .where(eq(bookings.id, parsed.data.bookingId))
        .limit(1);

      const target = rows[0];
      if (!target || target.status !== 'active') {
        res.status(404).json({ error: 'Active booking not found.' });
        return;
      }

      const result = await dispatchIncomingGuestCall({
        bookingId: target.bookingId,
        roomNumber: target.roomNumber,
        guestName: target.guestName,
      });

      res.json(result);
    } catch (err) {
      console.error('POST /api/simulator/call failed:', err);
      res.status(500).json({ error: 'Failed to initiate intercom call.' });
    }
  });

  // Optional AI Concierge / Operations Analysis routes (gracefully fail if offline or key absent)
  app.post('/api/assistant/draft', requireAuth, async (req, res) => {
    try {
      const guestName = String(req.body?.guestName ?? '').trim();
      const roomNumber = String(req.body?.roomNumber ?? '').trim();
      const context = String(req.body?.context ?? '').trim();
      if (!guestName || !roomNumber || !context) {
        res.status(400).json({ error: 'Guest name, room number, and context are required.' });
        return;
      }
      const draft = await generateLowLatencyDraft({ guestName, roomNumber, context });
      res.json({ draft, model: 'gemini-3.5-flash-lite' });
    } catch (err) {
      console.error('POST /api/assistant/draft failed:', err);
      const message = err instanceof Error ? err.message : 'Unable to generate draft.';
      res.status(503).json({ error: message });
    }
  });

  app.post('/api/assistant/analyze', requireAuth, async (req, res) => {
    try {
      const question = String(req.body?.question ?? '').trim();
      if (!question) {
        res.status(400).json({ error: 'Enter an operational question to analyze.' });
        return;
      }

      const activeBookings = await db
        .select({
          id: bookings.id,
          guestName: bookings.guestName,
          status: bookings.status,
          checkOutAt: bookings.checkOutAt,
          roomNumber: rooms.roomNumber,
        })
        .from(bookings)
        .innerJoin(rooms, eq(bookings.roomId, rooms.id))
        .where(ne(bookings.status, 'closed'));

      const pendingRequests = await db
        .select()
        .from(guestRequests)
        .where(ne(guestRequests.status, 'COMPLETED'));

      const router = await getRouterStateRecord();
      const snapshot = JSON.stringify(
        {
          routerOnline: router.isOnline,
          activeBookings,
          pendingRequests,
        },
        null,
        2,
      );

      const analysis = await generateHighThinkingAnalysis({
        question,
        operationalSnapshot: snapshot,
      });
      res.json({ analysis, model: 'gemini-4-hydrogen' });
    } catch (err) {
      console.error('POST /api/assistant/analyze failed:', err);
      const message = err instanceof Error ? err.message : 'Unable to run operational analysis.';
      res.status(503).json({ error: message });
    }
  });

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(3000, '0.0.0.0', () => {
    console.log('LodgeLink Reception server listening on http://0.0.0.0:3000');
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
