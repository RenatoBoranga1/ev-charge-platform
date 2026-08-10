import { randomUUID } from 'node:crypto';

import { environment } from '../src/config/environment';
import {
  ChargePointOwnershipCorruptError,
  ChargePointOwnershipService,
} from '../src/distributed/charge-point-ownership.service';
import { InstanceRegistry } from '../src/distributed/instance-registry.service';
import { RedisService } from '../src/redis/redis.service';
import type { RuntimeStateService } from '../src/runtime/runtime-state.service';

const describeRedis = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeRedis('distributed registries with Redis', () => {
  const redis = new RedisService();
  const suffix = randomUUID();
  const identities = [
    `SOLIS-CONCURRENT-${suffix}`,
    `SOLIS-REPLACE-${suffix}`,
    `SOLIS-EXPIRE-${suffix}`,
    `SOLIS-CORRUPT-${suffix}`,
  ];
  const original = {
    instanceId: environment.instanceId,
    instanceRegistryHeartbeatMs: environment.instanceRegistryHeartbeatMs,
    instanceRegistryTtlMs: environment.instanceRegistryTtlMs,
    ocppOwnershipLeaseMs: environment.ocppOwnershipLeaseMs,
    otelServiceName: environment.otelServiceName,
  };

  beforeAll(async () => {
    await redis.onModuleInit();
  });

  afterAll(async () => {
    await redis.client.del(
      ...identities.flatMap((identity) => [
        `solis:ocpp:owner:${identity}`,
        `solis:ocpp:fence:${identity}`,
      ]),
      `solis:instances:solis-registry-${suffix}:registry-a`,
    );
    Object.assign(environment, original);
    await redis.onModuleDestroy();
  });

  function service(instanceId: string): ChargePointOwnershipService {
    environment.instanceId = instanceId;
    return new ChargePointOwnershipService(redis);
  }

  function input(identity: string, connectionId = randomUUID()) {
    return {
      chargePointId: randomUUID(),
      chargePointIdentity: identity,
      connectionId,
    };
  }

  it('allows one winner for concurrent reject-policy acquisition', async () => {
    environment.ocppOwnershipLeaseMs = 1_000;
    const ownerA = service('instance-a');
    const ownerB = service('instance-b');
    const shared = input(identities[0]!);

    const results = await Promise.all([
      ownerA.acquire(shared, 'reject'),
      ownerB.acquire({ ...shared, connectionId: randomUUID() }, 'reject'),
    ]);

    expect(results.map(({ outcome }) => outcome).sort()).toEqual([
      'ACQUIRED',
      'REJECTED',
    ]);
  });

  it('replaces ownership atomically and rejects stale renew or release', async () => {
    environment.ocppOwnershipLeaseMs = 1_000;
    const ownerA = service('instance-a');
    const ownerB = service('instance-b');
    const first = await ownerA.acquire(input(identities[1]!), 'reject');
    const rejected = await ownerB.acquire(input(identities[1]!), 'reject');
    const replaced = await ownerB.acquire(input(identities[1]!), 'replace');

    expect(rejected).toMatchObject({
      outcome: 'REJECTED',
      ownership: { instanceId: 'instance-a' },
    });
    expect(replaced).toMatchObject({
      outcome: 'REPLACED',
      ownership: { instanceId: 'instance-b' },
      previous: { instanceId: 'instance-a' },
    });    expect(BigInt(replaced.ownership.fencingToken)).toBeGreaterThan(
      BigInt(first.ownership.fencingToken),
    );
    await expect(ownerA.renew(first.ownership)).resolves.toBeNull();
    await expect(ownerA.release(first.ownership)).resolves.toBe(false);
    const renewed = await ownerB.renew(replaced.ownership);
    expect(renewed).toMatchObject({ instanceId: 'instance-b' });
    if (!renewed) throw new Error('Expected ownership renewal to succeed.');
    await expect(ownerB.release(renewed)).resolves.toBe(true);
    await expect(ownerB.get(identities[1]!)).resolves.toBeNull();
  });

  it('recovers ownership automatically after lease expiry', async () => {
    environment.ocppOwnershipLeaseMs = 80;
    const ownerA = service('instance-a');
    const ownerB = service('instance-b');
    await ownerA.acquire(input(identities[2]!), 'reject');
    await new Promise<void>((resolve) => setTimeout(resolve, 120));

    await expect(
      ownerB.acquire(input(identities[2]!), 'reject'),
    ).resolves.toMatchObject({ outcome: 'ACQUIRED' });
  });

  it('fails closed when an ownership record is corrupt', async () => {
    await redis.client.set(
      `solis:ocpp:owner:${identities[3]}`,
      'not-json',
      'PX',
      1_000,
    );
    const owner = service('instance-a');

    await expect(owner.get(identities[3]!)).rejects.toThrow(
      ChargePointOwnershipCorruptError,
    );
    await expect(
      owner.acquire(input(identities[3]!), 'replace'),
    ).rejects.toThrow(ChargePointOwnershipCorruptError);
  });

  it('registers an instance and lets its heartbeat expire by TTL', async () => {
    Object.assign(environment, {
      instanceId: 'registry-a',
      instanceRegistryHeartbeatMs: 40,
      instanceRegistryTtlMs: 80,
      otelServiceName: `solis-registry-${suffix}`,
    });
    const registry = new InstanceRegistry(
      redis,
      {
        setComponentReady: jest.fn(),
        snapshot: jest.fn().mockReturnValue({ inFlight: 0, phase: 'ready' }),
      } as unknown as RuntimeStateService,
    );

    await registry.onModuleInit();
    await expect(registry.get('registry-a')).resolves.toMatchObject({
      instanceId: 'registry-a',
      status: 'STARTING',
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 120));
    await expect(registry.get('registry-a')).resolves.toBeNull();
  });
});
