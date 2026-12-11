import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabaseClient, type AppDatabase } from './client.js';
import { rooms } from './schema.js';

export const DEFAULT_SEED_ROOMS = [
  '101',
  '102',
  '103',
  '104',
  '105',
  '201',
  '202',
  '203',
  '204',
  '205',
] as const;

/** Seed initial lodge rooms idempotently without creating any guest or booking rows. */
export async function seedRooms(
  db: AppDatabase,
  roomNumbers: readonly string[] = DEFAULT_SEED_ROOMS,
): Promise<number> {
  if (roomNumbers.length === 0) {
    return 0;
  }

  const inserted = await db
    .insert(rooms)
    .values(roomNumbers.map((number) => ({ number, active: true })))
    .onConflictDoNothing({ target: rooms.number })
    .returning({ id: rooms.id });

  return inserted.length;
}

async function main(): Promise<void> {
  const client = createDatabaseClient();
  try {
    const insertedCount = await seedRooms(client.db);
    console.log(`Seeded ${insertedCount} new room(s).`);
  } finally {
    await client.close();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error: unknown) => {
    console.error('Room seed failed:', error);
    process.exit(1);
  });
}
