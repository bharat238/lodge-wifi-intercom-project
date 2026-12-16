import type { Server as HttpServer } from 'node:http';
import { eq } from 'drizzle-orm';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { db } from '../db/index.ts';
import { calls } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { generateTurnCredentials, verifyStaffToken } from './crypto.ts';

interface ActiveCallSession {
  callId: number;
  bookingId: number;
  roomNumber: string;
  guestName: string;
  state: 'ringing' | 'connected';
  answeredAt?: number;
  ringTimer?: NodeJS.Timeout;
  callerSocketId?: string;
  staffSocketId?: string;
}

let ioInstance: SocketIOServer | null = null;
let currentActiveCall: ActiveCallSession | null = null;

export function getIO(): SocketIOServer | null {
  return ioInstance;
}

export function getCurrentActiveCall() {
  return currentActiveCall;
}

export async function dispatchIncomingGuestCall(params: {
  bookingId: number;
  roomNumber: string;
  guestName: string;
  callerSocketId?: string;
}) {
  if (!ioInstance) {
    throw new Error('Realtime server not initialized');
  }

  // If reception is already ringing or on a call, reject automatically as busy
  if (currentActiveCall) {
    const [busyCall] = await db
      .insert(calls)
      .values({
        bookingId: params.bookingId,
        roomNumber: params.roomNumber,
        guestName: params.guestName,
        startedAt: new Date(),
        endedAt: new Date(),
        durationSeconds: 0,
        outcome: 'BUSY',
      })
      .returning();

    ioInstance.emit('call:logged', busyCall);
    if (params.callerSocketId) {
      ioInstance.to(params.callerSocketId).emit('call:busy', {
        callId: busyCall.id,
        reason: 'Reception desk is currently on another call',
      });
    }
    return { status: 'busy' as const, call: busyCall };
  }

  const [newCall] = await db
    .insert(calls)
    .values({
      bookingId: params.bookingId,
      roomNumber: params.roomNumber,
      guestName: params.guestName,
      startedAt: new Date(),
      durationSeconds: 0,
      outcome: 'MISSED',
    })
    .returning();

  const ringTimer = setTimeout(async () => {
    if (currentActiveCall && currentActiveCall.callId === newCall.id && currentActiveCall.state === 'ringing') {
      const endedAt = new Date();
      const [updated] = await db
        .update(calls)
        .set({
          endedAt,
          outcome: 'MISSED',
          durationSeconds: 0,
        })
        .where(eq(calls.id, newCall.id))
        .returning();
      currentActiveCall = null;
      ioInstance?.emit('call:ended', {
        callId: newCall.id,
        outcome: 'MISSED',
        call: updated,
      });
      ioInstance?.emit('call:logged', updated);
    }
  }, 30_000);

  currentActiveCall = {
    callId: newCall.id,
    bookingId: params.bookingId,
    roomNumber: params.roomNumber,
    guestName: params.guestName,
    state: 'ringing',
    ringTimer,
    callerSocketId: params.callerSocketId,
  };

  ioInstance.emit('call:incoming', {
    callId: newCall.id,
    bookingId: params.bookingId,
    roomNumber: params.roomNumber,
    guestName: params.guestName,
    startedAt: newCall.startedAt.toISOString(),
    timeoutSeconds: 30,
  });

  return { status: 'ringing' as const, call: newCall };
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
  });

  io.use(async (socket: Socket, next) => {
    try {
      const token =
        (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
        '';
      if (!token) {
        next(new Error('Authentication required'));
        return;
      }
      if (token.startsWith('ll_staff.')) {
        const staffPayload = verifyStaffToken(token);
        if (!staffPayload) {
          next(new Error('Invalid session token'));
          return;
        }
        socket.data.staffUid = staffPayload.uid;
        socket.data.role = staffPayload.role;
        next();
        return;
      }
      const decoded = await adminAuth.verifyIdToken(token);
      socket.data.staffUid = decoded.uid;
      next();
    } catch {
      next(new Error('Unauthorized socket connection'));
    }
  });

  io.on('connection', (socket: Socket) => {
    if (currentActiveCall && currentActiveCall.state === 'ringing') {
      socket.emit('call:incoming', {
        callId: currentActiveCall.callId,
        bookingId: currentActiveCall.bookingId,
        roomNumber: currentActiveCall.roomNumber,
        guestName: currentActiveCall.guestName,
        startedAt: new Date().toISOString(),
        timeoutSeconds: 30,
      });
    }

    socket.on('call:accept', async (payload: { callId: number }) => {
      if (!currentActiveCall || currentActiveCall.callId !== payload?.callId) return;
      if (currentActiveCall.ringTimer) clearTimeout(currentActiveCall.ringTimer);
      currentActiveCall.state = 'connected';
      currentActiveCall.answeredAt = Date.now();
      currentActiveCall.staffSocketId = socket.id;

      const turn = generateTurnCredentials(currentActiveCall.callId);
      const [updated] = await db
        .update(calls)
        .set({
          answeredAt: new Date(currentActiveCall.answeredAt),
          outcome: 'ANSWERED',
        })
        .where(eq(calls.id, currentActiveCall.callId))
        .returning();

      io.emit('call:accepted', {
        callId: currentActiveCall.callId,
        roomNumber: currentActiveCall.roomNumber,
        guestName: currentActiveCall.guestName,
        turn,
        call: updated,
      });
    });

    socket.on('call:reject', async (payload: { callId: number }) => {
      if (!currentActiveCall || currentActiveCall.callId !== payload?.callId) return;
      if (currentActiveCall.ringTimer) clearTimeout(currentActiveCall.ringTimer);
      const callId = currentActiveCall.callId;
      currentActiveCall = null;

      const [updated] = await db
        .update(calls)
        .set({
          endedAt: new Date(),
          outcome: 'DECLINED',
          durationSeconds: 0,
        })
        .where(eq(calls.id, callId))
        .returning();

      io.emit('call:ended', { callId, outcome: 'DECLINED', call: updated });
      io.emit('call:logged', updated);
    });

    socket.on('call:end', async (payload: { callId: number }) => {
      if (!currentActiveCall || currentActiveCall.callId !== payload?.callId) return;
      if (currentActiveCall.ringTimer) clearTimeout(currentActiveCall.ringTimer);
      const durationSeconds = currentActiveCall.answeredAt
        ? Math.max(1, Math.round((Date.now() - currentActiveCall.answeredAt) / 1000))
        : 0;
      const outcome = currentActiveCall.answeredAt ? 'ANSWERED' : 'MISSED';
      const callId = currentActiveCall.callId;
      currentActiveCall = null;

      const [updated] = await db
        .update(calls)
        .set({
          endedAt: new Date(),
          durationSeconds,
          outcome,
        })
        .where(eq(calls.id, callId))
        .returning();

      io.emit('call:ended', { callId, outcome, durationSeconds, call: updated });
      io.emit('call:logged', updated);
    });

    socket.on('webrtc:offer', (payload: unknown) => {
      socket.broadcast.emit('webrtc:offer', payload);
    });

    socket.on('webrtc:answer', (payload: unknown) => {
      socket.broadcast.emit('webrtc:answer', payload);
    });

    socket.on('webrtc:ice', (payload: unknown) => {
      socket.broadcast.emit('webrtc:ice', payload);
    });
  });

  ioInstance = io;
  return io;
}
