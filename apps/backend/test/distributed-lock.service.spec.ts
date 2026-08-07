import {
  DistributedLockLostError,
  DistributedLockService,
  DistributedLockUnavailableError,
} from '../src/distributed/distributed-lock.service';
import type { RedisService } from '../src/redis/redis.service';

describe('DistributedLockService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('acquires with a fencing token, verifies ownership and releases safely', async () => {
    const evaluate = jest
      .fn()
      .mockResolvedValueOnce([1, '7', 'instance:operation:7'])
      .mockResolvedValueOnce(1);
    const get = jest.fn().mockResolvedValue('instance:operation:7');
    const service = new DistributedLockService({
      client: { eval: evaluate, get },
    } as unknown as RedisService);

    await expect(
      service.runExclusive(
        'payment:reconciliation:global',
        async (lease) => {
          await lease.assertOwned();
          return { owner: lease.owner, token: lease.fencingToken };
        },
        { heartbeatMs: 300, metricName: 'payment_reconciliation', ttlMs: 1_000 },
      ),
    ).resolves.toMatchObject({
      acquired: true,
      fencingToken: '7',
      value: { token: '7' },
    });
    expect(get).toHaveBeenCalledWith('solis:locks:v1:payment:reconciliation:global');
    expect(evaluate).toHaveBeenCalledTimes(2);
  });

  it('does not execute when another instance owns the lock', async () => {
    const operation = jest.fn();
    const service = new DistributedLockService({
      client: { eval: jest.fn().mockResolvedValue([0, '', '']) },
    } as unknown as RedisService);

    await expect(
      service.runExclusive('reports:export', operation, {
        metricName: 'report_export',
        ttlMs: 3_000,
      }),
    ).resolves.toEqual({ acquired: false });
    expect(operation).not.toHaveBeenCalled();
  });

  it('renews a running lease before it expires', async () => {
    jest.useFakeTimers();
    const evaluate = jest
      .fn()
      .mockResolvedValueOnce([1, '8', 'instance:operation:8'])
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);
    let finish!: () => void;
    const service = new DistributedLockService({
      client: { eval: evaluate },
    } as unknown as RedisService);
    const running = service.runExclusive(
      'outbox:cleanup',
      () => new Promise<void>((resolve) => (finish = resolve)),
      { heartbeatMs: 300, metricName: 'outbox_cleanup', ttlMs: 1_000 },
    );
    await Promise.resolve();

    await jest.advanceTimersByTimeAsync(301);
    finish();
    await expect(running).resolves.toMatchObject({ acquired: true, fencingToken: '8' });
    expect(evaluate).toHaveBeenCalledTimes(3);
  });

  it('fails the operation when heartbeat renewal loses ownership', async () => {
    jest.useFakeTimers();
    const evaluate = jest
      .fn()
      .mockResolvedValueOnce([1, '9', 'instance:operation:9'])
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0);
    let finish!: () => void;
    const service = new DistributedLockService({
      client: { eval: evaluate },
    } as unknown as RedisService);
    const running = service.runExclusive(
      'retention:purge',
      () => new Promise<void>((resolve) => (finish = resolve)),
      { heartbeatMs: 300, metricName: 'retention', ttlMs: 1_000 },
    );
    await Promise.resolve();

    await jest.advanceTimersByTimeAsync(301);
    finish();
    await expect(running).rejects.toThrow(DistributedLockLostError);
  });

  it('fails closed when ownership changed or Redis is unavailable', async () => {
    const lost = new DistributedLockService({
      client: {
        eval: jest
          .fn()
          .mockResolvedValueOnce([1, '10', 'instance:operation:10'])
          .mockResolvedValueOnce(0),
        get: jest.fn().mockResolvedValue('different-owner'),
      },
    } as unknown as RedisService);
    await expect(
      lost.runExclusive(
        'payments:settlement',
        async (lease) => lease.assertOwned(),
        { metricName: 'payment_settlement', ttlMs: 3_000 },
      ),
    ).rejects.toThrow(DistributedLockLostError);

    const unavailable = new DistributedLockService({
      client: { eval: jest.fn().mockRejectedValue(new Error('redis secret')) },
    } as unknown as RedisService);
    await expect(
      unavailable.runExclusive('payments:settlement', () => Promise.resolve(undefined), {
        metricName: 'payment_settlement',
        ttlMs: 3_000,
      }),
    ).rejects.toThrow(DistributedLockUnavailableError);
  });

  it('validates lock configuration and rejects new work during shutdown', async () => {
    const evaluate = jest.fn();
    const service = new DistributedLockService({
      client: { eval: evaluate },
    } as unknown as RedisService);
    await expect(
      service.runExclusive('invalid/name', () => Promise.resolve(undefined), {
        metricName: 'invalid',
        ttlMs: 3_000,
      }),
    ).rejects.toThrow('Lock name is invalid');
    await expect(
      service.runExclusive('valid', () => Promise.resolve(undefined), {
        heartbeatMs: 600,
        metricName: 'valid',
        ttlMs: 1_000,
      }),
    ).rejects.toThrow('Distributed lock heartbeat');

    await service.onModuleDestroy();
    await expect(
      service.runExclusive('valid', () => Promise.resolve(undefined), {
        metricName: 'valid',
        ttlMs: 3_000,
      }),
    ).resolves.toEqual({ acquired: false });
    expect(evaluate).not.toHaveBeenCalled();
  });
});
