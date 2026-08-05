import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';

import { environment } from '../config/environment';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  readonly client = new Redis(environment.redisUrl, {
    enableOfflineQueue: false,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });

  async onModuleInit(): Promise<void> {
    await this.client.connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }

  async ping(): Promise<string> {
    const startedAt = performance.now();
    try {
      const result = await this.client.ping();
      applicationMetrics.increment('redis_operations_total', { operation: 'ping', result: 'success' });
      applicationMetrics.observe('redis_latency_seconds', (performance.now() - startedAt) / 1_000, {
        operation: 'ping',
        result: 'success',
      });
      return result;
    } catch (error) {
      applicationMetrics.increment('redis_operations_total', { operation: 'ping', result: 'error' });
      applicationMetrics.increment('redis_errors_total', { operation: 'ping' });
      applicationMetrics.observe('redis_latency_seconds', (performance.now() - startedAt) / 1_000, {
        operation: 'ping',
        result: 'error',
      });
      throw error;
    }
  }
}
