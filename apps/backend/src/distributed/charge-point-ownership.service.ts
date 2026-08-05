import { Injectable } from '@nestjs/common';

import { environment } from '../config/environment';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { RedisService } from '../redis/redis.service';

export type OwnershipPolicy = 'reject' | 'replace';

export interface ChargePointOwnership {
  chargePointId: string;
  chargePointIdentity: string;
  connectedAt: string;
  connectionId: string;
  fencingToken: string;
  instanceId: string;
  lastSeenAt: string;
  leaseExpiresAt: string;
  protocol: 'OCPP16';
  status: 'CONNECTED';
}

export interface AcquireOwnershipInput {
  chargePointId: string;
  chargePointIdentity: string;
  connectedAt?: Date;
  connectionId: string;
  lastSeenAt?: Date;
}

export interface OwnershipAcquireResult {
  outcome: 'ACQUIRED' | 'REJECTED' | 'RENEWED' | 'REPLACED';
  ownership: ChargePointOwnership;
  previous?: ChargePointOwnership;
}

export class ChargePointOwnershipUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('Charge point ownership registry is unavailable.', { cause });
    this.name = ChargePointOwnershipUnavailableError.name;
  }
}

export class ChargePointOwnershipCorruptError extends Error {
  constructor() {
    super('Charge point ownership record is invalid.');
    this.name = ChargePointOwnershipCorruptError.name;
  }
}

const acquireScript = `
local current = redis.call('GET', KEYS[1])
local proposedOk, proposed = pcall(cjson.decode, ARGV[1])
if not proposedOk then
  return {-2, '', ''}
end
if not current then
  proposed.fencingToken = tostring(redis.call('INCR', KEYS[2]))
  local serialized = cjson.encode(proposed)
  redis.call('SET', KEYS[1], serialized, 'PX', ARGV[2])
  return {1, '', serialized}
end
local ok, decoded = pcall(cjson.decode, current)
if not ok then
  return {-1, current, ''}
end
if decoded.instanceId == ARGV[4] and decoded.connectionId == ARGV[5] then
  proposed.fencingToken = decoded.fencingToken
  local serialized = cjson.encode(proposed)
  redis.call('SET', KEYS[1], serialized, 'PX', ARGV[2])
  return {3, current, serialized}
end
if ARGV[3] == 'replace' then
  proposed.fencingToken = tostring(redis.call('INCR', KEYS[2]))
  local serialized = cjson.encode(proposed)
  redis.call('SET', KEYS[1], serialized, 'PX', ARGV[2])
  return {2, current, serialized}
end
return {0, current, ''}
`;

const compareAndSetScript = `
local current = redis.call('GET', KEYS[1])
if not current then
  return 0
end
local ok, decoded = pcall(cjson.decode, current)
if not ok then
  return -1
end
if decoded.instanceId ~= ARGV[3] or decoded.connectionId ~= ARGV[4] then
  return 0
end
if ARGV[1] == '' then
  return redis.call('DEL', KEYS[1])
end
redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
return 1
`;

function bounded(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(normalized)) {
    throw new Error(`${field} is invalid or exceeds 128 characters.`);
  }
  return normalized;
}

function ownershipRecord(value: unknown): value is ChargePointOwnership {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Partial<ChargePointOwnership>;
  return (
    typeof candidate.chargePointId === 'string' &&
    typeof candidate.chargePointIdentity === 'string' &&
    typeof candidate.connectedAt === 'string' &&
    typeof candidate.connectionId === 'string' &&
    typeof candidate.fencingToken === 'string' &&
    /^\d+$/.test(candidate.fencingToken) &&
    typeof candidate.instanceId === 'string' &&
    typeof candidate.lastSeenAt === 'string' &&
    typeof candidate.leaseExpiresAt === 'string' &&
    candidate.protocol === 'OCPP16' &&
    candidate.status === 'CONNECTED'
  );
}

@Injectable()
export class ChargePointOwnershipService {
  private readonly instanceId = bounded(environment.instanceId, 'Instance ID');

  constructor(private readonly redis: RedisService) {}

  async acquire(
    input: AcquireOwnershipInput,
    policy: OwnershipPolicy,
    now = new Date(),
  ): Promise<OwnershipAcquireResult> {
    const ownership = this.record(input, now);
    try {
      const response = await this.redis.client.eval(
        acquireScript,
        2,
        this.key(ownership.chargePointIdentity),
        this.fenceKey(ownership.chargePointIdentity),
        JSON.stringify(ownership),
        String(environment.ocppOwnershipLeaseMs),
        policy,
        ownership.instanceId,
        ownership.connectionId,
      );
      if (!Array.isArray(response) || typeof response[0] !== 'number') {
        throw new ChargePointOwnershipCorruptError();
      }
      const code = response[0];
      if (![-2, -1, 0, 1, 2, 3].includes(code) || code < 0) {
        throw new ChargePointOwnershipCorruptError();
      }
      const previous =
        typeof response[1] === 'string' && response[1]
          ? this.parse(response[1])
          : undefined;
      const stored =
        typeof response[2] === 'string' && response[2]
          ? this.parse(response[2])
          : undefined;
      if (
        (code === 0 && !previous) ||
        (code !== 0 && !stored) ||
        ([2, 3].includes(code) && !previous)
      ) {
        throw new ChargePointOwnershipCorruptError();
      }
      const outcome =
        code === 0
          ? 'REJECTED'
          : code === 2
            ? 'REPLACED'
            : code === 3
              ? 'RENEWED'
              : 'ACQUIRED';
      applicationMetrics.increment('ocpp_ownership_acquisitions_total', {
        result: outcome.toLowerCase(),
      });
      const acquiredOwnership = outcome === 'REJECTED' ? previous : stored;
      if (!acquiredOwnership) throw new ChargePointOwnershipCorruptError();
      return {
        outcome,
        ownership: acquiredOwnership,
        previous: outcome === 'REPLACED' ? previous : undefined,
      };
    } catch (error) {
      if (error instanceof ChargePointOwnershipCorruptError) throw error;
      applicationMetrics.increment('ocpp_ownership_errors_total', { operation: 'acquire' });
      throw new ChargePointOwnershipUnavailableError(error);
    }
  }

  async renew(
    ownership: ChargePointOwnership,
    now = new Date(),
  ): Promise<ChargePointOwnership | null> {
    const renewed: ChargePointOwnership = {
      ...ownership,
      lastSeenAt: now.toISOString(),
      leaseExpiresAt: new Date(
        now.getTime() + environment.ocppOwnershipLeaseMs,
      ).toISOString(),
    };
    try {
      const result = await this.redis.client.eval(
        compareAndSetScript,
        1,
        this.key(ownership.chargePointIdentity),
        JSON.stringify(renewed),
        String(environment.ocppOwnershipLeaseMs),
        ownership.instanceId,
        ownership.connectionId,
      );
      if (result === -1) throw new ChargePointOwnershipCorruptError();
      if (result !== 1) return null;
      applicationMetrics.increment('ocpp_ownership_renewals_total');
      return renewed;
    } catch (error) {
      if (error instanceof ChargePointOwnershipCorruptError) throw error;
      applicationMetrics.increment('ocpp_ownership_errors_total', { operation: 'renew' });
      throw new ChargePointOwnershipUnavailableError(error);
    }
  }

  async release(ownership: ChargePointOwnership): Promise<boolean> {
    try {
      const result = await this.redis.client.eval(
        compareAndSetScript,
        1,
        this.key(ownership.chargePointIdentity),
        '',
        '0',
        ownership.instanceId,
        ownership.connectionId,
      );
      if (result === -1) throw new ChargePointOwnershipCorruptError();
      return result === 1;
    } catch (error) {
      if (error instanceof ChargePointOwnershipCorruptError) throw error;
      applicationMetrics.increment('ocpp_ownership_errors_total', { operation: 'release' });
      throw new ChargePointOwnershipUnavailableError(error);
    }
  }

  async get(identity: string): Promise<ChargePointOwnership | null> {
    try {
      const serialized = await this.redis.client.get(this.key(identity));
      return serialized ? this.parse(serialized) : null;
    } catch (error) {
      if (error instanceof ChargePointOwnershipCorruptError) throw error;
      applicationMetrics.increment('ocpp_ownership_errors_total', { operation: 'get' });
      throw new ChargePointOwnershipUnavailableError(error);
    }
  }

  private record(
    input: AcquireOwnershipInput,
    now: Date,
  ): ChargePointOwnership {
    const connectedAt = input.connectedAt ?? now;
    const lastSeenAt = input.lastSeenAt ?? now;
    return {
      chargePointId: bounded(input.chargePointId, 'Charge point ID'),
      chargePointIdentity: bounded(input.chargePointIdentity, 'Charge point identity'),
      connectedAt: connectedAt.toISOString(),
      connectionId: bounded(input.connectionId, 'Connection ID'),
      fencingToken: '0',
      instanceId: this.instanceId,
      lastSeenAt: lastSeenAt.toISOString(),
      leaseExpiresAt: new Date(now.getTime() + environment.ocppOwnershipLeaseMs).toISOString(),
      protocol: 'OCPP16',
      status: 'CONNECTED',
    };
  }

  private key(identity: string): string {
    return `solis:ocpp:owner:${bounded(identity, 'Charge point identity')}`;
  }

  private fenceKey(identity: string): string {
    return `solis:ocpp:fence:${bounded(identity, 'Charge point identity')}`;
  }

  private parse(serialized: string): ChargePointOwnership {
    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized);
    } catch {
      throw new ChargePointOwnershipCorruptError();
    }
    if (!ownershipRecord(parsed)) throw new ChargePointOwnershipCorruptError();
    return parsed;
  }
}
