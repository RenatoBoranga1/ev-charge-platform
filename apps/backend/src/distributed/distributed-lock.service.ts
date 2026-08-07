import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { RedisService } from '../redis/redis.service';

const acquireScript = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  return {0, '', ''}
end
local fencingToken = redis.call('INCR', KEYS[2])
local value = ARGV[1] .. ':' .. tostring(fencingToken)
redis.call('SET', KEYS[1], value, 'PX', ARGV[2])
return {1, tostring(fencingToken), value}
`;

const renewScript = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then
  return 0
end
return redis.call('PEXPIRE', KEYS[1], ARGV[2])
`;

const releaseScript = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then
  return 0
end
return redis.call('DEL', KEYS[1])
`;

export interface DistributedLockOptions {
  heartbeatMs?: number;
  metricName: string;
  ttlMs: number;
}

export interface DistributedLockLease {
  assertOwned(): Promise<void>;
  readonly fencingToken: string;
  readonly name: string;
  readonly owner: string;
}

export type DistributedLockResult<T> =
  | { acquired: false }
  | { acquired: true; fencingToken: string; value: T };

interface ManagedLease {
  fencingToken: string;
  heartbeat?: NodeJS.Timeout;
  heartbeatMs: number;
  lockKey: string;
  lost: boolean;
  metricName: string;
  name: string;
  owner: string;
  renewing: boolean;
  ttlMs: number;
  value: string;
}

export class DistributedLockLostError extends Error {
  constructor() {
    super('Distributed lock ownership was lost.');
    this.name = DistributedLockLostError.name;
  }
}

export class DistributedLockUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('Distributed lock storage is unavailable.', { cause });
    this.name = DistributedLockUnavailableError.name;
  }
}

function boundedIdentifier(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(normalized)) {
    throw new Error(`${field} is invalid or exceeds 128 characters.`);
  }
  return normalized;
}

function validatedOptions(options: DistributedLockOptions): Required<DistributedLockOptions> {
  const ttlMs = options.ttlMs;
  const heartbeatMs = options.heartbeatMs ?? Math.floor(ttlMs / 3);
  if (!Number.isInteger(ttlMs) || ttlMs < 1_000) {
    throw new Error('Distributed lock TTL must be an integer of at least 1000ms.');
  }
  if (!Number.isInteger(heartbeatMs) || heartbeatMs < 100 || heartbeatMs * 2 >= ttlMs) {
    throw new Error('Distributed lock heartbeat must be at least 100ms and below half the TTL.');
  }
  return {
    heartbeatMs,
    metricName: boundedIdentifier(options.metricName, 'Lock metric name'),
    ttlMs,
  };
}

@Injectable()
export class DistributedLockService implements OnModuleDestroy {
  private readonly active = new Set<ManagedLease>();
  private readonly instanceId = boundedIdentifier(environment.instanceId, 'Instance ID');
  private readonly logger = new SafeLogger(DistributedLockService.name);
  private shuttingDown = false;

  constructor(private readonly redis: RedisService) {}

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    const leases = [...this.active];
    leases.forEach((lease) => this.stopHeartbeat(lease));
    await Promise.all(leases.map((lease) => this.release(lease)));
  }

  async runExclusive<T>(
    name: string,
    operation: (lease: DistributedLockLease) => Promise<T>,
    options: DistributedLockOptions,
  ): Promise<DistributedLockResult<T>> {
    if (this.shuttingDown) return { acquired: false };
    const lease = await this.acquire(name, options);
    if (!lease) return { acquired: false };
    this.active.add(lease);
    this.startHeartbeat(lease);
    try {
      const value = await operation(this.publicLease(lease));
      if (lease.lost) throw new DistributedLockLostError();
      return { acquired: true, fencingToken: lease.fencingToken, value };
    } finally {
      this.stopHeartbeat(lease);
      this.active.delete(lease);
      await this.release(lease);
    }
  }

  private async acquire(
    name: string,
    input: DistributedLockOptions,
  ): Promise<ManagedLease | null> {
    const normalizedName = boundedIdentifier(name, 'Lock name');
    const options = validatedOptions(input);
    const owner = `${this.instanceId}:${randomUUID()}`;
    try {
      const response = await this.redis.client.eval(
        acquireScript,
        2,
        this.lockKey(normalizedName),
        this.fenceKey(normalizedName),
        owner,
        String(options.ttlMs),
      );
      if (!Array.isArray(response) || typeof response[0] !== 'number') {
        throw new Error('Invalid distributed lock response.');
      }
      if (response[0] === 0) {
        applicationMetrics.increment('distributed_lock_acquisitions_total', {
          job: options.metricName,
          result: 'contended',
        });
        return null;
      }
      if (
        response[0] !== 1 ||
        typeof response[1] !== 'string' ||
        !/^\d+$/.test(response[1]) ||
        typeof response[2] !== 'string'
      ) {
        throw new Error('Invalid distributed lock record.');
      }
      applicationMetrics.increment('distributed_lock_acquisitions_total', {
        job: options.metricName,
        result: 'acquired',
      });
      return {
        fencingToken: response[1],
        heartbeatMs: options.heartbeatMs,
        lockKey: this.lockKey(normalizedName),
        lost: false,
        metricName: options.metricName,
        name: normalizedName,
        owner,
        renewing: false,
        ttlMs: options.ttlMs,
        value: response[2],
      };
    } catch (error) {
      applicationMetrics.increment('distributed_lock_acquisitions_total', {
        job: options.metricName,
        result: 'error',
      });
      throw new DistributedLockUnavailableError(error);
    }
  }

  private publicLease(lease: ManagedLease): DistributedLockLease {
    return {
      assertOwned: async () => this.assertOwned(lease),
      fencingToken: lease.fencingToken,
      name: lease.name,
      owner: lease.owner,
    };
  }

  private async assertOwned(lease: ManagedLease): Promise<void> {
    if (lease.lost) throw new DistributedLockLostError();
    try {
      if ((await this.redis.client.get(lease.lockKey)) !== lease.value) {
        lease.lost = true;
        throw new DistributedLockLostError();
      }
    } catch (error) {
      if (error instanceof DistributedLockLostError) throw error;
      lease.lost = true;
      throw new DistributedLockUnavailableError(error);
    }
  }

  private startHeartbeat(lease: ManagedLease): void {
    lease.heartbeat = setInterval(() => void this.renew(lease), lease.heartbeatMs);
    lease.heartbeat.unref();
  }

  private stopHeartbeat(lease: ManagedLease): void {
    if (lease.heartbeat) clearInterval(lease.heartbeat);
    lease.heartbeat = undefined;
  }

  private async renew(lease: ManagedLease): Promise<void> {
    if (lease.renewing || lease.lost) return;
    lease.renewing = true;
    try {
      const renewed = await this.redis.client.eval(
        renewScript,
        1,
        lease.lockKey,
        lease.value,
        String(lease.ttlMs),
      );
      if (renewed !== 1) {
        lease.lost = true;
        applicationMetrics.increment('distributed_lock_renewals_total', {
          job: lease.metricName,
          result: 'lost',
        });
        return;
      }
      applicationMetrics.increment('distributed_lock_renewals_total', {
        job: lease.metricName,
        result: 'renewed',
      });
    } catch (error) {
      lease.lost = true;
      applicationMetrics.increment('distributed_lock_renewals_total', {
        job: lease.metricName,
        result: 'error',
      });
      this.logger.event('error', 'distributed_lock.renew_failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
        job: lease.metricName,
      });
    } finally {
      lease.renewing = false;
    }
  }

  private async release(lease: ManagedLease): Promise<void> {
    try {
      const released = await this.redis.client.eval(
        releaseScript,
        1,
        lease.lockKey,
        lease.value,
      );
      applicationMetrics.increment('distributed_lock_releases_total', {
        job: lease.metricName,
        result: released === 1 ? 'released' : 'not_owner',
      });
    } catch (error) {
      applicationMetrics.increment('distributed_lock_releases_total', {
        job: lease.metricName,
        result: 'error',
      });
      this.logger.event('error', 'distributed_lock.release_failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
        job: lease.metricName,
      });
    }
  }

  private lockKey(name: string): string {
    return `solis:locks:v1:${name}`;
  }

  private fenceKey(name: string): string {
    return `solis:locks:fence:v1:${name}`;
  }
}
