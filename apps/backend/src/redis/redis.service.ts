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
  private connecting?: Promise<void>;

  async onModuleInit(): Promise<void> {
    if (this.client.status === 'ready') return;
    if (['connect', 'connecting', 'reconnecting'].includes(this.client.status)) {
      await this.waitUntilReady();
      return;
    }
    const connection = this.connecting ?? this.client.connect();
    this.connecting = connection;
    try {
      await connection;
    } finally {
      if (this.connecting === connection) this.connecting = undefined;
    }
  }

  private waitUntilReady(): Promise<void> {
    return new Promise((resolve, reject) => {
      const cleanup = (): void => {
        this.client.off('ready', ready);
        this.client.off('error', failed);
      };
      const ready = (): void => {
        cleanup();
        resolve();
      };
      const failed = (error: Error): void => {
        cleanup();
        reject(error);
      };
      this.client.once('ready', ready);
      this.client.once('error', failed);
      if (this.client.status === 'ready') ready();
    });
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
