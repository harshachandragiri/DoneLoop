import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { ROOT, type Config } from '../config.ts';
import * as schema from './schema.ts';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export const DB = Symbol('DB');
const migrationsFolder = fileURLToPath(new URL('../../migrations', import.meta.url));

/** Hosted Postgres when DATABASE_URL is set, otherwise Postgres embedded in this process. */
export async function openDb(config: Pick<Config, 'DATABASE_URL' | 'NODE_ENV'> & { DATA_DIR?: string }) {
  if (config.DATABASE_URL) {
    const { default: postgres } = await import('postgres');
    const { drizzle } = await import('drizzle-orm/postgres-js');
    const { migrate } = await import('drizzle-orm/postgres-js/migrator');
    const client = postgres(config.DATABASE_URL, { max: 10, onnotice: () => {} });
    const db = drizzle(client, { schema });
    await db.execute(sql`create extension if not exists vector`);
    await migrate(db, { migrationsFolder });
    return { db: db as unknown as Db, close: () => client.end() };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const { vector } = await import('@electric-sql/pglite-pgvector');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  const dataDir = config.DATA_DIR ?? (config.NODE_ENV === 'test' ? 'memory://' : `${ROOT}.data/pg`);
  if (!dataDir.includes('://')) mkdirSync(dataDir, { recursive: true });
  const client = await PGlite.create({ dataDir, extensions: { vector } });
  const db = drizzle(client, { schema });
  await db.execute(sql`create extension if not exists vector`);
  await migrate(db, { migrationsFolder });
  return { db: db as unknown as Db, close: () => client.close() };
}
