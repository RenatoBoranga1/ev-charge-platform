import { Module } from '@nestjs/common';

import { environment } from '../config/environment';
import { DatabaseModule } from '../database/database.module';
import { RedisModule } from '../redis/redis.module';
import { RuntimeModule } from '../runtime/runtime.module';
import { DomainEventPublisher } from './domain-event-publisher';
import { EventBus } from './event-bus/event-bus';
import { InMemoryEventBus } from './event-bus/in-memory-event-bus';
import { RedisStreamsEventBus } from './event-bus/redis-streams-event-bus';
import { OutboxEventPublisher } from './outbox-event.publisher';
import { OutboxWorkerService } from './outbox-worker.service';
import { OutboxRepository } from './outbox.repository';

@Module({
  imports: [DatabaseModule, RedisModule, RuntimeModule],
  providers: [
    OutboxEventPublisher,
    OutboxRepository,
    OutboxWorkerService,
    {
      provide: DomainEventPublisher,
      useExisting: OutboxEventPublisher,
    },
    {
      provide: EventBus,
      useClass:
        environment.eventBusDriver === 'redis-streams'
          ? RedisStreamsEventBus
          : InMemoryEventBus,
    },
  ],
  exports: [DomainEventPublisher, EventBus, OutboxRepository, OutboxWorkerService],
})
export class OutboxModule {}
