import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import { REDIS_CLIENT, SlotLockService } from './slot-lock.service';

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [APP_CONFIG],
      useFactory: async (config: AppConfig) => {
        // No offline queue: when Redis is down, commands fail fast and locking degrades to fail-open.
        const client = new Redis(config.redisUrl, {
          lazyConnect: true,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: 2_000,
        });
        client.on('error', () => undefined); // surfaced per command and counted in metrics
        try {
          await client.connect();
        } catch (err) {
          new Logger('RedisModule').warn(`Redis not reachable at startup (${(err as Error).message}); fail-open`);
        }
        return client;
      },
    },
    SlotLockService,
  ],
  exports: [REDIS_CLIENT, SlotLockService],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    this.redis.disconnect();
  }
}
