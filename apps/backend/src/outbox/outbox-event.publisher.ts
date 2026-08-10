import { Injectable } from '@nestjs/common';
import { Prisma } from '@solis/database';

import { currentObservabilityContext } from '../common/observability-context';
import { PrismaService } from '../database/prisma.service';
import {
  type DomainEvent,
  DomainEventPublisher,
} from './domain-event-publisher';

@Injectable()
export class OutboxEventPublisher extends DomainEventPublisher {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async publish(
    event: DomainEvent,
    transaction?: Prisma.TransactionClient,
  ): Promise<void> {
    const schemaVersion = event.schemaVersion ?? 1;
    if (!Number.isInteger(schemaVersion) || schemaVersion <= 0) {
      throw new Error('Domain event schemaVersion must be a positive integer.');
    }
    const client = transaction ?? this.prisma;
    await client.outboxEvent.create({
      data: {
        aggregateId: event.aggregateId,
        aggregateType: event.aggregateType,
        correlationId: event.correlationId ?? currentObservabilityContext().correlationId,
        eventType: event.eventType,
        payload: event.payload as Prisma.InputJsonValue,
        schemaVersion,
        tenantId: event.tenantId,
      },
    });
  }
}
