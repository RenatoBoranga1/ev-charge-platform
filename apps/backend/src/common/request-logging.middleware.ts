import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';

import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import type { CorrelatedRequest } from './correlation-id.middleware';
import { SafeLogger } from './safe-logger';

@Injectable()
export class RequestLoggingMiddleware implements NestMiddleware {
  private readonly logger = new SafeLogger('http');

  use(request: CorrelatedRequest, response: Response, next: NextFunction): void {
    const startedAt = process.hrtime.bigint();
    let completed = false;
    const complete = () => {
      if (completed) return;
      completed = true;
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const declaredRoute = (request as unknown as { route?: unknown }).route;
      let route = 'unmatched';
      if (
        typeof declaredRoute === 'object' &&
        declaredRoute !== null &&
        'path' in declaredRoute &&
        typeof declaredRoute.path === 'string'
      ) {
        route = `${request.baseUrl}${declaredRoute.path}`;
      }
      applicationMetrics.recordHttp(request.method, route, response.statusCode, durationMs / 1_000);
      if (request.path.startsWith('/v1/public/')) {
        const resource = request.path.split('/').filter(Boolean).at(2) ?? 'unknown';
        applicationMetrics.increment('public_api_requests_total', {
          resource: ['charging-sessions', 'connectors', 'payments', 'remote-commands', 'stations'].includes(resource)
            ? resource
            : 'unknown',
          result: response.statusCode < 400 ? 'success' : 'error',
        });
      }
      this.logger.event(response.statusCode >= 500 ? 'error' : 'info', 'http.request.complete', {
        durationMs: Number(durationMs.toFixed(3)),
        method: request.method,
        path: request.path,
        result: response.statusCode >= 400 ? 'error' : 'success',
        statusCode: response.statusCode,
      });
    };
    response.once('finish', complete);
    response.once('close', complete);
    next();
  }
}
