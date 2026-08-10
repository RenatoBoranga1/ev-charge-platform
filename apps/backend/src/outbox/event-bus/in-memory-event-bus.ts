import { Injectable } from '@nestjs/common';

import {
  EventBus,
  EventBusConflictError,
  type EventEnvelope,
  type EventPublishReceipt,
  serializeEventEnvelope,
} from './event-bus';

@Injectable()
export class InMemoryEventBus extends EventBus {
  private readonly published = new Map<string, { hash: string; messageId: string }>();

  publish(event: EventEnvelope): Promise<EventPublishReceipt> {
    return Promise.resolve().then(() => {
      const serialized = serializeEventEnvelope(event);
      const existing = this.published.get(event.eventId);
      if (existing) {
        if (existing.hash !== serialized.hash) throw new EventBusConflictError();
        return { duplicate: true, messageId: existing.messageId };
      }
      const messageId = `memory-${this.published.size + 1}`;
      this.published.set(event.eventId, { hash: serialized.hash, messageId });
      return { duplicate: false, messageId };
    });
  }

  events(): readonly string[] {
    return [...this.published.keys()];
  }
}
