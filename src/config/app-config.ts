export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  authDevTokensEnabled: boolean;
  slotLocksEnabled: boolean;
  slotLockTtlMs: number;
  noShowJobEnabled: boolean;
  runMigrations: boolean;
  logLevel: string;
  /** Rate limiting (DEC-015). Counted per authenticated user, or per IP for anonymous calls. */
  rateLimitEnabled: boolean;
  rateLimitTtlMs: number;
  rateLimitMax: number;
  bookingRateLimitMax: number;
  /** PostgreSQL timeouts (DEC-015). */
  dbStatementTimeoutMs: number;
  dbConnectionTimeoutMs: number;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (!value) throw new Error(`Missing required environment variable ${key}`);
  return value;
}

const bool = (value: string | undefined, fallback: boolean) =>
  value === undefined ? fallback : ['1', 'true', 'yes'].includes(value.toLowerCase());

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: Number(env.PORT ?? 3000),
    databaseUrl: required(env, 'DATABASE_URL'),
    redisUrl: required(env, 'REDIS_URL'),
    jwtSecret: required(env, 'JWT_SECRET'),
    jwtExpiresIn: env.JWT_EXPIRES_IN ?? '12h',
    authDevTokensEnabled: bool(env.AUTH_DEV_TOKENS_ENABLED, false),
    slotLocksEnabled: bool(env.SLOT_LOCKS_ENABLED, true),
    slotLockTtlMs: Number(env.SLOT_LOCK_TTL_MS ?? 10_000),
    noShowJobEnabled: bool(env.NO_SHOW_JOB_ENABLED, true),
    runMigrations: bool(env.RUN_MIGRATIONS, true),
    logLevel: env.LOG_LEVEL ?? 'info',
    rateLimitEnabled: bool(env.RATE_LIMIT_ENABLED, true),
    rateLimitTtlMs: Number(env.RATE_LIMIT_TTL_MS ?? 60_000),
    rateLimitMax: Number(env.RATE_LIMIT_MAX ?? 300),
    bookingRateLimitMax: Number(env.BOOKING_RATE_LIMIT_MAX ?? 20),
    dbStatementTimeoutMs: Number(env.DB_STATEMENT_TIMEOUT_MS ?? 5_000),
    dbConnectionTimeoutMs: Number(env.DB_CONNECTION_TIMEOUT_MS ?? 3_000),
  };
}
