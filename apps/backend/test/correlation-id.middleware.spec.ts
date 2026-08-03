import { CorrelationIdMiddleware } from '../src/common/correlation-id.middleware';
import type { CorrelatedRequest } from '../src/common/correlation-id.middleware';
import { currentObservabilityContext } from '../src/common/observability-context';

describe('CorrelationIdMiddleware', () => {
  const middleware = new CorrelationIdMiddleware();

  it('preserves a bounded incoming correlation id', () => {
    const request = {
      header: jest.fn().mockReturnValue('trace-123'),
    } as unknown as CorrelatedRequest;
    const setHeader = jest.fn();
    let observedCorrelationId: string | undefined;
    const next = jest.fn(() => {
      observedCorrelationId = currentObservabilityContext().correlationId;
    });

    middleware.use(request, { setHeader } as never, next);
    expect(request.correlationId).toBe('trace-123');
    expect(setHeader).toHaveBeenCalledWith('x-correlation-id', 'trace-123');
    expect(next).toHaveBeenCalled();
    expect(observedCorrelationId).toBe('trace-123');
  });

  it.each(['x'.repeat(129), 'contains spaces', '../path', 'line\\nbreak'])(
    'generates an id when the incoming value is unsafe: %s',
    (unsafe) => {
      const request = {
        header: jest.fn().mockReturnValue(unsafe),
      } as unknown as CorrelatedRequest;
      const setHeader = jest.fn();

      middleware.use(request, { setHeader } as never, jest.fn());
      expect(request.correlationId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    },
  );
});
