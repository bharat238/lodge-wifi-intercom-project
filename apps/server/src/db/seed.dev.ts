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

export function assertDevelopmentSeedAllowed(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Development room seeds are disabled in production');
  }
}

/** Seed initial lodge rooms idempotently without creating any guest or booking rows. */
export async function seedRooms(
  db: AppDatabase,
  roomNumbers: readonly string[] = DEFAULT_SEED_ROOMS,
): Promise<number> {
  assertDevelopmentSeedAllowed();

  if (roomNumbers.length === 0) {
    return 0;
  }

  const inserted = await db
    .insert(rooms)
    .values(roomNumbers.map((roomNumber) => ({ roomNumber, isActive: true })))
    .onConflictDoNothing({ target: rooms.roomNumber })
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
