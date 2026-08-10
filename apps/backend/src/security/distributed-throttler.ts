import type { ExecutionContext } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { isIP } from 'node:net';

import type { AuthUser } from '../auth/auth-user';
import { environment } from '../config/environment';
import { DistributedRateLimiterService } from '../distributed/distributed-rate-limiter.service';

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

interface ThrottledRequest {
  ip?: unknown;
  user?: Partial<AuthUser>;
}

function boundedIdentity(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9._:@+-]{1,160}$/.test(value)
    ? value
    : 'anonymous';
}

export function normalizedClientIp(value: unknown): string {
  if (typeof value !== 'string') return 'unknown';
  const candidate = value.startsWith('::ffff:') ? value.slice(7) : value;
  return isIP(candidate) ? candidate.toLowerCase() : 'unknown';
}

export function distributedRateLimitTracker(request: ThrottledRequest): string {
  return [
    `ip:${normalizedClientIp(request.ip)}`,
    `tenant:${boundedIdentity(request.user?.tenantId)}`,
    `user:${boundedIdentity(request.user?.sub)}`,
  ].join('|');
}

export function httpRateLimitFor(context: ExecutionContext): number {
  const controller = context.getClass().name;
  const handler = context.getHandler().name;
  if (controller === 'AuthController') return handler === 'refresh' ? 10 : 5;
  if (controller === 'AdminAuthController') return handler === 'refresh' ? 10 : 5;
  if (controller === 'ChargingController') return handler === 'validateQr' ? 30 : 60;
  if (controller === 'PaymentWebhookController') return 120;
  if (controller === 'AdminOperationsController') return handler === 'report' ? 5 : 120;
  if (/Payment|Wallet|TopUp|AutoRecharge|Refund|Receipt/.test(controller)) return 30;
  return environment.httpRateLimitPerMinute;
}
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly rateLimiter: DistributedRateLimiterService) {}

  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    return this.rateLimiter.consume({
      blockDurationMs: blockDuration,
      key,
      limit,
      scope: `http_${boundedIdentity(throttlerName)}`,
      ttlMs: ttl,
    });
  }
}
