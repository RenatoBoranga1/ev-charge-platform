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
  const value = JSON.stringify(event);
  if (Buffer.byteLength(value, 'utf8') > 256 * 1024) {
    throw new Error('Event envelope exceeds the 256 KiB limit.');
  }
  return { hash: createHash('sha256').update(value).digest('hex'), value };
}

export abstract class EventBus {
  abstract publish(event: EventEnvelope): Promise<EventPublishReceipt>;
}
