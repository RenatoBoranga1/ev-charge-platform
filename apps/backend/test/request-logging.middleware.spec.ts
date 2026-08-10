import type { NextFunction, Response } from 'express';

import type { CorrelatedRequest } from '../src/common/correlation-id.middleware';
import { RequestLoggingMiddleware } from '../src/common/request-logging.middleware';
import { SafeLogger } from '../src/common/safe-logger';
import { applicationMetrics } from '../src/observability/metrics/prometheus-metrics.service';

describe('RequestLoggingMiddleware', () => {
  afterEach(() => jest.restoreAllMocks());

  function response(statusCode: number) {
    const listeners = new Map<string, () => void>();
    return {
      listeners,
      once: jest.fn((event: string, listener: () => void) => listeners.set(event, listener)),
      statusCode,
    };
  }

  it.each([
    [200, 'info', 'success'],
    [503, 'error', 'error'],
  ])('logs status %s once with bounded request metadata', (statusCode, level, result) => {
    const event = jest.spyOn(SafeLogger.prototype, 'event').mockImplementation(() => undefined);
    const recordHttp = jest
      .spyOn(applicationMetrics, 'recordHttp')
      .mockImplementation(() => undefined);
    const reply = response(statusCode);
    const next = jest.fn();
    new RequestLoggingMiddleware().use(
      {
        baseUrl: '/v1',
        correlationId: 'correlation-1',
        method: 'GET',
        path: '/v1/stations/station-id',
        route: { path: '/stations/:id' },
      } as CorrelatedRequest,
      reply as unknown as Response,
      next as NextFunction,
    );

    expect(next).toHaveBeenCalled();
    reply.listeners.get('finish')?.();
    reply.listeners.get('close')?.();
    expect(event).toHaveBeenCalledTimes(1);
    expect(recordHttp).toHaveBeenCalledWith(
      'GET',
      '/v1/stations/:id',
      statusCode,
      expect.any(Number),
    );
    expect(typeof event.mock.calls[0]?.[2]?.durationMs).toBe('number');
    expect(event).toHaveBeenCalledWith(
      level,
      'http.request.complete',
      expect.objectContaining({
        method: 'GET',
        path: '/v1/stations/station-id',
        result,
        statusCode,
      }),
    );
  });
});
