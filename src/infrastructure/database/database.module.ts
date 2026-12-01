import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { APP_CONFIG, AppConfig } from '../../config/app-config';

export const PG_POOL = Symbol('PG_POOL');

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [APP_CONFIG],
      // Timeouts (DEC-015): fail fast under overload instead of queueing requests without bound.
      useFactory: (config: AppConfig) =>
        new Pool({
          connectionString: config.databaseUrl,
          max: 20,
          connectionTimeoutMillis: config.dbConnectionTimeoutMs,
          statement_timeout: config.dbStatementTimeoutMs,
          idle_in_transaction_session_timeout: config.dbStatementTimeoutMs * 2,
        }),
    },
  ],
  exports: [PG_POOL],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

/** PostgreSQL error raised by `pg`, narrowed to the fields we map. */
export interface PgError {
  code?: string;
  constraint?: string;
}

export const PG_EXCLUSION_VIOLATION = '23P01';
