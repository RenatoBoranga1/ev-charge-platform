import { context, SpanStatusCode, trace, type Attributes, type Tracer } from '@opentelemetry/api';

import {
  currentObservabilityContext,
  runWithObservabilityContext,
} from '../../common/observability-context';
import { environment } from '../../config/environment';

export type TraceAttributes = Record<string, boolean | number | string | undefined>;

function definedAttributes(attributes: TraceAttributes): Attributes {
  return Object.fromEntries(
    Object.entries(attributes).filter(
      (entry): entry is [string, boolean | number | string] => entry[1] !== undefined,
    ),
  );
}

export class OperationTracer {
  constructor(private readonly tracer: Tracer = trace.getTracer('solis-backend')) {}

  run<T>(name: string, attributes: TraceAttributes, operation: () => Promise<T>): Promise<T> {
    if (!environment.tracingEnabled) return operation();
    return this.tracer.startActiveSpan(
      name,
      { attributes: definedAttributes(attributes) },
      async (span) => {
        const spanContext = span.spanContext();
        return runWithObservabilityContext(
          {
            ...currentObservabilityContext(),
            spanId: spanContext.spanId,
            traceId: spanContext.traceId,
          },
          async () => {
            try {
              const result = await operation();
              span.setStatus({ code: SpanStatusCode.OK });
              return result;
            } catch (error) {
              span.setStatus({ code: SpanStatusCode.ERROR });
              span.addEvent('exception', {
                errorType: error instanceof Error ? error.name : 'UnknownError',
              });
              throw error;
            } finally {
              span.end();
            }
          },
        );
      },
    );
  }
}

export function activeTraceIdentifiers(): { spanId?: string; traceId?: string } {
  const spanContext = trace.getSpan(context.active())?.spanContext();
  return spanContext
    ? { spanId: spanContext.spanId, traceId: spanContext.traceId }
    : {};
}

export const operationTracer = new OperationTracer();