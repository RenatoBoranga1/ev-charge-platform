import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';

import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { RuntimeStateService } from './runtime-state.service';

@Injectable()
export class RuntimeRequestMiddleware implements NestMiddleware {
  constructor(private readonly runtime: RuntimeStateService) {}

  use(request: CorrelatedRequest, response: Response, next: NextFunction): void {
    if (request.path === '/health' || request.path.startsWith('/health/')) {
      next();
      return;
    }
    let release: () => void;
    try {
      release = this.runtime.beginOperation();
    } catch {
      response.status(503).json({
        code: 'INSTANCE_DRAINING',
        correlationId: request.correlationId,
        message: 'Instance is draining and cannot accept new operations.',
        path: request.originalUrl,
        statusCode: 503,
        timestamp: new Date().toISOString(),
      });
      return;
    }
    response.once('finish', release);
    response.once('close', release);
    next();
  }
}
