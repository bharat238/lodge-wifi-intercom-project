import Fastify, { type FastifyInstance } from 'fastify';
import { ListCallsResponseSchema, type HealthResponse } from '@lodgelink/shared';
import type { ServerConfig } from './config.js';
import type { ApkRepository } from './apk/repository.js';
import { registerApkRoutes } from './apk/routes.js';
import type { AuthRepository } from './auth/repository.js';
import { registerAuthRoutes } from './auth/routes.js';
import type { BookingRepository } from './bookings/repository.js';
import { registerBookingRoutes } from './bookings/routes.js';
import type { GuestRepository } from './guest/repository.js';
import { registerGuestRoutes } from './guest/routes.js';
import { registerRealtimeServer, type RealtimeHub } from './realtime/service.js';
import type { RealtimeRepository } from './realtime/repository.js';
import type { RequestsRepository } from './requests/repository.js';
import { registerRequestRoutes } from './requests/routes.js';
import type { StaffRepository } from './staff/repository.js';
import { registerStaffRoutes } from './staff/routes.js';
import type { ReportsRepository } from './reports/repository.js';
import { registerReportsRoutes } from './reports/routes.js';
import type { OpsRepository } from './ops/repository.js';
import { registerOpsRoutes } from './ops/routes.js';
import { FakeRouterGateway } from './router/fake.js';
import { registerFakeRouterTestRoutes } from './router/test-routes.js';
import type { RouterGateway } from './router/gateway.js';

interface BuildAppOptions {
  auth?: {
    config: ServerConfig;
    repository: AuthRepository;
  };
  bookings?: BookingRepository;
  guests?: {
    repository: GuestRepository;
    config: ServerConfig;
  };
  realtime?: RealtimeRepository;
  requests?: RequestsRepository;
  staff?: StaffRepository;
  reports?: ReportsRepository;
  ops?: OpsRepository;
  apk?: {
    repository: ApkRepository;
    storageDir: string;
    lodgeCaCertPath?: string;
  };
  onRealtimeHub?: (hub: RealtimeHub) => void;
  router?: RouterGateway;
  onClose?: () => Promise<void>;
}

/** Build and configure the Fastify application instance. */
export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });
  let realtimeHub: RealtimeHub | undefined;

  if (options.realtime) {
    if (!options.auth || !options.guests) {
      throw new Error('Realtime sockets require staff authentication and guest repositories');
    }
    realtimeHub = registerRealtimeServer(app.server, {
      config: options.auth.config,
      authRepository: options.auth.repository,
      guestRepository: options.guests.repository,
      repository: options.realtime,
      reportError: (error) => {
        const errorName = error instanceof Error ? error.name : 'unknown_error';
        app.log.error({ errorName }, 'Realtime operation failed');
      },
    });
    options.onRealtimeHub?.(realtimeHub);
  }

  app.get('/api/health', async (): Promise<HealthResponse> => {
    return { status: 'ok', service: 'server' };
  });

  if (options.auth) {
    const staffGuards = registerAuthRoutes(app, {
      ...options.auth,
      ...(realtimeHub ? { realtime: realtimeHub } : {}),
    });
    if (options.bookings) {
      registerBookingRoutes(app, {
        ...staffGuards,
        config: options.auth.config,
        repository: options.bookings,
        ...(realtimeHub ? { realtime: realtimeHub } : {}),
      });
    }
    if (options.requests) {
      registerRequestRoutes(app, {
        ...staffGuards,
        repository: options.requests,
        ...(realtimeHub ? { realtime: realtimeHub } : {}),
      });
    }
    if (options.staff) {
      registerStaffRoutes(app, {
        ...staffGuards,
        repository: options.staff,
      });
    }
    if (options.reports) {
      registerReportsRoutes(app, {
        ...staffGuards,
        repository: options.reports,
      });
    }
    if (options.ops) {
      registerOpsRoutes(app, {
        ...staffGuards,
        repository: options.ops,
      });
    }
    if (options.apk) {
      registerApkRoutes(app, {
        ...staffGuards,
        repository: options.apk.repository,
        storageDir: options.apk.storageDir,
        ...(options.apk.lodgeCaCertPath ? { lodgeCaCertPath: options.apk.lodgeCaCertPath } : {}),
      });
    }
    const router = options.router;
    if (router) {
      app.get('/api/health/router', { preHandler: staffGuards.authenticate }, async () => {
        try {
          return await router.ping();
        } catch (error) {
          const message =
            error instanceof Error ? error.message : 'Router health could not be read';
          return {
            status: 'offline',
            checkedAt: new Date().toISOString(),
            latencyMs: null,
            message,
          };
        }
      });
    }
    const realtime = options.realtime;
    if (realtime) {
      app.get('/api/calls', { preHandler: staffGuards.authenticate }, async () => {
        const rows = await realtime.listCalls(100);
        return ListCallsResponseSchema.parse({
          calls: rows.map(({ call, roomNumber }) => ({
            id: call.id,
            bookingId: call.bookingId,
            roomNumber,
            staffId: call.acceptedBy,
            status:
              call.state === 'ringing'
                ? 'ringing'
                : call.state === 'accepted' || call.state === 'connected'
                  ? 'accepted'
                  : call.outcome === 'missed'
                    ? 'missed'
                    : call.outcome === 'declined'
                      ? 'declined'
                      : call.outcome === 'busy'
                        ? 'busy'
                        : 'ended',
            startedAt: call.startedAt.toISOString(),
            answeredAt: call.answeredAt?.toISOString() ?? null,
            endedAt: call.endedAt?.toISOString() ?? null,
            endReason:
              call.state !== 'ended'
                ? null
                : call.outcome === 'ended_at_checkout'
                  ? 'revoked'
                  : call.outcome === 'missed'
                    ? 'timeout'
                    : call.outcome === 'declined'
                      ? 'declined'
                      : call.outcome === 'busy'
                        ? 'busy'
                        : call.outcome === 'failed'
                          ? 'disconnect'
                          : 'hangup',
          })),
          pagination: { page: 1, limit: 100, total: rows.length, totalPages: 1 },
        });
      });
    }
    if (options.auth.config.nodeEnv === 'test' && options.router instanceof FakeRouterGateway) {
      registerFakeRouterTestRoutes(app, options.router, options.auth.config.nodeEnv);
    }
  } else if (options.bookings) {
    throw new Error('Booking routes require staff authentication');
  }
  if (options.guests) {
    registerGuestRoutes(app, {
      ...options.guests,
      ...(realtimeHub ? { realtime: realtimeHub } : {}),
    });
  }
  app.addHook('onClose', async () => {
    await realtimeHub?.close();
    await options.onClose?.();
  });

  return app;
}
