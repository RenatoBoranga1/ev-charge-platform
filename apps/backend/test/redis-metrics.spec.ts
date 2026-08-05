import { environment } from '../src/config/environment';
import { applicationMetrics } from '../src/observability/metrics/prometheus-metrics.service';
import { RedisService } from '../src/redis/redis.service';

interface RedisClientHarness {
  connect: jest.Mock<Promise<void>, []>;
  ping: jest.Mock<Promise<string>, []>;
  quit: jest.Mock<Promise<string>, []>;
}

describe('RedisService metrics', () => {
  const originalMetricsEnabled = environment.metricsEnabled;
  let client: RedisClientHarness;
  let service: RedisService;

  beforeEach(() => {
    environment.metricsEnabled = true;
    applicationMetrics.resetForTests();
    client = {
      connect: jest.fn<Promise<void>, []>().mockResolvedValue(undefined),
      ping: jest.fn<Promise<string>, []>().mockResolvedValue('PONG'),
      quit: jest.fn<Promise<string>, []>().mockResolvedValue('OK'),
    };
    service = new RedisService();
    Object.defineProperty(service, 'client', { value: client });
  });

  afterEach(() => {
    applicationMetrics.resetForTests();
    environment.metricsEnabled = originalMetricsEnabled;
  });

  it('connects, records a successful bounded ping and closes cleanly', async () => {
    await service.onModuleInit();
    await expect(service.ping()).resolves.toBe('PONG');
    await service.onModuleDestroy();

    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(client.quit).toHaveBeenCalledTimes(1);
    const output = applicationMetrics.render();
    expect(output).toContain('redis_operations_total{operation="ping",result="success"} 1');
    expect(output).toContain('redis_latency_seconds_count{operation="ping",result="success"} 1');
  });

  it('records failure metrics and preserves the Redis error', async () => {
    const failure = new Error('redis unavailable');
    client.ping.mockRejectedValue(failure);

    await expect(service.ping()).rejects.toBe(failure);

    const output = applicationMetrics.render();
    expect(output).toContain('redis_operations_total{operation="ping",result="error"} 1');
    expect(output).toContain('redis_errors_total{operation="ping"} 1');
    expect(output).toContain('redis_latency_seconds_count{operation="ping",result="error"} 1');
  });
});
