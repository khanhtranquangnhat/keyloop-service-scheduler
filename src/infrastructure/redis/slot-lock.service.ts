import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { Interval, slotStartsOf } from '../../appointments/domain/scheduling';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import { MetricsService } from '../metrics/metrics.service';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

export type LockedResource = 'technician' | 'bay';

export interface SlotLease {
  readonly keys: string[];
  readonly token: string;
  /** True when the lease was granted without Redis (disabled or fail-open). */
  readonly degraded: boolean;
}

/** Sets every key or none. Returns 1 when acquired. */
const ACQUIRE_ALL_SCRIPT = `
for i, key in ipairs(KEYS) do
  if redis.call('EXISTS', key) == 1 then return 0 end
end
for i, key in ipairs(KEYS) do
  redis.call('SET', key, ARGV[1], 'PX', ARGV[2])
end
return 1`;

/** Deletes only keys still owned by the token. */
const RELEASE_OWNED_SCRIPT = `
local n = 0
for i, key in ipairs(KEYS) do
  if redis.call('GET', key) == ARGV[1] then n = n + redis.call('DEL', key) end
end
return n`;

/**
 * Lock keys per 30-minute slot, keyed by absolute slot start (epoch minutes) so they do not depend on
 * shift or opening-hour configuration. The hash tag keeps all keys of one resource in one cluster slot.
 */
export function slotLockKeys(resource: LockedResource, resourceId: string, interval: Interval): string[] {
  return slotStartsOf(interval).map((s) => `lock:{${resource}:${resourceId}}:${Math.floor(s.getTime() / 60_000)}`);
}

/**
 * Redis pre-filter in front of PostgreSQL (DEC-007). It never guarantees correctness by itself.
 * Fail-open: when Redis errors, a degraded lease is returned and PostgreSQL constraints decide.
 */
@Injectable()
export class SlotLockService {
  private readonly logger = new Logger(SlotLockService.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly metrics: MetricsService,
  ) {}

  /** Returns a lease, or null when another request currently holds any of the slots. */
  async acquire(resource: LockedResource, resourceId: string, interval: Interval): Promise<SlotLease | null> {
    const keys = slotLockKeys(resource, resourceId, interval);
    const token = randomUUID();
    if (!this.config.slotLocksEnabled) return { keys, token, degraded: true };

    try {
      const acquired = await this.redis.eval(ACQUIRE_ALL_SCRIPT, keys.length, ...keys, token, this.config.slotLockTtlMs);
      if (acquired === 1) return { keys, token, degraded: false };
      this.metrics.slotLockContention.inc({ resource });
      return null;
    } catch (err) {
      this.metrics.slotLockErrors.inc();
      this.logger.warn({ err: (err as Error).message, resource }, 'Slot lock unavailable, continuing fail-open');
      return { keys, token, degraded: true };
    }
  }

  async release(lease: SlotLease | null | undefined): Promise<void> {
    if (!lease || lease.degraded) return;
    try {
      await this.redis.eval(RELEASE_OWNED_SCRIPT, lease.keys.length, ...lease.keys, lease.token);
    } catch (err) {
      this.metrics.slotLockErrors.inc();
      this.logger.warn({ err: (err as Error).message }, 'Slot lock release failed; TTL will expire it');
    }
  }
}
