import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, '../../../../.env');

/** Load DATABASE_URL from process.env or the repository root .env file. */
export function getDatabaseUrl(): string {
  if (!process.env.DATABASE_URL && existsSync(rootEnvPath)) {
    process.loadEnvFile(rootEnvPath);
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  return databaseUrl;
}
