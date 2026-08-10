import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';

import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { RedisService } from '../redis/redis.service';

const consumeScript = `
local timestamp = redis.call('TIME')
local now = tonumber(timestamp[1]) * 1000 + math.floor(tonumber(timestamp[2]) / 1000)
local blockedUntil = tonumber(redis.call('HGET', KEYS[1], 'blockedUntil') or '0')
if blockedUntil > now then
  local hits = tonumber(redis.call('HGET', KEYS[1], 'hits') or '0')
  local expiresAt = tonumber(redis.call('HGET', KEYS[1], 'expiresAt') or tostring(blockedUntil))
  return {hits, math.max(0, expiresAt - now), 1, blockedUntil - now}
end
if blockedUntil > 0 then
  redis.call('DEL', KEYS[1])
end
local hits = redis.call('HINCRBY', KEYS[1], 'hits', 1)
local expiresAt = tonumber(redis.call('HGET', KEYS[1], 'expiresAt') or '0')
if expiresAt <= now then
  expiresAt = now + tonumber(ARGV[1])
  redis.call('HSET', KEYS[1], 'expiresAt', tostring(expiresAt))
end
local blocked = 0
local timeToBlockExpire = 0
if hits > tonumber(ARGV[2]) then
  blocked = 1
  blockedUntil = now + tonumber(ARGV[3])
  timeToBlockExpire = tonumber(ARGV[3])
  redis.call('HSET', KEYS[1], 'blockedUntil', tostring(blockedUntil))
end
local lifetime = math.max(expiresAt - now, timeToBlockExpire)
redis.call('PEXPIRE', KEYS[1], math.max(1, lifetime))
return {hits, math.max(0, expiresAt - now), blocked, timeToBlockExpire}
`;

export interface RateLimitInput {
  blockDurationMs?: number;
  key: string;
  limit: number;
  scope: string;
  ttlMs: number;
}

export interface RateLimitDecision {
  isBlocked: boolean;
  timeToBlockExpire: number;
  timeToExpire: number;
  totalHits: number;
}

export class DistributedRateLimiterUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('Distributed rate limiter is unavailable.', { cause });
    this.name = DistributedRateLimiterUnavailableError.name;
  }
}

function boundedScope(value: string): string {
  const scope = value.trim();
  if (!scope || scope.length > 64 || !/^[A-Za-z0-9._:-]+$/.test(scope)) {
    throw new Error('Rate limit scope is invalid or exceeds 64 characters.');
  }
  return scope;
}

function positiveInteger(value: number, field: string, maximum: number): number {
  if (!Number.isInteger(value) || value <= 0 || value > maximum) {
    throw new Error(`${field} must be a positive integer no greater than ${maximum}.`);
  }
  return value;
}

@Injectable()
export class DistributedRateLimiterService {
  constructor(private readonly redis: RedisService) {}

  async consume(input: RateLimitInput): Promise<RateLimitDecision> {
    const scope = boundedScope(input.scope);
    const ttlMs = positiveInteger(input.ttlMs, 'Rate limit TTL', 86_400_000);
    const limit = positiveInteger(input.limit, 'Rate limit', 1_000_000);
    const blockDurationMs = positiveInteger(
      input.blockDurationMs ?? ttlMs,
      'Rate limit block duration',
      86_400_000,
    );
    if (!input.key || input.key.length > 2_048) {
      throw new Error('Rate limit key is empty or exceeds 2048 characters.');
    }
    try {
      const response: unknown = await this.redis.client.eval(
        consumeScript,
        1,
        this.key(scope, input.key),
        String(ttlMs),
        String(limit),
        String(blockDurationMs),
      );
      if (!Array.isArray(response) || response.length !== 4) {
        throw new Error('Invalid distributed rate limit response.');
      }
      const totalHits: unknown = response[0];
      const expiresInMs: unknown = response[1];
      const blocked: unknown = response[2];
      const blockExpiresInMs: unknown = response[3];
      if (
        [totalHits, expiresInMs, blocked, blockExpiresInMs].some(
          (value) => typeof value !== 'number' || value < 0,
        )
      ) {
        throw new Error('Invalid distributed rate limit response.');
      }
      const decision: RateLimitDecision = {
        isBlocked: blocked === 1,
        timeToBlockExpire: Math.ceil((blockExpiresInMs as number) / 1_000),
        timeToExpire: Math.ceil((expiresInMs as number) / 1_000),
        totalHits: totalHits as number,
      };
      applicationMetrics.increment('rate_limit_decisions_total', {
        result: decision.isBlocked ? 'blocked' : 'allowed',
        scope,
      });
      return decision;
    } catch (error) {
      applicationMetrics.increment('rate_limit_decisions_total', {
        result: 'error',
        scope,
      });
      throw new DistributedRateLimiterUnavailableError(error);
    }
  }

  private key(scope: string, identifier: string): string {
    const digest = createHash('sha256').update(identifier).digest('hex');
    return `solis:rate-limit:v1:${scope}:${digest}`;
  }
}
