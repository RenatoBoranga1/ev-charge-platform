import {
  Injectable,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from '@nestjs/common';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { RedisService } from '../redis/redis.service';
import { RuntimeStateService } from '../runtime/runtime-state.service';

export type InstanceStatus = 'STARTING' | 'READY' | 'DRAINING' | 'UNHEALTHY';

export interface ServiceInstance {
  draining: boolean;
  instanceId: string;
  lastHeartbeatAt: string;
  service: string;
  startedAt: string;
  status: InstanceStatus;
  version: string;
}

function boundedIdentifier(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(normalized)) {
    throw new Error(`${field} is invalid or exceeds 128 characters.`);
  }
  return normalized;
}

function isServiceInstance(value: unknown): value is ServiceInstance {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Partial<ServiceInstance>;
  return (
    typeof candidate.draining === 'boolean' &&
    typeof candidate.instanceId === 'string' &&
    typeof candidate.lastHeartbeatAt === 'string' &&
    typeof candidate.service === 'string' &&
    typeof candidate.startedAt === 'string' &&
    typeof candidate.version === 'string' &&
    ['STARTING', 'READY', 'DRAINING', 'UNHEALTHY'].includes(candidate.status ?? '')
  );
}

@Injectable()
export class InstanceRegistry
  implements OnModuleInit, OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly instanceId = boundedIdentifier(environment.instanceId, 'Instance ID');
  private readonly logger = new SafeLogger(InstanceRegistry.name);
  private readonly service = boundedIdentifier(environment.otelServiceName, 'Service name');
  private readonly startedAt = new Date().toISOString();
  private heartbeatTimer?: NodeJS.Timeout;
  private status: InstanceStatus = 'STARTING';

  constructor(
    private readonly redis: RedisService,
    private readonly runtime: RuntimeStateService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.heartbeat('STARTING');
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.heartbeat('READY');
    this.heartbeatTimer = setInterval(() => {
      void this.heartbeat(this.runtime.snapshot().phase === 'draining' ? 'DRAINING' : 'READY');
    }, environment.instanceRegistryHeartbeatMs);
    this.heartbeatTimer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    await this.heartbeat('DRAINING');
  }

  async get(instanceId: string, service = this.service): Promise<ServiceInstance | null> {
    const serialized = await this.redis.client.get(
      this.key(
        boundedIdentifier(service, 'Service name'),
        boundedIdentifier(instanceId, 'Instance ID'),
      ),
    );
    if (!serialized) return null;
    return this.parse(serialized);
  }

  async list(service = this.service): Promise<ServiceInstance[]> {
    const prefix = this.key(boundedIdentifier(service, 'Service name'), '');
    let cursor = '0';
    const keys: string[] = [];
    do {
      const [next, page] = await this.redis.client.scan(
        cursor,
        'MATCH',
        `${prefix}*`,
        'COUNT',
        '100',
      );
      cursor = next;
      keys.push(...page);
    } while (cursor !== '0');
    if (keys.length === 0) return [];
    const values = await this.redis.client.mget(...keys);
    return values.flatMap((value) => {
      if (!value) return [];
      try {
        return [this.parse(value)];
      } catch {
        return [];
      }
    });
  }

  currentStatus(): InstanceStatus {
    return this.status;
  }

  isRoutable(instance: ServiceInstance | null): boolean {
    return instance?.status === 'READY' && !instance.draining;
  }

  private async heartbeat(status: InstanceStatus): Promise<void> {
    const record: ServiceInstance = {
      draining: status === 'DRAINING',
      instanceId: this.instanceId,
      lastHeartbeatAt: new Date().toISOString(),
      service: this.service,
      startedAt: this.startedAt,
      status,
      version: environment.appVersion,
    };
    try {
      await this.redis.client.set(
        this.key(this.service, this.instanceId),
        JSON.stringify(record),
        'PX',
        environment.instanceRegistryTtlMs,
      );
      this.status = status;
      this.runtime.setComponentReady('instance-registry', status === 'READY');
      applicationMetrics.setGauge('instance_registry_heartbeat', 1, {
        service: this.service,
        status: status.toLowerCase(),
      });
    } catch (error) {
      this.status = 'UNHEALTHY';
      this.runtime.setComponentReady('instance-registry', false);
      applicationMetrics.increment('instance_registry_errors_total', {
        operation: 'heartbeat',
      });
      this.logger.event('error', 'instance_registry.heartbeat_failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
        service: this.service,
      });
    }
  }

  private key(service: string, instanceId: string): string {
    return `solis:instances:${service}:${instanceId}`;
  }

  private parse(serialized: string): ServiceInstance {
    const parsed: unknown = JSON.parse(serialized);
    if (!isServiceInstance(parsed)) throw new Error('Invalid service instance record.');
    return parsed;
  }
}
