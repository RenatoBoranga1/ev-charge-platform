import { environment } from '../src/config/environment';
import {
  type DistributedChargingRealtimeEvent,
  DistributedChargingRealtimeService,
} from '../src/charging/distributed-charging-realtime.service';
import type { RedisService } from '../src/redis/redis.service';

interface ServiceInternals {
  pendingPublishes: number;
}

describe('DistributedChargingRealtimeService', () => {
  const handlers = new Map<string, (...args: string[]) => void>();
  const subscriberConnect = jest.fn<Promise<void>, []>().mockResolvedValue(undefined);
  const subscriberDisconnect = jest.fn<void, [boolean?]>();
  const subscriberRemoveAllListeners = jest.fn<void, []>();
  const subscriberSubscribe = jest.fn<Promise<number>, [string]>().mockResolvedValue(1);
  interface TestSubscriber {
    connect: typeof subscriberConnect;
    disconnect: typeof subscriberDisconnect;
    on: jest.Mock<TestSubscriber, [string, (...args: string[]) => void]>;
    removeAllListeners: typeof subscriberRemoveAllListeners;
    subscribe: typeof subscriberSubscribe;
  }
  const subscriber = {} as TestSubscriber;
  subscriber.connect = subscriberConnect;
  subscriber.disconnect = subscriberDisconnect;
  subscriber.on = jest.fn<TestSubscriber, [string, (...args: string[]) => void]>(
    (event: string, handler: (...args: string[]) => void) => {
      handlers.set(event, handler);
      return subscriber;
    },
  );
  subscriber.removeAllListeners = subscriberRemoveAllListeners;
  subscriber.subscribe = subscriberSubscribe;
  const duplicate = jest.fn().mockReturnValue(subscriber);
  const redisPublish = jest.fn().mockResolvedValue(1);
  const redis = {
    client: { duplicate, publish: redisPublish },
  } as unknown as RedisService;
  const metrics = {
    currentPowerKw: 7.2,
    elapsedSeconds: 30,
    energyKwh: 1.2,
    estimatedBatteryPercent: 44,
    estimatedCost: 2.5,
    occurredAt: new Date().toISOString(),
    sessionId: 'session-1',
    status: 'charging',
  };
  const audience = { tenantId: 'tenant-1', userId: 'user-1' };

  beforeEach(() => {
    jest.clearAllMocks();
    handlers.clear();
    subscriber.on.mockImplementation((event: string, handler: (...args: string[]) => void) => {
      handlers.set(event, handler);
      return subscriber;
    });
    duplicate.mockReturnValue(subscriber);
    redisPublish.mockResolvedValue(1);
  });

  it('publishes a bounded tenant-scoped envelope', async () => {
    const service = new DistributedChargingRealtimeService(redis);
    await service.publish(metrics, audience);

    expect(redisPublish).toHaveBeenCalledWith(
      'solis:realtime:charging:v1',
      expect.any(String),
    );
    const calls: unknown = redisPublish.mock.calls;
    if (!Array.isArray(calls) || !Array.isArray(calls[0])) throw new Error('Publish missing.');
    const event = JSON.parse(String(calls[0][1])) as DistributedChargingRealtimeEvent;
    expect(event).toMatchObject({
      audience,
      eventType: 'charging.metrics',
      metrics,
      originInstanceId: environment.instanceId,
    });
  });

  it('relays remote events once and ignores messages from this instance', async () => {
    const service = new DistributedChargingRealtimeService(redis);
    const listener = jest.fn();
    const unsubscribe = service.subscribe(listener);
    await service.onApplicationBootstrap();
    const message = handlers.get('message');
    expect(message).toBeDefined();
    const event: DistributedChargingRealtimeEvent = {
      audience,
      eventId: 'event-1',
      eventType: 'charging.metrics',
      metrics,
      occurredAt: new Date().toISOString(),
      originInstanceId: 'backend-2',
    };

    message?.('another-channel', JSON.stringify(event));
    message?.('solis:realtime:charging:v1', JSON.stringify(event));
    message?.(
      'solis:realtime:charging:v1',
      JSON.stringify({ ...event, originInstanceId: environment.instanceId }),
    );
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(event);

    unsubscribe();
    message?.('solis:realtime:charging:v1', JSON.stringify(event));
    expect(listener).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
    expect(subscriber.removeAllListeners).toHaveBeenCalled();
    expect(subscriber.disconnect).toHaveBeenCalledWith(false);
  });

  it('rejects malformed, oversized and invalid metric envelopes', async () => {
    const service = new DistributedChargingRealtimeService(redis);
    const listener = jest.fn();
    service.subscribe(listener);
    await service.onApplicationBootstrap();
    const message = handlers.get('message');

    message?.('solis:realtime:charging:v1', '{');
    message?.('solis:realtime:charging:v1', 'x'.repeat(16 * 1024 + 1));
    message?.(
      'solis:realtime:charging:v1',
      JSON.stringify({ eventType: 'charging.metrics', metrics: { ...metrics, energyKwh: -1 } }),
    );
    expect(listener).not.toHaveBeenCalled();

    await service.publish({ ...metrics, estimatedBatteryPercent: 101 }, audience);
    await service.publish(metrics, { ...audience, tenantId: 'tenant/invalid' });
    expect(redisPublish).not.toHaveBeenCalled();
  });

  it('contains Redis failures and drops cross-node updates under backpressure', async () => {
    const service = new DistributedChargingRealtimeService(redis);
    redisPublish.mockRejectedValueOnce(new Error('redis unavailable'));
    await expect(service.publish(metrics, audience)).resolves.toBeUndefined();

    (service as unknown as ServiceInternals).pendingPublishes = 250;
    await service.publish(metrics, audience);
    expect(redisPublish).toHaveBeenCalledTimes(1);
  });

  it('can shut down before subscriber initialization', () => {
    expect(() => new DistributedChargingRealtimeService(redis).onModuleDestroy()).not.toThrow();
  });
});
