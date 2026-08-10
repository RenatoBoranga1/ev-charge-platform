import { environment } from '../src/config/environment';
import {
  ChargePointOwnershipCorruptError,
  ChargePointOwnershipService,
  ChargePointOwnershipUnavailableError,
  type ChargePointOwnership,
} from '../src/distributed/charge-point-ownership.service';
import {
  InstanceRegistry,
  type ServiceInstance,
} from '../src/distributed/instance-registry.service';
import type { RedisService } from '../src/redis/redis.service';
import type { RuntimeStateService } from '../src/runtime/runtime-state.service';

function ownership(overrides: Partial<ChargePointOwnership> = {}): ChargePointOwnership {
  return {
    chargePointId: '11111111-1111-4111-8111-111111111111',
    chargePointIdentity: 'SOLIS-CP-001',
    connectedAt: '2026-08-05T12:00:00.000Z',
    connectionId: '22222222-2222-4222-8222-222222222222',
    fencingToken: '7',
    instanceId: 'instance-a',
    lastSeenAt: '2026-08-05T12:00:00.000Z',
    leaseExpiresAt: '2026-08-05T12:00:30.000Z',
    protocol: 'OCPP16',
    status: 'CONNECTED',
    ...overrides,
  };
}

describe('distributed registries', () => {
  const original = {
    appVersion: environment.appVersion,
    instanceId: environment.instanceId,
    instanceRegistryHeartbeatMs: environment.instanceRegistryHeartbeatMs,
    instanceRegistryTtlMs: environment.instanceRegistryTtlMs,
    metricsEnabled: environment.metricsEnabled,
    ocppOwnershipLeaseMs: environment.ocppOwnershipLeaseMs,
    otelServiceName: environment.otelServiceName,
  };

  afterEach(() => {
    Object.assign(environment, original);
    jest.useRealTimers();
  });

  it('registers instance lifecycle with TTL and draining state', async () => {
    jest.useFakeTimers();
    Object.assign(environment, {
      appVersion: '1.2.3',
      instanceId: 'instance-a',
      instanceRegistryHeartbeatMs: 100,
      instanceRegistryTtlMs: 300,
      otelServiceName: 'solis-backend',
    });
    const set = jest.fn().mockResolvedValue('OK');
    const setComponentReady = jest.fn();
    const runtime = {
      setComponentReady,
      snapshot: jest.fn().mockReturnValue({ inFlight: 0, phase: 'ready' }),
    } as unknown as RuntimeStateService;
    const registry = new InstanceRegistry(
      { client: { set } } as unknown as RedisService,
      runtime,
    );

    await registry.onModuleInit();
    await registry.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(101);
    await registry.beforeApplicationShutdown();

    const setCalls = set.mock.calls as unknown as Array<
      [string, string, string, number]
    >;
    const records = setCalls.map(
      ([, serialized]) => JSON.parse(serialized) as ServiceInstance,
    );
    expect(records.map(({ status }) => status)).toEqual([
      'STARTING',
      'READY',
      'READY',
      'DRAINING',
    ]);
    expect(records[0]).toMatchObject({
      instanceId: 'instance-a',
      service: 'solis-backend',
      version: '1.2.3',
    });
    expect(set).toHaveBeenCalledWith(
      'solis:instances:solis-backend:instance-a',
      expect.any(String),
      'PX',
      300,
    );
    expect(setComponentReady).toHaveBeenLastCalledWith('instance-registry', false);
    expect(registry.currentStatus()).toBe('DRAINING');
  });

  it('marks the registry unhealthy without leaking Redis failures', async () => {
    environment.instanceId = 'instance-a';
    const setComponentReady = jest.fn();
    const registry = new InstanceRegistry(
      {
        client: {
          set: jest.fn().mockRejectedValue(new Error('redis password must stay private')),
        },
      } as unknown as RedisService,
      {
        setComponentReady,
        snapshot: jest.fn(),
      } as unknown as RuntimeStateService,
    );

    await expect(registry.onModuleInit()).resolves.toBeUndefined();

    expect(registry.currentStatus()).toBe('UNHEALTHY');
    expect(setComponentReady).toHaveBeenCalledWith('instance-registry', false);
  });

  it('reads, lists and filters invalid instance records', async () => {
    Object.assign(environment, {
      instanceId: 'instance-a',
      otelServiceName: 'solis-backend',
    });
    const valid: ServiceInstance = {
      draining: false,
      instanceId: 'instance-b',
      lastHeartbeatAt: '2026-08-05T12:00:00.000Z',
      service: 'solis-backend',
      startedAt: '2026-08-05T11:00:00.000Z',
      status: 'READY',
      version: '1.0.0',
    };
    const client = {
      get: jest.fn().mockResolvedValue(JSON.stringify(valid)),
      mget: jest.fn().mockResolvedValue([JSON.stringify(valid), 'invalid']),
      scan: jest.fn().mockResolvedValue([
        '0',
        [
          'solis:instances:solis-backend:instance-b',
          'solis:instances:solis-backend:invalid',
        ],
      ]),
    };
    const registry = new InstanceRegistry(
      { client } as unknown as RedisService,
      { setComponentReady: jest.fn() } as unknown as RuntimeStateService,
    );

    await expect(registry.get('instance-b')).resolves.toEqual(valid);
    await expect(registry.list()).resolves.toEqual([valid]);
    expect(registry.isRoutable(valid)).toBe(true);
    expect(registry.isRoutable({ ...valid, draining: true })).toBe(false);
    expect(registry.isRoutable(null)).toBe(false);
  });

  it.each([
    [1, 'ACQUIRED'],
    [2, 'REPLACED'],
    [3, 'RENEWED'],
  ] as const)('maps ownership acquisition code %i to %s', async (code, outcome) => {
    environment.instanceId = 'instance-a';
    const previous = JSON.stringify(ownership({ instanceId: 'instance-b' }));
    const stored = JSON.stringify(ownership());
    const evaluate = jest.fn().mockResolvedValue([code, previous, stored]);
    const service = new ChargePointOwnershipService({
      client: { eval: evaluate },
    } as unknown as RedisService);

    await expect(
      service.acquire(
        {
          chargePointId: ownership().chargePointId,
          chargePointIdentity: ownership().chargePointIdentity,
          connectionId: ownership().connectionId,
        },
        'replace',
        new Date('2026-08-05T12:00:00.000Z'),
      ),
    ).resolves.toMatchObject({ outcome });
  });

  it('rejects a competing owner and returns the current record', async () => {
    environment.instanceId = 'instance-b';
    const current = ownership({ instanceId: 'instance-a' });
    const service = new ChargePointOwnershipService({
      client: { eval: jest.fn().mockResolvedValue([0, JSON.stringify(current), '']) },
    } as unknown as RedisService);

    await expect(
      service.acquire(
        {
          chargePointId: current.chargePointId,
          chargePointIdentity: current.chargePointIdentity,
          connectionId: '33333333-3333-4333-8333-333333333333',
        },
        'reject',
      ),
    ).resolves.toEqual({
      outcome: 'REJECTED',
      ownership: current,
      previous: undefined,
    });
  });

  it('renews and releases only an ownership still held by this connection', async () => {
    const evaluate = jest
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1);
    const service = new ChargePointOwnershipService({
      client: { eval: evaluate },
    } as unknown as RedisService);
    const current = ownership();

    await expect(
      service.renew(current, new Date('2026-08-05T12:00:10.000Z')),
    ).resolves.toMatchObject({
      lastSeenAt: '2026-08-05T12:00:10.000Z',
    });
    await expect(service.renew(current)).resolves.toBeNull();
    await expect(service.release(current)).resolves.toBe(true);
  });

  it('fails closed for corrupt records and wraps Redis outages', async () => {
    const corrupt = new ChargePointOwnershipService({
      client: {
        eval: jest.fn().mockResolvedValue([-1, 'invalid']),
        get: jest.fn().mockResolvedValue('invalid'),
      },
    } as unknown as RedisService);
    await expect(
      corrupt.acquire(
        {
          chargePointId: ownership().chargePointId,
          chargePointIdentity: ownership().chargePointIdentity,
          connectionId: ownership().connectionId,
        },
        'reject',
      ),
    ).rejects.toThrow(ChargePointOwnershipCorruptError);
    await expect(corrupt.get(ownership().chargePointIdentity)).rejects.toThrow(
      ChargePointOwnershipCorruptError,
    );

    const unavailable = new ChargePointOwnershipService({
      client: {
        eval: jest.fn().mockRejectedValue(new Error('offline')),
      },
    } as unknown as RedisService);
    await expect(unavailable.release(ownership())).rejects.toThrow(
      ChargePointOwnershipUnavailableError,
    );
  });
});
