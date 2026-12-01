import Redis from 'ioredis';
import { computeInterval } from '../src/appointments/domain/scheduling';
import { MetricsService } from '../src/infrastructure/metrics/metrics.service';
import { SlotLockService, slotLockKeys } from '../src/infrastructure/redis/slot-lock.service';
import { testConfig } from './support/test-app';

describe('SlotLockService (DEC-007) against real Redis', () => {
  let redis: Redis;
  let metrics: MetricsService;
  let locks: SlotLockService;
  const interval = computeInterval(new Date('2026-12-01T09:00:00Z'), 90);

  beforeAll(() => {
    redis = new Redis(process.env.TEST_REDIS_URL!);
  });
  afterAll(() => redis.quit());

  beforeEach(async () => {
    await redis.flushall();
    metrics = new MetricsService();
    locks = new SlotLockService(redis, testConfig({ slotLockTtlMs: 5_000 }), metrics);
  });

  it('uses one key per 30-minute slot, keyed by absolute instant with a per-resource hash tag', () => {
    const start = Math.floor(interval.start.getTime() / 60_000);
    expect(slotLockKeys('technician', 't1', interval)).toEqual([
      `lock:{technician:t1}:${start}`,
      `lock:{technician:t1}:${start + 30}`,
      `lock:{technician:t1}:${start + 60}`,
    ]);
  });

  it('grants a lease and blocks any overlapping request until released', async () => {
    const lease = await locks.acquire('technician', 't1', interval);
    expect(lease).not.toBeNull();
    expect(lease!.degraded).toBe(false);

    const overlapping = computeInterval(new Date('2026-12-01T10:00:00Z'), 60);
    expect(await locks.acquire('technician', 't1', overlapping)).toBeNull();

    await locks.release(lease);
    expect(await locks.acquire('technician', 't1', overlapping)).not.toBeNull();
  });

  it('is all-or-nothing: a partially overlapping request does not leave keys behind', async () => {
    const held = await locks.acquire('technician', 't1', computeInterval(new Date('2026-12-01T10:00:00Z'), 30));
    expect(held).not.toBeNull();
    expect(await locks.acquire('technician', 't1', interval)).toBeNull();
    const leftovers = await redis.keys('lock:*');
    expect(leftovers).toEqual(held!.keys);
  });

  it('does not block adjacent intervals or other resources', async () => {
    await locks.acquire('technician', 't1', interval);
    expect(await locks.acquire('technician', 't1', computeInterval(new Date('2026-12-01T10:30:00Z'), 30))).not.toBeNull();
    expect(await locks.acquire('technician', 't2', interval)).not.toBeNull();
    expect(await locks.acquire('bay', 't1', interval)).not.toBeNull();
  });

  it('releases only locks owned by the caller (compare-and-delete)', async () => {
    const lease = await locks.acquire('technician', 't1', interval);
    await redis.set(lease!.keys[0], 'someone-else');
    await locks.release(lease);
    expect(await redis.get(lease!.keys[0])).toBe('someone-else');
    expect(await redis.exists(lease!.keys[1])).toBe(0);
  });

  it('sets a TTL as a crash safety net', async () => {
    const lease = await locks.acquire('technician', 't1', interval);
    const ttl = await redis.pttl(lease!.keys[0]);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(5_000);
  });

  it('fails open with a degraded lease when Redis is unreachable', async () => {
    const dead = new Redis('redis://127.0.0.1:1', { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 0 });
    dead.on('error', () => undefined);
    const failOpen = new SlotLockService(dead, testConfig(), metrics);
    const lease = await failOpen.acquire('technician', 't1', interval);
    expect(lease).toMatchObject({ degraded: true });
    await expect(failOpen.release(lease)).resolves.toBeUndefined();
    expect((await metrics.registry.getSingleMetricAsString('slot_lock_errors_total'))).toMatch(/slot_lock_errors_total 1/);
    dead.disconnect();
  });
});
