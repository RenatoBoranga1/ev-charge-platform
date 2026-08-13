import { CanActivate, type ExecutionContext, HttpException, HttpStatus, Injectable, ServiceUnavailableException } from '@nestjs/common';

import { environment } from '../config/environment';
import { DistributedRateLimiterService, DistributedRateLimiterUnavailableError } from '../distributed/distributed-rate-limiter.service';
import type { M2MRequest } from '../m2m/m2m-scope.guard';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';

@Injectable()
export class PublicApiRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimiter: DistributedRateLimiterService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<M2MRequest>();
    if (!request.m2m || !environment.rateLimitEnabled) return true;
    try {
      const decision = await this.rateLimiter.consume({
        key: `${request.m2m.tenantId}:${request.m2m.sub}`,
        limit: environment.publicApiRateLimitPerMinute,
        scope: 'public_api',
        ttlMs: 60_000,
      });
      if (decision.isBlocked) {
        applicationMetrics.increment('public_api_rate_limit_hits_total');
        throw new HttpException({
          code: 'PUBLIC_API_RATE_LIMITED',
          message: 'Limite de requisiÃ§Ãµes excedido.',
          retryAfterSeconds: decision.timeToBlockExpire,
        }, HttpStatus.TOO_MANY_REQUESTS);
      }
      return true;
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) throw error;
      if (error instanceof DistributedRateLimiterUnavailableError) {
        throw new ServiceUnavailableException({
          code: 'PUBLIC_API_RATE_LIMIT_UNAVAILABLE',
          message: 'A proteÃ§Ã£o de limite estÃ¡ temporariamente indisponÃ­vel.',
        });
      }
      throw error;
    }
  }
}
