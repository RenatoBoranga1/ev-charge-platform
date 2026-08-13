import { AsyncLocalStorage } from 'node:async_hooks';

export interface ObservabilityContext {
  correlationId?: string;
  operatorId?: string;
  serviceAccountId?: string;
  spanId?: string;
  tenantId?: string;
  traceId?: string;
  userId?: string;
}

const storage = new AsyncLocalStorage<ObservabilityContext>();

export function currentObservabilityContext(): Readonly<ObservabilityContext> {
  return storage.getStore() ?? {};
}

export function runWithObservabilityContext<T>(
  context: ObservabilityContext,
  callback: () => T,
): T {
  return storage.run({ ...context }, callback);
}

export function updateObservabilityContext(context: ObservabilityContext): void {
  const active = storage.getStore();
  if (active) Object.assign(active, context);
}
