import type WebSocket from 'ws';

import { ChargerEventRelay } from '../src/charging/gateway/charger-event-relay';
import { PrismaService } from '../src/database/prisma.service';
import type { ChargePointOwnershipService } from '../src/distributed/charge-point-ownership.service';
import type { DistributedRateLimiterService } from '../src/distributed/distributed-rate-limiter.service';
import { Ocpp16CentralSystemService } from '../src/ocpp/ocpp16-central-system.service';

interface PendingHarness {
  reject: jest.Mock;
  timer: NodeJS.Timeout;
}

interface ShutdownHarness {
  connections: Map<
    string,
    {
      context: {
        alive: boolean;
        chargePointId: string;
        identity: string;
        lastActivityAt: number;
        ocppEnabled: boolean;
        processing: Promise<void>;
      };
      socket: WebSocket;
    }
  >;
  handleDisconnect: jest.Mock;
  inboundCalls: Map<string, Promise<unknown>>;
  pendingCommands: Map<string, PendingHarness>;
  pendingStarts: Map<string, PendingHarness>;
  pendingStops: Map<string, PendingHarness>;
}

describe('Ocpp16CentralSystemService shutdown', () => {
  it('persists connections and rejects every pending operation during shutdown', async () => {
    const service = new Ocpp16CentralSystemService(
      {} as PrismaService,
      new ChargerEventRelay(),
      {} as ChargePointOwnershipService,
      {} as DistributedRateLimiterService,
      { publish: jest.fn() },
    );
    const harness = service as unknown as ShutdownHarness;
    const firstClose = jest.fn();
    const secondClose = jest.fn();
    const firstSocket = { close: firstClose } as unknown as WebSocket;
    const secondSocket = { close: secondClose } as unknown as WebSocket;
    const context = (identity: string) => ({
      alive: true,
      chargePointId: `charge-point-${identity}`,
      identity,
      lastActivityAt: Date.now(),
      ocppEnabled: true,
      processing: Promise.resolve(),
    });
    harness.connections.set('first', { context: context('first'), socket: firstSocket });
    harness.connections.set('second', { context: context('second'), socket: secondSocket });
    harness.handleDisconnect = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('persistence unavailable'));

    const pending = (): PendingHarness => ({
      reject: jest.fn(),
      timer: setTimeout(() => undefined, 60_000),
    });
    const command = pending();
    const start = pending();
    const stop = pending();
    harness.pendingCommands.set('command', command);
    harness.pendingStarts.set('start', start);
    harness.pendingStops.set('stop', stop);
    harness.inboundCalls.set('call', Promise.resolve({}));

    expect(service.operationalSnapshot()).toEqual({
      connectedChargePoints: 2,
      listening: false,
      pendingCommands: 1,
    });
    await expect(service.close()).resolves.toBeUndefined();

    expect(harness.handleDisconnect).toHaveBeenCalledTimes(2);
    expect(firstClose).toHaveBeenCalledWith(1001, 'Server shutting down');
    expect(secondClose).toHaveBeenCalledWith(1001, 'Server shutting down');
    for (const operation of [command, start, stop]) {
      expect(operation.reject).toHaveBeenCalledWith(expect.any(Error));
    }
    expect(service.operationalSnapshot()).toEqual({
      connectedChargePoints: 0,
      listening: false,
      pendingCommands: 0,
    });
    expect(harness.inboundCalls.size).toBe(0);
  });
});
