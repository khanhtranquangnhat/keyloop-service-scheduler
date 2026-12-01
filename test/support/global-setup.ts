import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { Pool } from 'pg';
import { runMigrations } from '../../src/infrastructure/database/migrator';

/** Starts real PostgreSQL and Redis once for the whole integration run. */
export default async function globalSetup(): Promise<void> {
  const [pg, redis] = await Promise.all([
    new PostgreSqlContainer('postgres:16-alpine').start(),
    new RedisContainer('redis:7-alpine').start(),
  ]);

  process.env.TEST_DATABASE_URL = pg.getConnectionUri();
  process.env.TEST_REDIS_URL = redis.getConnectionUrl();

  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await runMigrations(pool);
  await pool.end();

  (globalThis as Record<string, unknown>).__CONTAINERS__ = [pg, redis];
}
