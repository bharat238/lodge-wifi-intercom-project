import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { getDatabaseUrl } from './env.js';
import { schema } from './schema.js';

export type AppDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseClient {
  pool: Pool;
  db: AppDatabase;
  close: () => Promise<void>;
}

/** Create a PostgreSQL pool and Drizzle database client. */
export function createDatabaseClient(connectionString = getDatabaseUrl()): DatabaseClient {
  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema });

  return {
    pool,
    db,
    close: () => pool.end(),
  };
}
