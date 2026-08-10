import { ServiceUnavailableException } from '@nestjs/common';

import { environment } from '../src/config/environment';
import type { PrismaService } from '../src/database/prisma.service';
import type {
  ChargePointOwnership,
  ChargePointOwnershipService,
} from '../src/distributed/charge-point-ownership.service';
import type { DistributedRateLimiterService } from '../src/distributed/distributed-rate-limiter.service';
import type { InstanceRegistry } from '../src/distributed/instance-registry.service';
import { DistributedOcppCommandRouter } from '../src/ocpp/distributed-ocpp-command-router.service';
import type { Ocpp16CentralSystemService } from '../src/ocpp/ocpp16-central-system.service';
import type { RedisService } from '../src/redis/redis.service';

interface TestCommand {
  chargePointId: string;
  chargePointIdentity: string;
  commandId: string;
  connectorId: string;
  connectionId: string;
  correlationId: string;
  expiresAt: string;
  fencingToken: string;
  idempotencyKey: string;
  kind: 'START_SESSION' | 'STOP_SESSION';
  requesterInstanceId: string;
  sessionId: string;
}

interface RouterInternals {
  processEntry(stream: string, entry: [string, string[]]): Promise<void>;
}

function ownership(instanceId = environment.instanceId): ChargePointOwnership {
  return {
    chargePointId: 'charge-point-1',
    chargePointIdentity: 'SOLIS-CP-1',
    connectedAt: new Date().toISOString(),
    connectionId: 'connection-1',
    fencingToken: '7',
    instanceId,
    lastSeenAt: new Date().toISOString(),
    leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    protocol: 'OCPP16',
    status: 'CONNECTED',
  };
}

function command(overrides: Partial<TestCommand> = {}): TestCommand {
  return {
    chargePointId: 'charge-point-1',
    chargePointIdentity: 'SOLIS-CP-1',
    commandId: 'command-1',
    connectorId: 'connector-1',
    connectionId: 'connection-1',
    correlationId: 'correlation-1',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    fencingToken: '7',
    idempotencyKey: 'START_SESSION:session-1',
    kind: 'START_SESSION',
    requesterInstanceId: 'requester-1',
    sessionId: 'session-1',
    ...overrides,
  };
}

describe('DistributedOcppCommandRouter', () => {
  const connectorFindUnique = jest.fn();
  const transactionFindUnique = jest.fn();
  const redisCall = jest.fn();
  const redisGet = jest.fn();
  const redisSet = jest.fn();
  const ownershipGet = jest.fn();
  const instanceGet = jest.fn();
  const isRoutable = jest.fn();
  const isConnected = jest.fn();
  const startSession = jest.fn();
  const stopSession = jest.fn();
  const duplicate = jest.fn();
  const consumeRateLimit = jest.fn().mockResolvedValue({ isBlocked: false });

  const prisma = {
    connector: { findUnique: connectorFindUnique },
    ocppTransaction: { findUnique: transactionFindUnique },
  } as unknown as PrismaService;
  const redis = {
    client: { call: redisCall, duplicate, get: redisGet, set: redisSet },
  } as unknown as RedisService;
  const ownershipRegistry = {
    get: ownershipGet,
  } as unknown as ChargePointOwnershipService;
  const instances = {
    get: instanceGet,
    isRoutable,
  } as unknown as InstanceRegistry;
  const rateLimiter = {
    consume: consumeRateLimit,
  } as unknown as DistributedRateLimiterService;
  const centralSystem = {
    isConnected,
    startSession,
    stopSession,
  } as unknown as Ocpp16CentralSystemService;

  function createRouter(): DistributedOcppCommandRouter {
    return new DistributedOcppCommandRouter(
      prisma,
      redis,
      ownershipRegistry,
      instances,
      centralSystem,
      rateLimiter,
    );
  }

  function lastStoredResult(): unknown {
    const calls: unknown = redisSet.mock.calls;
    if (!Array.isArray(calls)) throw new Error('Redis SET calls are invalid.');
    const lastCall: unknown = calls.at(-1);
    if (!Array.isArray(lastCall)) throw new Error('Redis SET was not called.');
    return JSON.parse(String(lastCall[1])) as unknown;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    connectorFindUnique.mockResolvedValue({
      evse: {
        chargePoint: { id: 'charge-point-1', ocppIdentity: 'SOLIS-CP-1' },
      },
    });
    transactionFindUnique.mockResolvedValue({
      chargePoint: { ocppIdentity: 'SOLIS-CP-1' },
      chargePointId: 'charge-point-1',
      connectorId: 'connector-1',
    });
    ownershipGet.mockResolvedValue(ownership());
    instanceGet.mockResolvedValue({
      draining: false,
      instanceId: environment.instanceId,
      lastHeartbeatAt: new Date().toISOString(),
      service: environment.otelServiceName,
      startedAt: new Date().toISOString(),
      status: 'READY',
      version: environment.appVersion,
    });
    isRoutable.mockReturnValue(true);
    isConnected.mockReturnValue(true);
    startSession.mockResolvedValue({ meterStartWh: 100n, powerKw: 7.2 });
    stopSession.mockResolvedValue(250n);
    redisCall.mockResolvedValue('1-0');
    redisGet.mockResolvedValue(null);
    redisSet.mockResolvedValue('OK');
  });

  it('executes start and stop directly when this instance owns the connection', async () => {
    const router = createRouter();

    await expect(router.startSession('connector-1', 'session-1')).resolves.toEqual({
      meterStartWh: 100n,
      powerKw: 7.2,
    });
    await expect(router.stopSession('session-1')).resolves.toBe(250n);

    expect(startSession).toHaveBeenCalledWith('connector-1', 'session-1');
    expect(stopSession).toHaveBeenCalledWith('session-1');
    expect(redisCall).not.toHaveBeenCalledWith('XADD', expect.anything());
  });

  it('applies a shared per-charge-point limit before remote command routing', async () => {
    consumeRateLimit.mockResolvedValueOnce({ isBlocked: true });

    await createRouter()
      .startSession('connector-1', 'session-1')
      .catch((error: unknown) => {
        expect(error).toBeInstanceOf(ServiceUnavailableException);
        expect((error as ServiceUnavailableException).getResponse()).toEqual({
          code: 'OCPP_COMMAND_RATE_LIMITED',
          message: 'OCPP remote command rate limit exceeded.',
        });
      });
    expect(ownershipGet).not.toHaveBeenCalled();
  });
  it('publishes to the owner stream and only returns its correlated result', async () => {
    ownershipGet.mockResolvedValue(ownership('backend-owner-2'));
    let published: TestCommand | undefined;
    redisCall.mockImplementation((operation: unknown, ...args: unknown[]) => {
      if (operation === 'XADD') {
        published = JSON.parse(String(args.at(-1))) as TestCommand;
      }
      return Promise.resolve('1-0');
    });
    redisGet.mockImplementation(() =>
      Promise.resolve(
        published
          ? JSON.stringify({
              commandId: published.commandId,
              meterStartWh: '321',
              ok: true,
              powerKw: 11,
            })
          : null,
      ),
    );

    await expect(createRouter().startSession('connector-1', 'session-1')).resolves.toEqual({
      meterStartWh: 321n,
      powerKw: 11,
    });
    expect(startSession).not.toHaveBeenCalled();
    expect(published).toMatchObject({
      connectorId: 'connector-1',
      fencingToken: '7',
      kind: 'START_SESSION',
      requesterInstanceId: environment.instanceId,
    });
  });

  it('rejects missing, expired and draining owners', async () => {
    const router = createRouter();
    ownershipGet.mockResolvedValueOnce(null);
    await expect(router.assertConnectorConnected('connector-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    ownershipGet.mockResolvedValueOnce(
      ownership(environment.instanceId),
    );
    isRoutable.mockReturnValueOnce(false);
    await expect(router.assertConnectorConnected('connector-1')).rejects.toMatchObject({
      status: 503,
    });

    ownershipGet.mockResolvedValueOnce({
      ...ownership(),
      leaseExpiresAt: new Date(Date.now() - 1).toISOString(),
    });
    await expect(router.assertConnectorConnected('connector-1')).rejects.toMatchObject({
      status: 503,
    });
  });

  it('rejects incomplete targets and transactions', async () => {
    connectorFindUnique.mockResolvedValueOnce(null);
    await expect(createRouter().assertConnectorConnected('missing')).rejects.toMatchObject({
      status: 503,
    });
    transactionFindUnique.mockResolvedValueOnce(null);
    await expect(createRouter().stopSession('missing')).rejects.toMatchObject({ status: 503 });
  });

  it('fails closed when the local connection no longer owns the fencing token', async () => {
    isConnected.mockReturnValueOnce(false);
    await expect(createRouter().startSession('connector-1', 'session-1')).rejects.toMatchObject({
      status: 503,
    });
    expect(startSession).not.toHaveBeenCalled();
  });

  it('processes a stream entry once and caches its terminal result', async () => {
    const router = createRouter() as unknown as RouterInternals;
    const payload = command({ requesterInstanceId: environment.instanceId });
    const entry: [string, string[]] = [
      '1-0',
      ['commandId', payload.commandId, 'command', JSON.stringify(payload)],
    ];

    await router.processEntry('solis:ocpp:commands:test', entry);
    expect(startSession).toHaveBeenCalledTimes(1);
    expect(redisSet).toHaveBeenCalledWith(
      'solis:ocpp:command-result:command-1',
      expect.stringContaining('"meterStartWh":"100"'),
      'PX',
      60_000,
      'NX',
    );
    expect(redisCall).toHaveBeenCalledWith(
      'XACK',
      'solis:ocpp:commands:test',
      'ocpp-command-executors-v1',
      '1-0',
    );

    redisGet.mockResolvedValueOnce('{"commandId":"command-1","ok":true}');
    await router.processEntry('solis:ocpp:commands:test', entry);
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it('acknowledges malformed commands without executing them', async () => {
    const router = createRouter() as unknown as RouterInternals;
    await router.processEntry('solis:ocpp:commands:test', [
      'bad-1',
      ['command', '{"kind":"UNKNOWN"}'],
    ]);
    expect(startSession).not.toHaveBeenCalled();
    expect(redisCall).toHaveBeenCalledWith(
      'XACK',
      'solis:ocpp:commands:test',
      'ocpp-command-executors-v1',
      'bad-1',
    );
  });

  it('times out a published command without treating publish as acceptance', async () => {
    ownershipGet.mockResolvedValue(ownership('backend-owner-2'));
    const originalTimeout = environment.ocppCommandTimeoutMs;
    environment.ocppCommandTimeoutMs = 5;
    try {
      await expect(createRouter().startSession('connector-1', 'session-1')).rejects.toMatchObject({
        status: 503,
      });
    } finally {
      environment.ocppCommandTimeoutMs = originalTimeout;
    }
    expect(startSession).not.toHaveBeenCalled();
  });

  it('does not start its worker when OCPP is disabled', async () => {
    const originalEnabled = environment.ocppEnabled;
    environment.ocppEnabled = false;
    try {
      const router = createRouter();
      await router.onApplicationBootstrap();
      await router.onModuleDestroy();
      expect(duplicate).not.toHaveBeenCalled();
    } finally {
      environment.ocppEnabled = originalEnabled;
    }
  });
  it('starts and stops the durable worker with a dedicated blocking connection', async () => {
    let unblock: (() => void) | undefined;
    const blockingCall = jest.fn((operation: unknown) => {
      if (operation === 'XGROUP') return Promise.resolve('OK');
      if (operation === 'XAUTOCLAIM') return Promise.resolve(['0-0', []]);
      return new Promise<never>((_resolve, reject) => {
        unblock = () => reject(new Error('connection closed'));
      });
    });
    const blockingClient = {
      call: blockingCall,
      connect: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn(() => unblock?.()),
    };
    duplicate.mockReturnValue(blockingClient);
    const router = createRouter();

    await router.onApplicationBootstrap();
    await new Promise((resolve) => setImmediate(resolve));
    await router.onModuleDestroy();

    expect(blockingClient.connect).toHaveBeenCalledTimes(1);
    expect(blockingCall).toHaveBeenCalledWith(
      'XGROUP',
      'CREATE',
      `solis:ocpp:commands:${environment.instanceId}`,
      'ocpp-command-executors-v1',
      '0',
      'MKSTREAM',
    );
    expect(blockingClient.disconnect).toHaveBeenCalledWith(false);
  });

  it('maps Redis and registry failures to a safe routing error', async () => {
    ownershipGet.mockRejectedValueOnce(new Error('redis password must not leak'));
    await expect(createRouter().assertConnectorConnected('connector-1')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'OCPP_ROUTING_UNAVAILABLE' }) as unknown,
      status: 503,
    });

    instanceGet.mockRejectedValueOnce(new Error('registry unavailable'));
    await expect(createRouter().assertConnectorConnected('connector-1')).rejects.toMatchObject({
      status: 503,
    });

    ownershipGet.mockResolvedValue(ownership('backend-owner-2'));
    redisCall.mockRejectedValueOnce(new Error('stream unavailable'));
    await expect(createRouter().startSession('connector-1', 'session-1')).rejects.toMatchObject({
      status: 503,
    });
  });

  it('rejects uncorrelated, malformed and incomplete remote results', async () => {
    ownershipGet.mockResolvedValue(ownership('backend-owner-2'));
    redisGet.mockResolvedValueOnce(
      JSON.stringify({ commandId: 'another-command', meterStartWh: '1', ok: true, powerKw: 1 }),
    );
    await expect(createRouter().startSession('connector-1', 'session-1')).rejects.toMatchObject({
      status: 503,
    });

    redisGet.mockResolvedValueOnce(JSON.stringify({ commandId: 'command', ok: 'yes' }));
    await expect(createRouter().startSession('connector-1', 'session-1')).rejects.toMatchObject({
      status: 503,
    });

    let currentCommandId = '';
    redisCall.mockImplementation((operation: unknown, ...args: unknown[]) => {
      if (operation === 'XADD') {
        currentCommandId = (JSON.parse(String(args.at(-1))) as TestCommand).commandId;
      }
      return Promise.resolve('1-0');
    });
    redisGet.mockImplementation(() =>
      Promise.resolve(JSON.stringify({ commandId: currentCommandId, ok: true })),
    );
    await expect(createRouter().startSession('connector-1', 'session-1')).rejects.toMatchObject({
      status: 503,
    });
  });

  it.each([
    ['expired', command({ expiresAt: new Date(Date.now() - 1).toISOString() }), 'OCPP_COMMAND_TIMED_OUT'],
    ['stale', command({ fencingToken: '999' }), 'OCPP_STALE_CONNECTION'],
  ])('persists a safe %s worker failure', async (_label, payload, expectedCode) => {
    const router = createRouter() as unknown as RouterInternals;
    await router.processEntry('solis:ocpp:commands:test', [
      `failure-${String(_label)}`,
      ['command', JSON.stringify(payload)],
    ]);
    expect(lastStoredResult()).toMatchObject({ errorCode: expectedCode, ok: false });
  });

  it('classifies charger rejection without exposing its internal detail', async () => {
    startSession.mockRejectedValueOnce(
      new Error('RemoteStartTransaction was rejected with private device detail.'),
    );
    const router = createRouter() as unknown as RouterInternals;
    await router.processEntry('solis:ocpp:commands:test', [
      'rejected-1',
      ['command', JSON.stringify(command({ commandId: 'rejected-command' }))],
    ]);
    const stored = lastStoredResult();
    expect(stored).toEqual({
      commandId: 'rejected-command',
      errorCode: 'OCPP_COMMAND_REJECTED',
      errorMessage: 'The charge point rejected the OCPP command.',
      ok: false,
    });
    expect(JSON.stringify(stored)).not.toContain('private device detail');
  });
  it('fails closed when an owner starts draining or execution fails unexpectedly', async () => {
    const router = createRouter() as unknown as RouterInternals;
    isRoutable.mockReturnValueOnce(false);
    await router.processEntry('solis:ocpp:commands:test', [
      'draining-1',
      ['command', JSON.stringify(command({ commandId: 'draining-command' }))],
    ]);
    expect(lastStoredResult()).toMatchObject({
      errorCode: 'OCPP_DISTRIBUTED_COMMAND_FAILED',
      ok: false,
    });

    redisGet.mockResolvedValueOnce(null);
    startSession.mockRejectedValueOnce(null);
    await router.processEntry('solis:ocpp:commands:test', [
      'unexpected-1',
      ['command', JSON.stringify(command({ commandId: 'unexpected-command' }))],
    ]);
    expect(lastStoredResult()).toMatchObject({
      commandId: 'unexpected-command',
      errorCode: 'OCPP_DISTRIBUTED_COMMAND_FAILED',
      errorMessage: 'The owning instance could not execute the OCPP command.',
      ok: false,
    });
  });
});
