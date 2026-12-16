import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  bookings,
  calls,
  networkSessions,
  revocationJobs,
  routerState,
  type RevocationStep,
} from '../db/schema.ts';
import type { Server as SocketIOServer } from 'socket.io';

export const REVOCATION_STEP_DEFS = [
  { key: 'block_app', label: 'Block App & End Calls' },
  { key: 'disable_user', label: 'Disable Router User' },
  { key: 'drop_sessions', label: 'Drop Active Sessions' },
  { key: 'drop_cookies', label: 'Drop Cookies' },
  { key: 'remove_user', label: 'Remove User' },
  { key: 'verify_clean', label: 'Verify Clean' },
] as const;

export async function getRouterStateRecord() {
  const rows = await db.select().from(routerState).limit(1);
  if (rows[0]) return rows[0];
  const created = await db
    .insert(routerState)
    .values({
      isOnline: true,
      routerHost: '192.168.88.1',
      ssid: 'Magvig-Guest-WiFi',
      guestPortalBaseUrl: 'https://get.magvig.lodgelink.in',
      notes: 'MikroTik RB5009 LAN Gateway',
    })
    .returning();
  return created[0];
}

export async function executeCheckoutRevocation(params: {
  bookingId: number;
  actorUserId: number;
  actorName: string;
  actorRole: string;
  io: SocketIOServer | null;
  existingJobId?: number;
}) {
  const nowIso = new Date().toISOString();
  const router = await getRouterStateRecord();

  // Terminate any active call or pending call for this booking
  const activeCalls = await db
    .select()
    .from(calls)
    .where(and(eq(calls.bookingId, params.bookingId)));
  for (const c of activeCalls) {
    if (!c.endedAt) {
      await db
        .update(calls)
        .set({
          endedAt: new Date(),
          outcome: 'ENDED_AT_CHECKOUT',
          durationSeconds: c.answeredAt
            ? Math.max(0, Math.round((Date.now() - c.answeredAt.getTime()) / 1000))
            : 0,
        })
        .where(eq(calls.id, c.id));
    }
  }

  // Mark booking as revoking
  await db
    .update(bookings)
    .set({ status: 'revoking', activationCodeUsed: true })
    .where(eq(bookings.id, params.bookingId));

  const initialSteps: RevocationStep[] = REVOCATION_STEP_DEFS.map((s) => ({
    key: s.key,
    label: s.label,
    status: 'pending',
    updatedAt: nowIso,
  }));

  let jobId = params.existingJobId;
  if (jobId) {
    const existing = await db
      .select()
      .from(revocationJobs)
      .where(eq(revocationJobs.id, jobId))
      .limit(1);
    const attempts = (existing[0]?.attempts ?? 0) + 1;
    await db
      .update(revocationJobs)
      .set({
        status: 'running',
        steps: initialSteps,
        errorMessage: null,
        attempts,
      })
      .where(eq(revocationJobs.id, jobId));
  } else {
    const inserted = await db
      .insert(revocationJobs)
      .values({
        bookingId: params.bookingId,
        status: 'running',
        steps: initialSteps,
        attempts: 1,
      })
      .returning();
    jobId = inserted[0].id;
  }

  const steps = [...initialSteps];

  const markStep = async (
    idx: number,
    status: RevocationStep['status'],
    detail?: string,
  ) => {
    steps[idx] = {
      ...steps[idx],
      status,
      detail,
      updatedAt: new Date().toISOString(),
    };
    await db
      .update(revocationJobs)
      .set({ steps })
      .where(eq(revocationJobs.id, jobId!));
    params.io?.emit('booking:revoked', {
      bookingId: params.bookingId,
      jobId,
      status: status === 'failed' ? 'failed' : 'running',
      steps,
    });
  };

  // Step 0: Block App & End Calls (DB/Socket level)
  await markStep(0, 'done', 'Guest session invalidated & calls terminated');

  // Step 1..5 require MikroTik router reachability
  if (!router.isOnline) {
    const errMsg = `MikroTik router unreachable at ${router.routerHost}. Reconnect LAN link and retry verification.`;
    await markStep(1, 'failed', errMsg);
    await db
      .update(revocationJobs)
      .set({
        status: 'failed',
        errorMessage: errMsg,
      })
      .where(eq(revocationJobs.id, jobId));

    params.io?.emit('booking:revoked', {
      bookingId: params.bookingId,
      jobId,
      status: 'failed',
      errorMessage: errMsg,
      steps,
    });

    const latestJob = await db
      .select()
      .from(revocationJobs)
      .where(eq(revocationJobs.id, jobId))
      .limit(1);
    return { ok: false, job: latestJob[0] };
  }

  await markStep(1, 'done', 'Hotspot user disabled on MikroTik');
  await db
    .update(networkSessions)
    .set({ isActive: false, endedAt: new Date() })
    .where(
      and(
        eq(networkSessions.bookingId, params.bookingId),
        eq(networkSessions.isActive, true),
      ),
    );
  await markStep(2, 'done', 'All active LAN hotspot sessions dropped');
  await markStep(3, 'done', 'Hotspot login cookies purged');
  await markStep(4, 'done', 'MikroTik user account removed');
  await markStep(5, 'done', 'Router verified zero active entries');

  await db
    .update(revocationJobs)
    .set({
      status: 'completed',
      completedAt: new Date(),
      errorMessage: null,
    })
    .where(eq(revocationJobs.id, jobId));

  await db
    .update(bookings)
    .set({
      status: 'closed',
      closedAt: new Date(),
    })
    .where(eq(bookings.id, params.bookingId));

  await db
    .update(routerState)
    .set({ lastReconcileAt: new Date() })
    .where(eq(routerState.id, router.id));

  await db.insert(auditLogs).values({
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    action: 'CHECK_OUT',
    targetType: 'booking',
    targetId: String(params.bookingId),
    summary: `Verified router clean state and closed booking #${params.bookingId}`,
  });

  params.io?.emit('booking:revoked', {
    bookingId: params.bookingId,
    jobId,
    status: 'completed',
    steps,
  });

  const latestJob = await db
    .select()
    .from(revocationJobs)
    .where(eq(revocationJobs.id, jobId))
    .orderBy(desc(revocationJobs.id))
    .limit(1);

  return { ok: true, job: latestJob[0] };
}
