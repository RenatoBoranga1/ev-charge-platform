import { createHash, randomUUID } from 'node:crypto';

import { DistributedRateLimiterService } from '../src/distributed/distributed-rate-limiter.service';
import { RedisService } from '../src/redis/redis.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('distributed rate limiter across instances', () => {
  const redis = new RedisService();

  beforeAll(() => redis.onModuleInit());
  afterAll(() => redis.onModuleDestroy());

  it('atomically shares a limit between backend instances', async () => {
    const firstInstance = new DistributedRateLimiterService(redis);
    const secondInstance = new DistributedRateLimiterService(redis);
    const identifier = randomUUID();
    const scope = 'multi_instance_test';
    const key = `solis:rate-limit:v1:${scope}:${createHash('sha256').update(identifier).digest('hex')}`;
    try {
      const decisions = await Promise.all([
        firstInstance.consume({ key: identifier, limit: 2, scope, ttlMs: 5_000 }),
        secondInstance.consume({ key: identifier, limit: 2, scope, ttlMs: 5_000 }),
        firstInstance.consume({ key: identifier, limit: 2, scope, ttlMs: 5_000 }),
      ]);
      expect(decisions.filter(({ isBlocked }) => !isBlocked)).toHaveLength(2);
      expect(decisions.filter(({ isBlocked }) => isBlocked)).toHaveLength(1);
      expect(decisions.map(({ totalHits }) => totalHits).sort()).toEqual([1, 2, 3]);
    } finally {
      await redis.client.del(key);
    }
  });
});
