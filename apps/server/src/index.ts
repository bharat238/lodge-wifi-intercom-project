import { buildApp } from './app.js';
import { createDrizzleApkRepository } from './apk/repository.js';
import { createDrizzleAuthRepository } from './auth/repository.js';
import { createDrizzleBookingRepository } from './bookings/repository.js';
import { createDrizzleGuestRepository } from './guest/repository.js';
import { createDrizzleRealtimeRepository } from './realtime/repository.js';
import { createDrizzleRequestsRepository } from './requests/repository.js';
import { createDrizzleReportsRepository } from './reports/repository.js';
import { createDrizzleOpsRepository } from './ops/repository.js';
import { createDrizzleStaffRepository } from './staff/repository.js';
import type { RealtimeHub } from './realtime/service.js';
import { ConfigValidationError, loadConfig } from './config.js';
import { createDatabaseClient } from './db/client.js';
import { createRouterGateway } from './router/factory.js';
import { createWorkerRepository } from './workers/repository.js';
import { BookingWorkers, type WorkerEvent } from './workers/service.js';

const ROUTER_HEALTH_INTERVAL_MS = 15_000;

async function start(): Promise<void> {
  const config = loadConfig();
  const router = createRouterGateway(config);
  const database = createDatabaseClient(config.databaseUrl);
  const workers = new BookingWorkers({
    router,
    repository: createWorkerRepository(database.db),
    tokenEncryptionKeys: config.tokenEncryptionKeys,
    routerProfile: config.routerHotspotProfile ?? 'default',
    reportError: (worker, error) => {
      const errorName = error instanceof Error ? error.name : 'unknown_error';
      console.error(`${worker} worker pass failed: ${errorName}`);
    },
  });
  let realtimeHub: RealtimeHub | undefined;
  let routerHealthTimer: NodeJS.Timeout | undefined;
  let routerHealthInFlight = false;
  const app = buildApp({
    auth: {
      config,
      repository: createDrizzleAuthRepository(database.db),
    },
    bookings: createDrizzleBookingRepository(database.db),
    guests: {
      config,
      repository: createDrizzleGuestRepository(database.db),
    },
    realtime: createDrizzleRealtimeRepository(database.db),
    requests: createDrizzleRequestsRepository(database.db),
    staff: createDrizzleStaffRepository(database.db),
    reports: createDrizzleReportsRepository(database.db),
    ops: createDrizzleOpsRepository(database.db),
    apk: {
      repository: createDrizzleApkRepository(database.db),
      storageDir: config.apkStorageDir,
      ...(config.lodgeCaCertPath ? { lodgeCaCertPath: config.lodgeCaCertPath } : {}),
    },
    onRealtimeHub: (hub) => {
      realtimeHub = hub;
    },
    router,
    onClose: async () => {
      if (routerHealthTimer) {
        clearInterval(routerHealthTimer);
      }
      await workers.stop();
      await database.close();
    },
  });
  const publishRouterHealth = async (): Promise<void> => {
    if (routerHealthInFlight) {
      return;
    }
    routerHealthInFlight = true;
    try {
      const health = await router.ping();
      realtimeHub?.notifyRouterStatus({
        ok: health.status === 'online',
        latencyMs: health.latencyMs,
        at: health.checkedAt,
      });
    } catch (error) {
      const errorName = error instanceof Error ? error.name : 'unknown_error';
      console.error(`Router health check failed: ${errorName}`);
      realtimeHub?.notifyRouterStatus({
        ok: false,
        latencyMs: null,
        at: new Date().toISOString(),
      });
    } finally {
      routerHealthInFlight = false;
    }
  };
  workers.events.on('event', (event: WorkerEvent) => {
    if (event.type === 'booking.updated') {
      realtimeHub?.notifyBookingUpdated(event.bookingId, event.status);
      if (event.status === 'revoking' || event.status === 'closed') {
        realtimeHub?.revokeBooking(event.bookingId, 'expired');
      }
    } else if (event.type === 'provision.updated') {
      realtimeHub?.notifyJobUpdated({
        bookingId: event.bookingId,
        jobId: event.jobId,
        kind: 'provision',
        status: event.status,
        ...(event.errorCode ? { errorCode: event.errorCode } : {}),
      });
    } else if (event.type === 'revocation.updated') {
      realtimeHub?.notifyRevocationProgress(event);
      realtimeHub?.notifyJobUpdated({
        bookingId: event.bookingId,
        jobId: event.jobId,
        kind: 'revocation',
        status: event.status,
        steps: event.steps,
        ...(event.errorCode ? { errorCode: event.errorCode } : {}),
      });
    }
  });
  try {
    await workers.start();
    await app.listen({ port: config.port, host: config.host });
    void publishRouterHealth();
    routerHealthTimer = setInterval(() => void publishRouterHealth(), ROUTER_HEALTH_INTERVAL_MS);
  } catch (error) {
    await app.close();
    throw error;
  }
}

void start().catch((error: unknown) => {
  if (error instanceof ConfigValidationError) {
    console.error(error.message);
  } else {
    console.error('Server failed to start:', error);
  }
  process.exitCode = 1;
});
