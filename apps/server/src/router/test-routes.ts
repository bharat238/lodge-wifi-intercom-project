import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from '@lodgelink/shared';
import { FAKE_ROUTER_OPERATIONS, type FakeRouterGateway } from './fake.js';

const fakeRouterControlSchema = z.strictObject({
  offline: z.boolean().optional(),
  slowMs: z.number().int().min(0).max(8_000).optional(),
  leaveSessionAfterRemove: z.boolean().optional(),
  duplicateCookie: z.boolean().optional(),
  failNext: z.enum(FAKE_ROUTER_OPERATIONS).optional(),
});

const fakeRouterLoginSchema = z.strictObject({
  username: z.string().regex(/^r[a-z0-9]{1,10}$/),
  password: z.string().min(1).max(128),
  mac: z.string().max(32).optional(),
  ip: z.string().max(64).optional(),
});

export function registerFakeRouterTestRoutes(
  app: FastifyInstance,
  router: FakeRouterGateway,
  nodeEnv: string,
): void {
  if (nodeEnv !== 'test') {
    throw new Error('FakeRouter test routes can only be registered in test mode');
  }

  app.get('/__test/router/state', async () => router.snapshot());

  app.post('/__test/router/control', async (request, reply) => {
    const parsed = fakeRouterControlSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendValidationError(reply, parsed.error.issues);
    }
    if (parsed.data.offline !== undefined) {
      router.offline(parsed.data.offline);
    }
    if (parsed.data.slowMs !== undefined) {
      router.setSlowMs(parsed.data.slowMs);
    }
    if (parsed.data.leaveSessionAfterRemove !== undefined) {
      router.leaveSessionAfterRemove(parsed.data.leaveSessionAfterRemove);
    }
    if (parsed.data.duplicateCookie !== undefined) {
      router.duplicateCookie(parsed.data.duplicateCookie);
    }
    if (parsed.data.failNext !== undefined) {
      router.failNext(parsed.data.failNext);
    }
    return reply.code(204).send();
  });

  app.post('/__test/router/login', async (request, reply) => {
    const parsed = fakeRouterLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendValidationError(reply, parsed.error.issues);
    }
    const authenticated = await router.simulateLogin(parsed.data);
    return reply.send({ authenticated });
  });
}

function sendValidationError(
  reply: FastifyReply,
  issues: Array<{ path: PropertyKey[]; message: string }>,
): FastifyReply {
  return reply.code(422).send({
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: issues.map((issue) => ({ path: issue.path, message: issue.message })),
    },
  });
}
