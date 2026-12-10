import Fastify, { type FastifyInstance } from 'fastify';
import type { HealthResponse } from '@lodgelink/shared';

/** Build and configure the Fastify application instance. */
export function buildApp(): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  app.get('/api/health', async (): Promise<HealthResponse> => {
    return { status: 'ok', service: 'server' };
  });

  return app;
}
