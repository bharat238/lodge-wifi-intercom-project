import { buildApp } from './app.js';

const DEFAULT_PORT = 3000;

async function start(): Promise<void> {
  const app = buildApp();
  const parsedPort = Number(process.env.PORT ?? DEFAULT_PORT);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : DEFAULT_PORT;
  const host = process.env.HOST ?? '0.0.0.0';

  try {
    await app.listen({ port, host });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

void start();
