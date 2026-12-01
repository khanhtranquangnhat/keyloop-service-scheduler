import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { Clock } from '../../src/common/clock';
import { AppConfig } from '../../src/config/app-config';
import { PG_POOL } from '../../src/infrastructure/database/database.module';
import { REDIS_CLIENT } from '../../src/infrastructure/redis/slot-lock.service';

export class FixedClock extends Clock {
  constructor(public current: Date) {
    super();
  }
  now(): Date {
    return new Date(this.current.getTime());
  }
  set(iso: string): void {
    this.current = new Date(iso);
  }
}

/** Monday 2026-11-30 08:00 UTC (08:00 Europe/London). */
export const DEFAULT_NOW = '2026-11-30T08:00:00Z';

export interface TestApp {
  app: INestApplication;
  http: () => ReturnType<typeof request>;
  pool: Pool;
  redis: Redis;
  clock: FixedClock;
  close: () => Promise<void>;
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    databaseUrl: process.env.TEST_DATABASE_URL!,
    redisUrl: process.env.TEST_REDIS_URL!,
    jwtSecret: 'test-secret',
    jwtExpiresIn: '1h',
    authDevTokensEnabled: true,
    slotLocksEnabled: true,
    slotLockTtlMs: 10_000,
    noShowJobEnabled: false,
    runMigrations: false,
    logLevel: process.env.TEST_LOG_LEVEL ?? 'silent',
    // High limits so functional and concurrency suites are never throttled; hardening tests override them.
    rateLimitEnabled: true,
    rateLimitTtlMs: 60_000,
    rateLimitMax: 1_000_000,
    bookingRateLimitMax: 1_000_000,
    dbStatementTimeoutMs: 10_000,
    dbConnectionTimeoutMs: 5_000,
    ...overrides,
  };
}

export async function createTestApp(overrides: Partial<AppConfig> = {}): Promise<TestApp> {
  const clock = new FixedClock(new Date(DEFAULT_NOW));
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(testConfig(overrides))] })
    .overrideProvider(Clock)
    .useValue(clock)
    .compile();

  const app = moduleRef.createNestApplication({ bufferLogs: true });
  configureApp(app);
  await app.init();

  const redis = app.get<Redis>(REDIS_CLIENT);
  await redis.flushall().catch(() => undefined);

  return {
    app,
    http: () => request(app.getHttpServer()),
    pool: app.get<Pool>(PG_POOL),
    redis,
    clock,
    close: () => app.close(),
  };
}
