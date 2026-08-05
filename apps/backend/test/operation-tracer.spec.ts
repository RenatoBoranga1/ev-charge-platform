import { SpanStatusCode, trace, type Span, type Tracer } from '@opentelemetry/api';

import {
  currentObservabilityContext,
  runWithObservabilityContext,
} from '../src/common/observability-context';
import { environment } from '../src/config/environment';
import {
  activeTraceIdentifiers,
  OperationTracer,
} from '../src/observability/tracing/operation-tracer';

describe('OperationTracer', () => {
  const originalEnabled = environment.tracingEnabled;

  afterEach(() => {
    environment.tracingEnabled = originalEnabled;
    jest.restoreAllMocks();
  });

  function harness(
    spanId = '1234567890abcdef',
    traceId = '1234567890abcdef1234567890abcdef',
  ) {
    const addEvent = jest.fn();
    const end = jest.fn();
    const setStatus = jest.fn();
    const span = {
      addEvent,
      end,
      setStatus,
      spanContext: jest.fn().mockReturnValue({
        spanId,
        traceFlags: 1,
        traceId,
      }),
    } as unknown as Span;
    const startActiveSpan = jest.fn(
      (
        _name: string,
        _options: unknown,
        callback: (activeSpan: Span) => Promise<unknown>,
      ) => callback(span),
    );
    return {
      addEvent,
      end,
      setStatus,
      span,
      startActiveSpan,
      subject: new OperationTracer({ startActiveSpan } as unknown as Tracer),
    };
  }

  it('keeps tracing a no-op when disabled', async () => {
    environment.tracingEnabled = false;
    const { startActiveSpan, subject } = harness();
    await expect(subject.run('charging.start', {}, () => Promise.resolve('ok'))).resolves.toBe('ok');
    expect(startActiveSpan).not.toHaveBeenCalled();
    expect(activeTraceIdentifiers()).toEqual({});
  });

  it('propagates trace identifiers and closes a successful span', async () => {
    environment.tracingEnabled = true;
    const { end, setStatus, startActiveSpan, subject } = harness();
    await expect(
      runWithObservabilityContext({ correlationId: 'correlation-1' }, () =>
        subject.run(
          'charging.start',
          { 'charging.session_id': 'session-1', omitted: undefined },
          () => {
            expect(currentObservabilityContext()).toMatchObject({
              correlationId: 'correlation-1',
              spanId: '1234567890abcdef',
              traceId: '1234567890abcdef1234567890abcdef',
            });
            return Promise.resolve('started');
          },
        ),
      ),
    ).resolves.toBe('started');
    expect(startActiveSpan).toHaveBeenCalledWith(
      'charging.start',
      { attributes: { 'charging.session_id': 'session-1' } },
      expect.any(Function),
    );
    expect(setStatus).toHaveBeenCalledWith({ code: SpanStatusCode.OK });
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('records only the error type and rethrows domain failures', async () => {
    environment.tracingEnabled = true;
    const { addEvent, end, setStatus, subject } = harness();
    await expect(
      subject.run('payment.webhook.process', {}, () =>
        Promise.reject(new TypeError('token=must-not-be-added-to-span')),
      ),
    ).rejects.toThrow('token=must-not-be-added-to-span');
    expect(setStatus).toHaveBeenCalledWith({ code: SpanStatusCode.ERROR });
    expect(addEvent).toHaveBeenCalledWith('exception', { errorType: 'TypeError' });
    expect(JSON.stringify(addEvent.mock.calls)).not.toContain('must-not');
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('classifies non-Error failures without serializing their value', async () => {
    environment.tracingEnabled = true;
    const { addEvent, end, subject } = harness();
    const rejectedValue = { secret: 'must-not-be-added-to-span' };

    await expect(
      subject.run('outbox.publish', {}, () =>
        Promise.reject(rejectedValue as unknown as Error),
      ),
    ).rejects.toBe(rejectedValue);

    expect(addEvent).toHaveBeenCalledWith('exception', { errorType: 'UnknownError' });
    expect(JSON.stringify(addEvent.mock.calls)).not.toContain('must-not');
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('isolates concurrent operation trace contexts within one request', async () => {
    environment.tracingEnabled = true;
    const firstSpanId = '1111111111111111';
    const secondSpanId = '2222222222222222';
    const { subject: firstTracer } = harness(
      firstSpanId,
      '11111111111111111111111111111111',
    );
    const { subject: secondTracer } = harness(
      secondSpanId,
      '22222222222222222222222222222222',
    );
    const firstObserved: Array<string | undefined> = [];
    const secondObserved: Array<string | undefined> = [];
    let enterFirst: () => void = () => undefined;
    let releaseFirst: () => void = () => undefined;
    const firstEntered = new Promise<void>((resolve) => {
      enterFirst = resolve;
    });
    const firstRelease = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    await runWithObservabilityContext({ correlationId: 'correlation-1' }, async () => {
      const firstRun = firstTracer.run('first', {}, async () => {
        firstObserved.push(currentObservabilityContext().spanId);
        enterFirst();
        await firstRelease;
        firstObserved.push(currentObservabilityContext().spanId);
      });
      await firstEntered;
      const secondRun = secondTracer.run('second', {}, async () => {
        secondObserved.push(currentObservabilityContext().spanId);
        releaseFirst();
        await Promise.resolve();
        secondObserved.push(currentObservabilityContext().spanId);
      });
      await Promise.all([firstRun, secondRun]);
      expect(currentObservabilityContext()).toEqual({ correlationId: 'correlation-1' });
    });

    expect(firstObserved).toEqual([firstSpanId, firstSpanId]);
    expect(secondObserved).toEqual([secondSpanId, secondSpanId]);
  });
  it('returns identifiers from the active OpenTelemetry span', () => {
    const activeSpan = {
      spanContext: () => ({
        spanId: 'fedcba0987654321',
        traceFlags: 1,
        traceId: 'fedcba0987654321fedcba0987654321',
      }),
    } as unknown as Span;
    jest.spyOn(trace, 'getSpan').mockReturnValue(activeSpan);

    expect(activeTraceIdentifiers()).toEqual({
      spanId: 'fedcba0987654321',
      traceId: 'fedcba0987654321fedcba0987654321',
    });
  });
});