import type { JwtService } from '@nestjs/jwt';

import type { AuthUser } from '../src/auth/auth-user';
import { ChargingRealtimeGateway } from '../src/charging/charging-realtime.gateway';
import type { PrismaService } from '../src/database/prisma.service';
import type {
  ChargingRealtimeListener,
  DistributedChargingRealtimeService,
} from '../src/charging/distributed-charging-realtime.service';
import { RuntimeStateService } from '../src/runtime/runtime-state.service';

describe('ChargingRealtimeGateway', () => {
  const user: AuthUser = {
    email: 'driver@solis.local',
    principalType: 'USER',
    role: 'DRIVER',
    sub: 'user-1',
    tenantId: 'tenant-1',
  };
  const verifyAsync = jest.fn();
  const findFirst = jest.fn();
  const runtime = new RuntimeStateService();
  const distributedPublish = jest.fn().mockResolvedValue(undefined);
  const distributedSubscribe = jest.fn().mockReturnValue(jest.fn());
  const distributed = {
    publish: distributedPublish,
    subscribe: distributedSubscribe,
  } as unknown as DistributedChargingRealtimeService;
  const gateway = new ChargingRealtimeGateway(
    { verifyAsync } as unknown as JwtService,
    {
      chargingSession: { findFirst },
    } as unknown as PrismaService,
    runtime,
    distributed,
  );

  beforeEach(() => {
    verifyAsync.mockReset();
    findFirst.mockReset();
    distributedPublish.mockClear();
    distributedSubscribe.mockClear();
  });

  it('rejects new sockets while the instance is draining', async () => {
    const disconnect = jest.fn();
    const drainingRuntime = new RuntimeStateService();
    drainingRuntime.markDraining();
    const drainingGateway = new ChargingRealtimeGateway(
      { verifyAsync } as unknown as JwtService,
      { chargingSession: { findFirst } } as unknown as PrismaService,
      drainingRuntime,
      distributed,
    );
    await drainingGateway.handleConnection({
      data: {},
      disconnect,
      handshake: { auth: { token: 'access-token' } },
    } as never);
    expect(disconnect).toHaveBeenCalledWith(true);
  });

  it('rejects a socket without an access token', async () => {
    const disconnect = jest.fn();
    await gateway.handleConnection({
      data: {},
      disconnect,
      handshake: { auth: {} },
    } as never);
    expect(disconnect).toHaveBeenCalledWith(true);
  });

  it('rejects an M2M principal on the human realtime channel', async () => {
    verifyAsync.mockResolvedValue({
      credentialId: 'credential',
      principalType: 'SERVICE_ACCOUNT',
      scopes: ['sessions:read'],
      sub: 'service-account',
      tenantId: 'tenant-1',
    });
    const socket = {
      data: {},
      disconnect: jest.fn(),
      handshake: { auth: { token: 'm2m-token' } },
    };

    await gateway.handleConnection(socket as never);

    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(socket.data).toEqual({});
  });

  it('authenticates and immediately recovers current metrics on subscribe', async () => {
    verifyAsync.mockResolvedValue(user);
    const socket = {
      data: {},
      disconnect: jest.fn(),
      emit: jest.fn(),
      handshake: { auth: { token: 'access-token' } },
      join: jest.fn().mockResolvedValue(undefined),
    };
    await gateway.handleConnection(socket as never);
    expect(socket.data).toEqual({ user });

    findFirst.mockResolvedValue({
      completedAt: null,
      currentPowerKw: 22,
      energyKwh: 3,
      id: 'session-1',
      startedAt: new Date(Date.now() - 10_000),
      status: 'CHARGING',
      stoppedAt: null,
      tariffSnapshot: {
        activationFee: 1,
        currency: 'BRL',
        initialBatteryPercent: 30,
        parkingFeeHour: 0,
        pricePerKwh: 2,
      },
      vehicle: { batteryCapacityKwh: 60 },
    });
    await gateway.subscribe(socket as never, { sessionId: 'session-1' });

    const expectedWhere: unknown = expect.objectContaining({
      id: 'session-1',
      station: { tenantId: 'tenant-1' },
      userId: 'user-1',
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
    expect(socket.join).toHaveBeenCalledWith(
      'tenant:tenant-1:user:user-1:charging-session:session-1',
    );
    expect(socket.emit).toHaveBeenCalledWith(
      'charging:metrics',
      expect.objectContaining({
        energyKwh: 3,
        sessionId: 'session-1',
        status: 'charging',
      }),
    );
  });

  it('reports an unknown session without joining a room', async () => {
    findFirst.mockResolvedValue(null);
    const socket = {
      data: { user },
      disconnect: jest.fn(),
      emit: jest.fn(),
      join: jest.fn(),
    };
    await gateway.subscribe(socket as never, { sessionId: 'missing' });
    expect(socket.emit).toHaveBeenCalledWith('charging:error', {
      message: 'Session not found.',
    });
    expect(socket.join).not.toHaveBeenCalled();
  });
  it('publishes locally and relays cross-node metrics to the isolated room', () => {
    let listener: ChargingRealtimeListener | undefined;
    const unsubscribe = jest.fn();
    distributedSubscribe.mockImplementationOnce((value: ChargingRealtimeListener) => {
      listener = value;
      return unsubscribe;
    });
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    const disconnectSockets = jest.fn();
    Object.assign(gateway, { server: { disconnectSockets, to } });
    const event = {
      currentPowerKw: 7.2,
      elapsedSeconds: 30,
      energyKwh: 1,
      estimatedBatteryPercent: 44,
      estimatedCost: 2,
      occurredAt: new Date().toISOString(),
      sessionId: 'session-1',
      status: 'charging',
    };
    const audience = { tenantId: 'tenant-1', userId: 'user-1' };

    gateway.onModuleInit();
    gateway.publish(event, audience);
    listener?.({
      audience,
      eventId: 'event-remote',
      eventType: 'charging.metrics',
      metrics: event,
      occurredAt: new Date().toISOString(),
      originInstanceId: 'backend-2',
    });

    expect(to).toHaveBeenCalledTimes(2);
    expect(to).toHaveBeenCalledWith(
      'tenant:tenant-1:user:user-1:charging-session:session-1',
    );
    expect(emit).toHaveBeenCalledWith('charging:metrics', event);
    expect(distributedPublish).toHaveBeenCalledWith(event, audience);

    gateway.onModuleDestroy();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  });
});
