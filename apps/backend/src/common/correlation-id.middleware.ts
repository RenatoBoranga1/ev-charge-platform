import { randomUUID } from 'node:crypto';

import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { activeTraceIdentifiers } from '../observability/tracing/operation-tracer';
import { runWithObservabilityContext } from './observability-context';

export const correlationIdHeader = 'x-correlation-id';

export interface CorrelatedRequest extends Request {
  correlationId: string;
}

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(request: CorrelatedRequest, response: Response, next: NextFunction): void {
    const candidate = request.header(correlationIdHeader);
    request.correlationId =
      candidate && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(candidate)
        ? candidate
        : randomUUID();
    response.setHeader(correlationIdHeader, request.correlationId);
    runWithObservabilityContext(
      { correlationId: request.correlationId, ...activeTraceIdentifiers() },
      next,
    );
  }
}
