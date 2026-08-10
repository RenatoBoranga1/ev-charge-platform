import {
  DistributedRateLimiterService,
  DistributedRateLimiterUnavailableError,
} from '../src/distributed/distributed-rate-limiter.service';
import type { RedisService } from '../src/redis/redis.service';
import {
  distributedRateLimitTracker,
  httpRateLimitFor,
  normalizedClientIp,
  RedisThrottlerStorage,
} from '../src/security/distributed-throttler';

describe('distributed rate limiting', () => {
  it('uses an opaque shared key and maps allowed and blocked decisions', async () => {
    const evaluate = jest
      .fn()
      .mockResolvedValueOnce([1, 59_500, 0, 0])
      .mockResolvedValueOnce([6, 58_000, 1, 30_500]);
    const service = new DistributedRateLimiterService({
      client: { eval: evaluate },
    } as unknown as RedisService);

    await expect(
      service.consume({ key: 'tenant:user:ip', limit: 5, scope: 'http_default', ttlMs: 60_000 }),
    ).resolves.toEqual({
      isBlocked: false,
      timeToBlockExpire: 0,
      timeToExpire: 60,
      totalHits: 1,
    });
    await expect(
      service.consume({
        blockDurationMs: 45_000,
        key: 'tenant:user:ip',
        limit: 5,
        scope: 'http_default',
        ttlMs: 60_000,
      }),
    ).resolves.toEqual({
      isBlocked: true,
      timeToBlockExpire: 31,
      timeToExpire: 58,
      totalHits: 6,
    });
    const redisKey = String((evaluate.mock.calls as unknown[][])[0]?.[2]);
    expect(redisKey).toMatch(/^solis:rate-limit:v1:http_default:[a-f0-9]{64}$/);
    expect(redisKey).not.toContain('tenant:user:ip');
  });

  it('fails closed for corrupt responses and Redis outages', async () => {
    const corrupt = new DistributedRateLimiterService({
      client: { eval: jest.fn().mockResolvedValue(['1', 1, 0, 0]) },
    } as unknown as RedisService);
    await expect(
      corrupt.consume({ key: 'key', limit: 1, scope: 'login', ttlMs: 1_000 }),
    ).rejects.toThrow(DistributedRateLimiterUnavailableError);

    const unavailable = new DistributedRateLimiterService({
      client: { eval: jest.fn().mockRejectedValue(new Error('redis password')) },
    } as unknown as RedisService);
    await expect(
      unavailable.consume({ key: 'key', limit: 1, scope: 'login', ttlMs: 1_000 }),
    ).rejects.toThrow(DistributedRateLimiterUnavailableError);
  });

  it('validates bounded scopes, keys and numeric limits', async () => {
    const service = new DistributedRateLimiterService({
      client: { eval: jest.fn() },
    } as unknown as RedisService);
    await expect(
      service.consume({ key: '', limit: 1, scope: 'login', ttlMs: 1_000 }),
    ).rejects.toThrow('Rate limit key');
    await expect(
      service.consume({ key: 'key', limit: 0, scope: 'login', ttlMs: 1_000 }),
    ).rejects.toThrow('Rate limit must');
    await expect(
      service.consume({ key: 'key', limit: 1, scope: 'invalid/scope', ttlMs: 1_000 }),
    ).rejects.toThrow('Rate limit scope');
  });

  it('normalizes HTTP identity dimensions and adapts Nest throttler storage', async () => {
    expect(normalizedClientIp('::ffff:192.0.2.10')).toBe('192.0.2.10');
    expect(normalizedClientIp('not-an-ip')).toBe('unknown');
    expect(
      distributedRateLimitTracker({
        ip: '2001:db8::1',
        user: { sub: 'user-1', tenantId: 'tenant-1' },
      }),
    ).toBe('ip:2001:db8::1|tenant:tenant-1|user:user-1');
    expect(distributedRateLimitTracker({})).toBe(
      'ip:unknown|tenant:anonymous|user:anonymous',
    );

    const context = (controller: string, handler: string) =>
      ({
        getClass: () => ({ name: controller }),
        getHandler: () => ({ name: handler }),
      }) as never;
    expect(httpRateLimitFor(context('AuthController', 'login'))).toBe(5);
    expect(httpRateLimitFor(context('AuthController', 'refresh'))).toBe(10);
    expect(httpRateLimitFor(context('ChargingController', 'validateQr'))).toBe(30);
    expect(httpRateLimitFor(context('ChargingController', 'start'))).toBe(60);
    expect(httpRateLimitFor(context('PaymentIntentController', 'list'))).toBe(30);
    expect(httpRateLimitFor(context('AdminOperationsController', 'report'))).toBe(5);

    const consume = jest.fn().mockResolvedValue({
      isBlocked: false,
      timeToBlockExpire: 0,
      timeToExpire: 60,
      totalHits: 1,
    });
    const storage = new RedisThrottlerStorage({ consume } as never);
    await expect(storage.increment('hashed-key', 60_000, 5, 60_000, 'login')).resolves.toEqual(
      expect.objectContaining({ isBlocked: false, totalHits: 1 }),
    );
    expect(consume).toHaveBeenCalledWith({
      blockDurationMs: 60_000,
      key: 'hashed-key',
      limit: 5,
      scope: 'http_login',
      ttlMs: 60_000,
    });
  });
});
