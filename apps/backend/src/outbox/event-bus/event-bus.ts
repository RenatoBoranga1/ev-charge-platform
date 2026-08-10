import { createHash } from 'node:crypto';

export interface EventEnvelope {
  aggregateId: string;
  aggregateType: string;
  correlationId?: string;
  eventId: string;
  eventType: string;
  occurredAt: string;
  payload: Record<string, unknown>;
  schemaVersion: number;
  tenantId: string;
}

export interface EventPublishReceipt {
  duplicate: boolean;
  messageId: string;
}

export interface SerializedEventEnvelope {
  hash: string;
  value: string;
}

export class EventBusConflictError extends Error {
  constructor() {
    super('The event ID was already published with a different envelope.');
    this.name = EventBusConflictError.name;
  }
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => canonicalize(entry));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
}

export function serializeEventEnvelope(event: EventEnvelope): SerializedEventEnvelope {
  if (!Number.isInteger(event.schemaVersion) || event.schemaVersion <= 0) {
    throw new Error('Event schemaVersion must be a positive integer.');
  }
  for (const value of [
    event.aggregateId,
    event.aggregateType,
    event.eventId,
    event.eventType,
    event.occurredAt,
    event.tenantId,
  ]) {
    if (!value || value.length > 128) throw new Error('Event envelope fields must be bounded.');
  }
  if (event.correlationId && event.correlationId.length > 128) {
    throw new Error('Event correlationId must be bounded.');
  }
  const value = JSON.stringify(canonicalize(event));
  if (!value) throw new Error('Event envelope must be JSON serializable.');
  if (Buffer.byteLength(value, 'utf8') > 256 * 1024) {
    throw new Error('Event envelope exceeds the 256 KiB limit.');
  }
  return { hash: createHash('sha256').update(value).digest('hex'), value };
}

export abstract class EventBus {
  abstract publish(event: EventEnvelope): Promise<EventPublishReceipt>;
}
